import { ballastAt, bySlot, judge, specs, starterAt, usesStarter, type Install, type Part } from './catalog'
import {
  endBlackening,
  lumenDepreciation,
  rippleDepth,
  startCost,
  RECTIFY_HZ,
  RIPPLE_HZ,
} from './physics'
import type { World } from './world'

export interface Feed {
  power: number
  dimmed: boolean
  source: string
}
export interface Run {
  lamp?: Part
  gear?: Part
  starter?: Part
  issue: string
  drive: number
  /** How well the installed gear suits the lamp. */
  fit?: Install
  /** How hard the electrodes are being worked, 0 for gentle, 1 for melting. */
  heat?: number
  /** Why the gear does not suit the lamp, when it does not. */
  why?: string
}
export interface Circuit {
  feeds: Map<string, Feed>
  runs: Map<string, Run[]>
  faults: Map<string, string>
  linked: Set<string>
  live: Set<string>
}
type Branch = { id: string; channel: number; exit: number; link: string }
export function solve(w: World): Circuit {
  const objects = new Map(w.objects.map((o) => [o.id, o]))
  const nodes = new Map<string, Branch[]>(),
    linked = new Set<string>(),
    live = new Set<string>()
  const feeds = new Map<string, Feed>(),
    runs = new Map<string, Run[]>(),
    faults = new Map<string, string>()
  const queue: { id: string; feed: Feed; arrival: number }[] = []
  for (const o of w.objects) {
    nodes.set(o.id, [])
    if (specs[o.sku].kind === 'power' && o.channels[0] && !o.fault)
      queue.push({ id: o.id, feed: { power: 1, dimmed: false, source: o.id }, arrival: -1 })
  }
  for (const l of w.links)
    if (l.a && l.b && !l.fault && specs[l.sku].kind === 'wire' && nodes.has(l.a) && nodes.has(l.b)) {
      linked.add(l.a)
      linked.add(l.b)
      nodes.get(l.a)!.push({ id: l.b, channel: l.bc, exit: l.ac, link: l.id })
      nodes.get(l.b)!.push({ id: l.a, channel: l.ac, exit: l.bc, link: l.id })
    }
  // The graph represents game signals, not terminals or real electrical circuits.
  const seen = new Map<string, number>()
  for (let i = 0; i < queue.length; i++) {
    const { id, feed, arrival } = queue[i],
      e = objects.get(id)!,
      s = specs[e.sku]
    if (e.fault) continue
    const multi = e.channels.length > 1,
      key = multi ? id + arrival : id
    // A node keeps the *best* supply it receives, but a dimmed path is a distinct supply: a
    // fixture fed both directly and through a dimmer is still on that dimmer, so the dimmed feed
    // must win even though its power is lower. Otherwise the dimmer silently disappears.
    if (feed.dimmed && !feeds.get(id)?.dimmed) {
      seen.set(key, feed.power)
      feeds.set(id, feed)
    } else if (feed.dimmed === !!feeds.get(id)?.dimmed) {
      if ((seen.get(key) ?? -1) >= feed.power) continue
      seen.set(key, feed.power)
      if (!feeds.has(id) || feeds.get(id)!.power < feed.power) feeds.set(id, feed)
    } else if ((seen.get(key) ?? -1) >= feed.power) continue
    else seen.set(key, feed.power)
    if (s.kind === 'fixture') continue
    for (const target of nodes.get(id)!) {
      if (target.id === feed.source) continue
      let f = feed
      if (s.kind === 'switch' || s.kind === 'dimmer') {
        const value = e.channels[target.exit] ?? 0
        if (value === 0) continue
        if (s.kind === 'dimmer') f = { ...feed, dimmed: true, power: feed.power * (multi ? value : e.level) }
      }
      if (f.power > 0) {
        live.add(target.link)
        queue.push({ id: target.id, feed: f, arrival: target.channel })
      }
    }
  }
  for (const e of w.objects) {
    const s = specs[e.sku],
      feed = feeds.get(e.id)
    if (e.fault) faults.set(e.id, 'Simulated fault')
    if (s.kind !== 'fixture') continue
    const units: Run[] = []
    for (let i = 0; i < s.lamps!; i++) {
      const gear = ballastAt(e, i),
        lamp = bySlot(e, 'tube', i),
        starter = starterAt(e, i)
      let issue = ''
      if (e.fault) issue = 'Fixture fault'
      else if (!bySlot(e, 'block')) issue = 'Missing terminal block'
      else if (!bySlot(e, 'socket', i * 2) || !bySlot(e, 'socket', i * 2 + 1)) issue = 'Missing lamp holder'
      else if (!gear) issue = 'Missing ballast'
      else if (gear.fault || gear.age >= 1) issue = 'Ballast failure'
      else if (usesStarter(specs[gear.sku]) && !bySlot(e, 'base', i)) issue = 'Missing starter holder'
      else if (usesStarter(specs[gear.sku]) && !starter) issue = 'Missing starter'
      else if (starter && (starter.fault || starter.age >= 1)) issue = 'Starter failure'
      else if (!lamp) issue = 'Missing tube'
      else if (lamp.fault || lamp.age >= 1) issue = 'Spent tube'
      else if (!linked.has(e.id)) issue = 'Not connected'
      else if (!feed) issue = 'No power'
      else if (feed.dimmed && !specs[gear.sku].dim) issue = 'Ballast not dimmable'
      if (issue && !faults.has(e.id)) faults.set(e.id, issue)
      // A lamp in a mismatched fixture still runs, at whatever the gear can actually do to it.
      const verdict = lamp && gear ? judge(s, specs[gear.sku], specs[lamp.sku], starter ? specs[starter.sku] : undefined) : undefined
      if (!issue && verdict && !verdict.strike) issue = verdict.fit === 'cold' ? 'Starter will not strike' : 'No striking circuit'
      units.push({
        lamp,
        gear,
        starter,
        issue,
        // The drive is the supply, shaped by the mismatch: a weak choke cannot sustain a full arc.
        drive: !issue && feed ? feed.power * Math.min(1.35, verdict?.drive ?? 1) : 0,
        fit: verdict?.fit,
        heat: verdict?.heat ?? 0,
        why: verdict && verdict.fit !== 'good' ? verdict.why : undefined,
      })
    }
    runs.set(e.id, units)
  }
  return { feeds, runs, faults, linked, live }
}

/** What one lamp looks like at this instant. */
export interface Glow {
  /** Phosphor output relative to the rated lamp, before the lit fraction is applied. */
  intensity: number
  /** Fraction of the tube carrying the discharge. The arc grows from both electrodes. */
  fill: number
  /** Depth of moving striations in a cold, unstable or deeply dimmed discharge. */
  swirl: number
  /** Incandescent cathode glow at each end. */
  ends: [number, number]
  /**
   * Which ends are in glow mode rather than emitting. A cathode with no emitter left cannot pass
   * enough electrons into the gas, so the discharge reverts to a cold-cathode glow discharge at
   * the electrode: hundreds of volts of cathode fall, a dim orange halo, no arc down the tube.
   * This is the real cause of a worn tube's orange ends, and it is per-end: a tube with one spent
   * cathode glows at one end only, which is the classic symptom.
   */
  glowEnds: [number, number]
  /** Glow mode at each end before the arc is taken into account: which cathodes are bare. */
  rawGlow: [number, number]
  /** Glow discharge inside a glow-bottle starter. */
  starter: number
  /** 1 for a cold lamp, 0 once the mercury vapour pressure has built up. */
  tint: number
  /** A starter contact opened during this step. */
  click: boolean
  /**
   * Phosphor afterglow, 0..1. Persists after the discharge stops and decays over a couple of
   * seconds; it is what you see on the glass after the switch is thrown, never something that
   * can relight a lamp at the end of its life.
   */
  after: number
}
export type Phase = 'off' | 'glow' | 'preheat' | 'flash' | 'spread' | 'run' | 'lockout'

/**
 * Start-up and running model for one lamp, driven by its ballast and starter.
 *
 * glow     glow-bottle discharge warms the bimetal, which then closes
 * preheat  cathodes carry heating current and glow orange
 * flash    the contact opened but the arc failed to hold
 * spread   the discharge establishes from the electrodes towards the centre
 * run      steady arc, output rising as the tube warms
 * lockout  a protected starter or ballast has given up on a failed lamp
 */
export class LampSim {
  phase: Phase = 'off'
  /** Seconds spent in the current phase. */
  t = 0
  hold = 0
  cathode = 0
  warm = 0
  bimetal = 0
  tries = 0
  /** True while the lamp needs full-rate animation. */
  busy = false
  /** Set while the arc is establishing, so the strike sound fires once. */
  strike = 0
  /** Set while a strike has failed, so the flash sound fires once. */
  fail = 0
  readonly out: Glow = {
    intensity: 0,
    fill: 0,
    swirl: 0,
    ends: [0, 0],
    glowEnds: [0, 0],
    rawGlow: [0, 0],
    starter: 0,
    tint: 1,
    click: false,
    after: 0,
  }
  /**
   * Emitter left on each cathode, 0..1, carried across starts. The two ends wear unevenly in a
   * real lamp (one is on the earthed side of the circuit and takes more of the glow discharge),
   * which is why end-glow is so often a single end.
   */
  private emit: [number, number] = [1, 1]
  /** A glow starter whose contacts have welded shut: cathodes on, arc never struck. */
  private stuck = false
  /** Radiometric detail for the sound and light model: what the arc is doing below human timescales. */
  readonly detail = { ripple: 0, rectifying: 0, cathodeFall: 0, starts: 0 }
  /**
   * Phosphor afterglow. Triphosphor lamps decay in well under a second; the old halophosphate
   * coatings linger for several seconds, which is why an old tube keeps a faint ghost after the
   * switch. It is fed only by light that actually came off the arc.
   */
  after = 0
  /** Lit fraction used by the last step, for sound and tests. */
  fill = 0
  private clock = 0
  private seed: number
  private side: number
  constructor(seed = 1) {
    this.seed = seed >>> 0
    this.side = seed & 1
  }
  private rnd() {
    let t = (this.seed = (this.seed + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  private begin(phase: Phase, hold = 0) {
    this.phase = phase
    this.t = 0
    this.hold = hold
  }
  /** A lamp that was already running when the world was opened. */
  settle(age = 0) {
    this.begin('run', age > 0.91 ? 1 : Infinity)
    this.t = 5
    this.cathode = 0.85
    this.warm = 1
    this.fill = 1
    // Emitter is spent in proportion to hours already burnt. The two ends do not go together.
    const spent = Math.pow(Math.max(0, age), 1.25)
    this.emit = [Math.max(0, 1 - spent), Math.max(0, 1 - spent * 0.86)]
  }
  /** Interrupt the supply so the next step begins a fresh start. */
  restart() {
    this.begin('off')
    this.tries = 0
  }
  /**
   * How far each cathode is through its emitter. Returns per end: 0 = the coil still emits
   * thermionically, 1 = the coating is gone and the electrode runs in glow mode.
   */
  private wearCathodes(age: number, run: Run, starts = run.lamp?.starts ?? 0) {
    const spec = specs[run.lamp!.sku],
      brand = spec.brand
    // Hours and starts both eat the coating. Instant-start gear takes a bite per ignition, which is
    // the dominant loss for a lamp switched on and off a lot.
    //
    // Loss is *not* linear in hours. As the coating thins, the discharge reaches bare tungsten and
    // sputters it faster, so a lamp holds its output for most of its life and then fails quickly.
    // The cube captures that: at 70% of rated life a tube has lost little, at 95% the cathodes are
    // nearly bare, which is exactly when real tubes start to blink and blacken.
    const hours = Math.pow(Math.max(0, age), 3)
    const fromStarts = Math.min(1, starts / 9000)
    const base = Math.min(1, hours * 0.92 + fromStarts * 0.55)
    const bias = brand?.bias ?? 1
    // The two ends do not wear together. One electrode carries more of the discharge: in a preheat
    // circuit one filament sits on the earthed side of the supply, and in any tube one end runs
    // slightly hotter. That end loses its coating first, which is why "one end glows and the other
    // does not" is the classic sign of a dying lamp. The difference grows through life and closes
    // again at the very end, when both coils are bare and the lamp can no longer strike at all.
    const life = Math.max(0, Math.min(1, (age - 0.35) / 0.6))
    const skew = (0.15 * Math.sin(Math.PI * life) + 0.07 * life) * bias
    const a = Math.min(1, base + (this.side ? skew : -skew))
    const b = Math.min(1, base + (this.side ? -skew : skew))
    // What is left on each coil, which the light model and the sound model both read.
    this.emit = [1 - a, 1 - b]
    return [a, b] as const
  }
  /** Charge the lamp for one ignition, in emitter. Called once when the arc first holds. */
  private chargeStart(run: Run) {
    const gear = specs[run.gear!.sku]
    const kind = gear.kind === 'electronic' ? (gear.start === 'Instant' ? 'instant' : 'programmed') : usesStarter(gear) ? 'preheat' : 'cold'
    const lamp = run.lamp!
    const cost = startCost(kind)
    // Starts are counted on the part, so they survive a save, and the cost scales the same way the
    // hours do: an instant-start lamp on a 2-hour duty cycle is dead in a couple of thousand starts.
    lamp.starts = (lamp.starts ?? 0) + 1
    const spec = specs[lamp.sku]
    lamp.age = Math.min(1, lamp.age + cost / Math.max(0.35, spec.brand?.life ?? 1))
    this.detail.starts = lamp.starts
  }
  step(dt: number, run: Run, reduced = false): Glow {
    const o = this.out
    // A lamp that stops being driven must stop looking driven. These are reset here rather than
    // left to the branch below, so no path can leave a stale glow or a stale arc on the glass.
    o.glowEnds = [0, 0]
    o.rawGlow = [0, 0]
    o.click = false
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    if (!run.drive || !run.lamp || !run.gear) {
      this.begin('off')
      this.stuck = false
      this.tries = 0
      this.fill = 0
      // A dead lamp cannot glow: the arc does not exist, so there is nothing to pump the coating.
      this.cathode -= this.cathode * ease(1.4)
      this.warm -= this.warm * ease(1 / 50)
      this.bimetal -= this.bimetal * ease(0.4)
      o.intensity = o.fill = o.swirl = o.starter = 0
      o.tint = 1 - this.warm
      // Feed nothing: with no arc there is nothing to pump the coating, so it only fades.
      this.after = this.decay(dt, 0)
      o.after = this.after
      // Electrodes stay dull red for a moment after the arc is interrupted, and only the intact
      // ones: a cathode with no emitter left has nothing to heat to incandescence.
      const spent = run.lamp ? this.wearCathodes(run.lamp.age, run) : ([0, 0] as const)
      const warm = Math.max(0, this.cathode - 0.72) * 1.6
      o.ends[0] = spent[0] > 0.5 ? 0 : warm
      o.ends[1] = spent[1] > 0.5 ? 0 : warm
      // With no arc in it there is no gas left to strike, so glow mode cannot persist after the
      // supply is interrupted. It goes dark with the rest of the lamp.
      this.busy = this.cathode > 0.62 || this.after > 0.004
      return o
    }
    const lamp = run.lamp,
      b = specs[run.gear.sku],
      spec = specs[lamp.sku],
      st = run.starter ? specs[run.starter.sku] : undefined
    const age = lamp.age,
      wear = run.gear.age,
      stAge = run.starter?.age ?? 0,
      tired = Math.max(age, wear, stAge)
    // Every maker builds the cathode and the coating differently. These four numbers are the
    // engineering signature of the lamp and are used throughout the start-up and ageing model.
    const brand = spec.brand,
      ease2 = brand?.strike ?? 1,
      speed = brand?.warm ?? 1
    const magnetic = b.kind === 'magnetic',
      pre = usesStarter(b),
      eol = age > 0.91 && !reduced
    // Electronic and thermal starters deliver one correctly timed pulse.
    const timed = st?.kind === 'starter' || st?.style === 'st7'
    const preheat = () =>
      st?.style === 'st8' ? 0.9 : st?.style === 'st7' ? 1.3 + 0.3 * this.rnd() : st?.style === 'st6' ? 1.45 : 1.7
    const glowTime = () => (0.3 + 0.5 * this.rnd() + 0.7 * stAge) * (1 - 0.55 * this.bimetal)
    const sub = Math.min(dt, 0.12)
    this.t += sub
    this.clock += sub

    if (this.phase === 'off') {
      this.tries = 0
      if (reduced) this.begin('spread', 0.5)
      else if (pre) timed ? this.begin('preheat', preheat()) : this.begin('glow', glowTime())
      else if (b.start === 'Rapid') this.begin('preheat', magnetic ? 0.32 : 0.2)
      else if (b.start === 'Instant') {
        // Instant-start gear applies its 600 V open-circuit voltage to a cold lamp and the arc
        // holds with no preheat at all. This is the expensive way to start a tube.
        this.chargeStart(run)
        this.begin('spread', magnetic ? 0.07 : 0.03)
      }
      else if (b.start === 'Programmed') this.begin('preheat', 1.05 + 0.35 * wear)
      else if (b.start === 'Soft preheat') this.begin('preheat', 0.65)
      else this.begin('preheat', 0.1)
    }
    const retry = () => {
      // Plain glow starters and magnetic gear keep trying for ever. Protected parts give up.
      const limit = st?.kind === 'safety' ? 7 : st?.kind === 'starter' ? 3 : pre || magnetic ? Infinity : 3
      if (this.tries >= limit) this.begin('lockout')
      else if (!pre) this.begin('preheat', 0.3 + 0.5 * this.rnd())
      else if (timed) this.begin('preheat', preheat())
      else this.begin('glow', glowTime())
    }
    const rapid = !pre && b.start === 'Rapid'
    switch (this.phase) {
      case 'glow':
        this.bimetal += (1 - this.bimetal) * ease(3)
        this.cathode -= this.cathode * ease(0.7)
        if (this.t >= this.hold) {
          // A worn starter's contacts can weld shut. The cathodes then stay on full preheat and
          // never get their strike pulse, so the tube glows continuously at both ends and never
          // lights: the classic stuck-starter fault, and hard on both the lamp and the choke.
          const stuck = stAge > 0.7 && this.rnd() < stAge - 0.55
          this.stuck = stuck
          this.begin('preheat', stuck ? 2 + 2 * this.rnd() : 0.45 + 0.55 * this.rnd())
        }
        break
      case 'preheat':
        this.cathode += (1 - this.cathode) * ease(pre ? 2.2 : 3.2)
        // Welded contacts hold the cathodes at full heat and never interrupt the choke, so there is
        // no strike at all. The lamp sits there with both ends glowing until something is done; the
        // cathode temperature is applied below, from `stuck`, along with the rest of the output.
        if (this.stuck) break
        if (this.t >= this.hold) {
          if (pre) {
            // The contact opens and the choke delivers its inductive kick.
            o.click = true
            this.tries++
            this.bimetal *= 0.8
            let chance =
              this.cathode * 1.25 -
              0.3 +
              0.2 * this.warm -
              0.25 * Math.max(0, age - 0.5) -
              0.2 * wear +
              (timed ? 0.35 : 0) +
              (ease2 - 1) * 0.6
            // A lamp with no emitter left cannot carry an arc at all. It flashes, and the glow
            // starter keeps trying, which is exactly the flicker a dying tube makes.
            if (eol) chance = Math.min(chance, 0.34)
            if (this.rnd() < chance) {
              // The arc is about to hold, so this ignition has cost the cathodes some emitter.
              this.chargeStart(run)
              this.begin('spread', 0.12)
            } else {
              this.begin('flash', 0.05 + 0.07 * this.rnd())
              this.fill = 0.25 + 0.6 * this.rnd()
            }
          } else {
            this.chargeStart(run)
            this.begin('spread', rapid ? (magnetic ? 0.75 : 0.4) : b.start === 'Programmed' ? 0.22 : 0.3)
          }
        }
        break
      case 'flash':
        if (this.t >= this.hold) {
          this.fill = 0
          retry()
        }
        break
      case 'spread': {
        this.cathode += (0.85 - this.cathode) * ease(4)
        const base = rapid ? 0.22 : 0
        this.fill = reduced ? 1 : Math.min(1, base + (1 - base) * Math.pow(this.t / Math.max(this.hold, 0.02), 0.7))
        if (this.t >= this.hold) this.begin('run', eol ? 0.3 + 1.5 * this.rnd() : Infinity)
        break
      }
      case 'run':
        this.fill = 1
        this.cathode += (0.85 - this.cathode) * ease(3)
        // A maker's lamp reaches its colour in its own time: Osram fast, Narva and Toshiba slow.
        this.warm += (1 - this.warm) * ease(speed / (spec.tube === 'T5' ? 24 : 16))
        // A lamp with exhausted emitter rectifies and cannot hold the arc.
        if (eol && this.t >= this.hold) {
          if (!pre) this.tries++
          retry()
        }
        break
      case 'lockout':
        this.fill = 0
        this.stuck = false
        this.cathode -= this.cathode * ease(1.4)
    }

    // A protected starter or ballast has given up: there is no arc, so the tube is dark and cold,
    // with no afterglow, however much the phase above was still carrying.
    if (this.phase === 'lockout') {
      this.fill = 0
      this.after = 0
      o.intensity = o.fill = o.swirl = o.starter = o.tint = 0
      o.ends[0] = o.ends[1] = 0
      o.after = 0
      o.click = false
      this.busy = this.cathode > 0.4
      return o
    }
    const cold = 1 - this.warm
    // What the lamp is doing *electrically* right now, from the wear on each cathode.
    //
    // A cathode emits thermionically only while its coating is intact. Once the emitter is gone the
    // discharge runs in glow mode at that electrode instead: hundreds of volts of cathode fall, a
    // dim orange bead on the coil, and no arc leaving it. That is the orange end-glow a failing tube
    // shows, and it is per-end because the two cathodes do not wear at the same rate. `wearCathodes`
    // returns loss, so a coil is in glow mode once most of the coating has gone. A tube at the very
    // end of its life has both ends there: it goes dark along its length and shows a bead at each
    // electrode while it keeps trying to strike, which is exactly what a dying tube does.
    const spark = this.wearCathodes(age, run)
    const glowEnds: [number, number] = [spark[0] > 0.75 ? Math.min(1, spark[0]) : 0, spark[1] > 0.75 ? Math.min(1, spark[1]) : 0]
    // A tube with both cathodes failed cannot carry an arc at all; one failed cathode rectifies.
    const rectifying = glowEnds[0] > 0.5 !== glowEnds[1] > 0.5 ? 1 : glowEnds[0] > 0.5 ? 2 : 0
    // Lumen depreciation from hours, plus the dead phosphor in the blackened end bands.
    const eaten = lumenDepreciation(age, spec.phosphor)
    const bandLoss = 1 - Math.min(0.42, endBlackening(age, lamp.starts ?? 0, brand?.bias ?? 1) * 0.5)
    const rated =
      run.drive *
      (spec.phosphor === 'Halophosphate' ? 0.82 : spec.phosphor === 'Specialty' ? 0.7 : 1) *
      // Lumen output for the same arc: some coatings are simply brighter.
      (spec.brand?.light ?? 1) *
      eaten *
      bandLoss *
      (1 - 0.19 * wear) *
      // An arc fed by cathodes that are nearly out of emitter cannot be as bright: the electrodes
      // are in glow mode for part of every cycle and the discharge is starved.
      (0.76 + 0.24 * Math.max(this.emit[0], this.emit[1]))
    // Cathode incandescence: a driven filament glows dull red and near-white at the coil centre.
    // Only a coil with emitter left can do it (a spent one shows glow mode instead), and welded
    // starter contacts hold both filaments at full heat for as long as they are stuck.
    const heat = this.stuck ? 1 : Math.max(0, (this.cathode - 0.25) / 0.75)
    // Output climbs as the tube wall warms and mercury vapour pressure rises. A cold tube makes a
    // fraction of its light; the same curve is used by the shader's cold-tint.
    const steady = 1 - (spec.tube === 'T5' ? 0.5 : 0.38) * cold
    let level = 0,
      swirl = 0,
      starter = 0,
      ends = 0,
      fill = this.fill
    // Magnetic gear modulates its light at twice mains: the arc goes out at every current zero and
    // is restruck by the rising voltage. Worn lamps have a higher reignition voltage and so a
    // deeper dip. This is the 100 Hz flicker people see on cheap fluorescent fittings.
    const ripple = magnetic && !reduced ? rippleDepth(wear, age) : 0
    switch (this.phase) {
      case 'glow':
        starter = 1
        ends = heat * 0.5
        break
      case 'preheat':
        ends = heat
        if (rapid) {
          // Rapid start: a faint discharge creeps out of each heated electrode.
          level = 0.05 * heat
          fill = 0.22 * heat
        }
        break
      case 'flash':
        level = 0.6 * steady
        swirl = 0.6
        ends = heat
        break
      case 'spread': {
        const x = Math.min(1, this.t / Math.max(this.hold, 0.02))
        level =
          steady *
          (reduced
            ? x * x * (3 - 2 * x)
            : pre
              ? 0.6 + 0.4 * x
              : b.start === 'Instant'
                ? 0.7 + 0.3 * x
                : 0.12 + 0.88 * x * x)
        if (magnetic && rapid && !reduced) level *= 1 - 0.35 * (1 - x) * Math.abs(Math.sin(this.clock * 41))
        swirl = reduced ? 0 : (magnetic ? 0.7 : 0.2) * (1 - x)
        ends = heat * (1 - x)
        break
      }
      case 'run':
        level = steady
        if (magnetic && !reduced) {
          // The arc dies at every mains zero crossing. A healthy choke at full current holds most
          // of the output through the gap; a tired lamp restrikes late and dips hard.
          level *= 1 - ripple * (0.5 + 0.5 * Math.sin(2 * Math.PI * RIPPLE_HZ * this.clock - Math.PI / 2))
          if (b.start === 'Instant' && this.t < 0.22) {
            // Cold-cathode strike: the electrodes sputter until they reach emission temperature.
            level *= 1 - 0.3 * Math.abs(Math.sin(this.clock * 67))
            ends = 0.5 * (1 - this.t / 0.22)
          }
        }
        // One spent cathode makes the lamp rectify: it conducts on alternate half-cycles, so the
        // light falls at mains frequency rather than twice mains, which the eye reads as violent
        // flicker. Both spent cathodes mean there is no arc at all.
        if (rectifying === 1) level *= 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(2 * Math.PI * RECTIFY_HZ * this.clock))
        else if (rectifying === 2) level *= 0.06
        if (tired > 0.76 && !reduced && Math.sin(this.clock * 6 + this.side) > 0.945) level *= 0.53
        swirl = reduced
          ? 0
          : Math.min(
              0.8,
              cold * (magnetic ? 0.45 : 0.16) + (age > 0.8 ? 0.3 : 0) + (run.drive < 0.3 ? (0.3 - run.drive) * 1.2 : 0),
            )
        // A running arc keeps the cathodes hot; that glow is the emitter burning, and it stops when
        // the emitter is gone.
        ends *= 0.84
    }
    // How much of the visible tube the arc actually covers. A glow-mode electrode has no arc
    // leaving it, so the discharge only reaches in from whichever end is still emitting.
    if (rectifying === 1) fill *= 0.86
    // Even before a cathode fails outright, a patchy one injects fewer electrons, so the bright
    // part of the arc stops short of that electrode. `emit` is what is left on each coil.
    if (this.phase === 'run') fill *= 0.72 + 0.28 * Math.max(this.emit[0], this.emit[1])
    o.intensity = rated * level
    o.fill = level > 0 ? fill : 0
    // Glow mode and an arc cannot share an electrode. As soon as the discharge has spread past the
    // first fifth of the tube the beads are out, so a worn lamp that does briefly manage to strike
    // reads as a flash and not as a flash behind two orange dots.
    const bead = Math.max(0, 1 - fill / 0.2)
    o.glowEnds = [glowEnds[0] * bead, glowEnds[1] * bead]
    o.rawGlow = glowEnds
    this.detail.ripple = ripple
    this.detail.rectifying = rectifying
    this.detail.cathodeFall = glowEnds[0] > 0 || glowEnds[1] > 0 ? 180 : 12
    // The coating holds light only while the arc is running; a lamp that fails to strike leaves a
    // black tube, not a glowing one. What is left then fades at the phosphor's own rate.
    this.after = this.decay(dt, this.phase === 'run' || this.phase === 'spread' ? o.intensity : 0, spec)
    o.swirl = swirl
    o.starter = starter
    o.tint = cold
    o.ends[0] = o.ends[1] = ends
    o.after = this.after
    // The incandescent glow belongs to the intact cathodes only; a spent one shows glow mode
    // instead, which the shader draws separately so the two are never confused.
    if (glowEnds[0] > 0.5) o.ends[0] = 0
    if (glowEnds[1] > 0.5) o.ends[1] = 0
    if (eol && this.phase === 'run') o.ends[1 - this.side] = 0
    // A lockout returned above: past that point the lamp is running or trying to.
    this.busy =
      this.phase !== 'run' ||
      this.t < 1.2 ||
      (tired > 0.76 && !reduced) ||
      this.after > 0.004
    return o
  }
  /** Advance only the afterglow clock, for the part of a frame the simulation clamped away. */
  catchUp(extra: number) {
    if (extra <= 0) return
    this.after *= Math.exp(-extra / (this.phosphorLife || 0.35))
    if (this.after <= 0.01) this.after = 0
    this.out.after = this.after
  }
  /** Seconds the coating holds light; set from the lamp's phosphor on every step. */
  private phosphorLife = 0
  /**
   * Afterglow decay, in seconds of real time. A triphosphor lamp is dark about a second after the
   * arc stops and a halophosphate one takes noticeably longer, but neither lingers: below one per
   * cent of full output the phosphor is treated as dark and the value snaps to zero, so a switched
   * lamp cannot leave a permanent glow on screen.
   */
  private decay(dt: number, feed: number, spec?: { phosphor?: string }) {
    // Halophosphate coatings have a long tail; triphosphor is fast. Neither is a floor.
    this.phosphorLife = spec?.phosphor === 'Halophosphate' ? 0.85 : spec?.phosphor === 'Specialty' ? 0.5 : 0.35
    if (feed > this.after) this.after = Math.min(1, feed)
    else this.after *= Math.exp(-dt / this.phosphorLife)
    return this.after > 0.01 ? this.after : 0
  }
}

export function condition(e: Part) {
  if (e.fault || e.age >= 1) return 'Failed'
  if (e.age > 0.91) return 'End of life'
  if (e.age > 0.72) return 'Degraded'
  return e.age > 0.1 ? 'Used' : 'Good'
}
