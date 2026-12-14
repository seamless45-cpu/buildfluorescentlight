import { ballastAt, bySlot, judge, specs, starterAt, usesStarter, type Install, type Part } from './catalog'
import {
  cathodeFall,
  FALL_GLOW_V,
  endBlackening,
  lumenDepreciation,
  mercuryOutput,
  rippleDepth,
  rippleAverage,
  startCost,
  RECTIFY_HZ,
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
  /**
   * Air temperature around the lamp, in °C, as it settles in service.
   *
   * A tube's output is governed by its cold-spot temperature, and the cold spot runs at the *air*
   * temperature plus whatever the fixture traps. A surface batten in a corridor sits near room
   * temperature; a sealed or recessed luminaire runs far hotter, which is exactly the case the
   * makers' derating curves exist for. Defaults to the standard 25 °C rating point.
   */
  ambient?: number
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
      /*
       * A compact needs one holder, a linear tube two.
       *
       * Both electrodes of a PLC are in the same base, so the fitting has a single holder and the
       * lamp plugs straight in. Demanding two G13 sockets here — which is what the check did — would
       * have made every compact circuit unlit no matter how it was built.
       */
      else if (lamp && specs[lamp.sku].compact) {
        const holder = e.parts.find(
          (p) => (p.slot || 0) === i && specs[p.sku].kind === 'hardware' && specs[p.sku].style === 'cfl',
        )
        if (!holder) issue = 'Needs a compact lamp holder'
      } else if (!bySlot(e, 'socket', i * 2) || !bySlot(e, 'socket', i * 2 + 1)) issue = 'Missing lamp holder'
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
        /*
         * The drive is the supply, shaped by the mismatch and by the gear's own ballast factor.
         *
         * Ballast factor is the fraction of the lamp's *rated* lumens the gear delivers, and it is
         * a published number per ballast: a cheap under-driven "low energy" unit at 0.86 genuinely
         * makes less light from the same tube than a reference ballast at 1.0, and a high-output
         * one at 1.1 makes more. Folding it in here means the workshop is lit by the gear that is
         * actually fitted — the same tube on two different ballasts gives two different rooms,
         * which is true and was not previously expressible.
         */
        drive: !issue && feed
          ? feed.power * Math.min(1.35, verdict?.drive ?? 1) * (gear ? (specs[gear.sku].factor ?? 1) : 1)
          : 0,
        /*
         * The air the tube actually sits in.
         *
         * A fluorescent lamp's output is set by its cold spot, and the cold spot sits where the
         * coolest part of the envelope is — which for a T8 is the middle of the tube, and for a T5
         * the labelled end. What it settles at is not the room temperature but the room plus what
         * the fixture traps: an open batten is within a couple of degrees of the air, while a
         * sealed or recessed luminaire runs 15-25 °C hotter. That is exactly why the makers'
         * derating curves exist, and why a T5 (optimum 35 °C) thrives in a sealed fitting that a
         * T8 (optimum 25 °C) would be over-driven in.
         *
         * `s.cover` is the catalogue's own flag for a fixture with a diffuser or a sealed body.
         */
        ambient: (s.cover ? 46 : 26) + (s.lamps ?? 1) * 1.2,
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
  /** Seconds spent in the current arc condition, for the physical timers below. */
  private arc = 0
  /**
   * Filament temperature, 0..1.2, integrated from the energy going into the coil and the heat
   * leaving it: tungsten is a small thermal mass with a short time constant, so a filament heats
   * in a fraction of a second and cools almost as fast. This is what makes a starter's preheat
   * pulse visible and a lamp's ends cool after the switch.
   */
  private heat = [0.18, 0.18]
  /**
   * The gas' ionisation, 0..1. An arc does not appear at full brightness: the plasma has to break
   * down across the gap, and each reignition after a mains zero crossing needs enough voltage to
   * re-form the cathode spot. Both are modelled here, so the light flickers at 100 Hz, stutters as
   * the arc catches, and decays when the supply goes away.
   */
  private plasma = 0
  /**
   * Fill pressure, 0..1. The mercury pool's vapour pressure follows the coldest spot on the
   * envelope with a real time constant (a wall takes tens of seconds to warm, and minutes to
   * cool), and it saturates: driving the lamp hotter than its design point costs light, which is
   * why an overdriven lamp is dimmer at the ends than its watts suggest.
   */
  private pressure = 0
  /**
   * Striations: the moving bands of a cold tube. They appear only in a narrow, low-current,
   * low-temperature window, they drift at a few hertz, and they vanish as the tube warms. A flag,
   * not a smooth ramp: the plasma either is in the striating mode or is not.
   */
  private striate = 0
  /** Bimetal strip temperature in a glow starter, 0..1, with hysteresis on the contacts. */
  private bimetal = 0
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
  private begin(phase: Phase, hold = 0, keepTime = false) {
    this.phase = phase
    if (!keepTime) this.t = 0
    this.hold = hold
  }
  /** A lamp that was already running when the world was opened. */
  settle(age = 0) {
    this.begin('run', age > 0.91 ? 1 : Infinity)
    this.t = 5
    this.heat = [0.82, 0.82]
    this.pressure = 1
    this.plasma = 1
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
  /**
   * Heat the two filaments with the energy the gear is putting into them, and let the coil's own
   * thermal constant bring them back down. Tungsten in a draw wire is a few milligrams of metal:
   * it reaches working temperature in a fraction of a second and loses it as fast.
   *
   * `amp` is the fraction of the gear's rated preheat current actually flowing. Full preheat
   * reaches about 1150 °C, which the model stores as 1.0; emission begins near 800 °C (0.66).
   */
  private heatFilaments(dt: number, left: number, right: number) {
    // Radiative loss grows with the fourth power of temperature, so heating slows near the top.
    // A first-order model with a rate set by the coil's thermal mass is close enough to the real
    // curve over the range that matters, and it is stable at any step.
    // The winding itself is tiny, but it sits at the end of a glass stem inside a gas fill and is
    // fed through the fixture's lead wiring: the practical time to emission in a real fitting is
    // about a second, which is exactly what a programmed-start ballast's 1.5 s preheat allows for.
    const tau = 0.62
    const target = [Math.min(1.15, left), Math.min(1.15, right)]
    for (let i = 0; i < 2; i++)
      this.heat[i] += (target[i] - this.heat[i]) * Math.min(1, dt / tau)
  }
  /** Cool both filaments. Called with 0 when nothing is driving them. */
  private coolFilaments(dt: number, left: number, right: number) {
    this.heatFilaments(dt, left, right)
  }
  /**
   * Thermionic emission available from the two electrodes, 0..1. An arc needs emission above about
   * 0.6 (800 °C); below that the discharge has to run in glow mode and the lamp will not strike.
   */
  private emission() {
    const e = Math.min(this.heat[0], this.heat[1])
    return Math.max(0, Math.min(1, (e - 0.6) / 0.4))
  }
  /**
   * How bright a cathode at temperature `this.heat[end]` looks. A coil is black below about
   * 700 °C, cherry red by 900, and the centre of the winding is near white at 1100. The steep
   * curve is why a filament reads as either cold or glowing, with very little in between.
   */
  private glowOf(end: number) {
    const t = Math.max(0, Math.min(1.15, this.heat[end] ?? 0))
    // Barely visible at 0.45 of full heat, clearly cherry-red by 0.75, near-white at full.
    return Math.max(0, Math.min(1, Math.pow(Math.max(0, (t - 0.42) / 0.45), 1.4)))
  }
  step(dt: number, run: Run, reduced = false): Glow {
    const o = this.out
    // A lamp that stops being driven must stop looking driven. These are reset here rather than
    // left to the branch below, so no path can leave a stale glow or a stale arc on the glass.
    o.glowEnds = [0, 0]
    o.rawGlow = [0, 0]
    o.click = false
    if (!run.drive || !run.lamp || !run.gear) {
      this.begin('off')
      this.stuck = false
      this.tries = 0
      this.fill = 0
      // The coil is a small lump of tungsten: with no current in it, it is dark within a few
      // tenths of a second. The gas loses its ionisation faster still, so the arc cannot linger.
      // The mercury pool and the glass are the slow part: they hold their heat for minutes.
      this.coolFilaments(dt, 0, 0)
      this.pressure = Math.max(0, this.pressure - dt / 260)
      this.plasma = 0
      this.striate = 0
      this.bimetal = Math.max(0, this.bimetal - dt / 1.1)
      o.intensity = o.fill = o.swirl = o.starter = 0
      o.tint = 1 - this.pressure
      this.after = this.decay(dt, 0)
      o.after = this.after
      // Electrodes stay dull red for a moment after the arc is interrupted, and only the intact
      // ones: a cathode with no emitter left has nothing to heat to incandescence.
      const spent = run.lamp ? this.wearCathodes(run.lamp.age, run) : ([0, 0] as const)
      o.ends[0] = spent[0] > 0.5 ? 0 : this.glowOf(0)
      o.ends[1] = spent[1] > 0.5 ? 0 : this.glowOf(1)
      this.busy = Math.max(...this.heat) > 0.35 || this.after > 0.004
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
    /**
     * A timed starter does not sense the filament: it holds the preheat for a fixed period chosen
     * by its design, and then pulses. The list is the family's own timing, from the datasheets.
     */
    const preheat = () =>
      st?.style === 'st8' ? 0.9 : st?.style === 'st7' ? 1.3 + 0.3 * this.rnd() : st?.style === 'st6' ? 1.45 : 1.7
    const sub = Math.min(dt, 0.12)
    this.t += sub
    this.clock += sub
    // Phase durations are not chosen here: they are whatever the physical timers below take. The
    // only thing set up front is how hard the gear drives the filaments during preheat.
    // Rapid-start gear has a dedicated cathode winding: 3.6 V at 0.36 A on each filament whether the
    // lamp is running or not, which is more heating than a choke's preheat circuit can deliver.
    const rapid = b.start === 'Rapid' || b.start === 'Soft preheat'
    const heatRate = rapid ? 1.15 : pre ? 1.05 : b.kind === 'magnetic' ? 0.7 : 1.15
    const driveHeat = (rate: number, into: [number, number] = [rate, rate]) => this.heatFilaments(sub, into[0], into[1])

    if (this.phase === 'off') {
      this.tries = 0
      // A glow can's contacts are open when the sequence begins, so the first phase is always the
      // glow discharge that heats its bimetal. A timed starter starts with them closed.
      this.bimetal = 0
      // The first step after a switch-on only picks the starting method. The gear does not begin
      // heating the lamp until the step *after* that, so the filament curve starts from cold.
      if (reduced) this.begin('spread', 0.5)
      else if (pre) timed ? this.begin('preheat', preheat()) : this.begin('glow')
      else if (b.start === 'Rapid') this.begin('preheat', magnetic ? 0.55 : 0.35)
      else if (b.start === 'Instant') {
        // Instant-start gear applies its 600 V open-circuit voltage to a cold lamp and the arc
        // holds with no preheat at all. This is the expensive way to start a tube.
        this.chargeStart(run)
        this.begin('spread', magnetic ? 0.07 : 0.03)
      }
      else if (b.start === 'Programmed') this.begin('preheat', 1.05 + 0.35 * wear)
      else if (b.start === 'Soft preheat') this.begin('preheat', 0.65)
      else this.begin('preheat', 0.1)
      // Nothing has started heating on the step that chooses the method: preheat is the phase that
      // does that, and it begins on the next step.
      this.out.fill = 0
      return this.out
    }
    const retry = () => {
      // Plain glow starters and magnetic gear keep trying for ever. Protected parts give up.
      const limit = st?.kind === 'safety' ? 7 : st?.kind === 'starter' ? 3 : pre || magnetic ? Infinity : 3
      if (this.tries >= limit) this.begin('lockout')
      else if (!pre) this.begin('preheat', 0.3 + 0.5 * this.rnd())
      else if (timed) this.begin('preheat', preheat())
      else this.begin('glow')
    }
    switch (this.phase) {
      case 'glow': {
        // The glow discharge runs between the starter's bimetal contacts, and the strip heats in
        // the discharge itself. Its temperature is integrated from the discharge power (which is
        // the mains voltage, less the two cathode falls, driving a trickle through the choke) and
        // the heat leaving the strip. A worn can closes later and less predictably.
        // A worn can's bimetal has lost its calibration: it closes later, and not by the same
        // amount twice. It still closes, because the strip is heated by the discharge itself.
        const power = 1.15 * (1 - 0.22 * stAge) * (0.94 + 0.12 * this.rnd())
        this.bimetal = Math.min(1.3, this.bimetal + sub * (power / 0.62 - this.bimetal / 1.15))
        // No current flows in the cathodes while the contacts are open, so they cool. This is the
        // gap between the glow phase and the preheat: a real starter's lamp is dark first.
        driveHeat(0)
        if (this.bimetal >= 1) {
          // The strip has closed. The cathodes are now in circuit and begin to heat; a worn
          // starter can weld shut here, which is a fault rather than a start.
          const stuck = stAge > 0.7 && this.rnd() < stAge - 0.55
          this.stuck = stuck
          // The strip closes at its own pace and needs about a second and a half to cool again;
          // that cooling period is the preheat, so it starts now rather than when the phase does.
          this.begin('preheat', Math.max(0.4, 1.15 - 0.5 * stAge))
          this.t = 0
        }
        break
      }
      case 'preheat': {
        // Contacts closed: the filaments carry the full preheat current and heat with their own
        // short time constant, while the starter's contacts stay closed. Emission begins around
        // 800 C; the arc will strike reliably a little above that.
        driveHeat(heatRate)
        // A glow can's bimetal cools while its contacts are closed, and the contacts open when it
        // is cold again. That cooling *is* the preheat period, so it is read when the phase is
        // entered and left alone afterwards; a timed starter or a programmed ballast owns its own
        // period and must not have it overwritten.
        if (!timed && pre) this.bimetal = Math.max(0, this.bimetal - sub / 1.45)
        // Welded contacts hold the cathodes at full heat and never interrupt the choke, so there is
        // no strike at all. The lamp sits there with both ends glowing until something is done; the
        // cathode temperature is applied below, from `stuck`, along with the rest of the output.
        if (this.stuck) break
        // A timed starter delivers its pulse at the end of its own preheat period, so the lamp is
        // held there until the time is up. A glow can opens when its bimetal cools, which is what
        // `hold` tracks, so either way the period is physical rather than chosen here.
        const ready = Math.min(this.heat[0], this.heat[1]) > 0.92
        if (this.t >= this.hold || (ready && (!timed || rapid))) {
          if (pre) {
            // The contact opens and the choke delivers its inductive kick.
            o.click = true
            this.tries++
            this.bimetal *= 0.8
            // Whether the arc catches is a question of thermionic emission, not of luck: the
            // filaments have to be hot enough to supply electrons, the gas has to be easy enough
            // to break down, and a maker whose cathodes run hotter gets there sooner. The rnd()
            // is the small scatter of a real gap breaking down, not the outcome itself.
            let chance =
              (this.emission() - 0.55) * 2.4 -
              0.25 * Math.max(0, age - 0.5) -
              0.2 * wear +
              (timed ? 0.3 : 0) +
              (ease2 - 1) * 0.35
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
      }
      case 'flash':
        if (this.t >= this.hold) {
          this.fill = 0
          retry()
        }
        break
      case 'spread': {
        // The arc does not slide smoothly down the tube. It jumps: a cathode spot forms, a bright
        // filament of plasma runs a few centimetres, it hesitates, and it jumps again. The fill
        // here is quantised into plasma filaments arriving, with a dwell between them, which is
        // what a tube looks like in the half-second after the strike.
        this.arc += sub
        // How fast the bead crosses the tube is a property of the gear, not of the pulse that
        // started it: a 0.1 s starter pulse and a 1.5 s programmed preheat both produce the same
        // arc once it has caught.
        const rate = reduced ? 1.6 : rapid ? 0.9 : 1
        // A stuttering advance: each step is a new filament, and the gap between steps is jittered
        // rather than a smooth sweep. Measured from where the arc already is, so it can never skip
        // a band: one filament extends the discharge by one step.
        // The bead of plasma travels down the tube at a speed set by the gear and the quality of
        // the strike. The phase is over when it reaches the far end — not when a timer says so.
        // A weak strike leaves a bead that crawls and dies short of the end, so the tube runs with
        // a partial arc; that is what a lamp at the end of its life looks like when it strikes.
        // Instant start has no starter and no preheat: the cold cathode is pulled into field
        // emission by 600 V and the discharge avalanches down the tube in a few tens of
        // milliseconds. Programmed and rapid start grow a bead that takes a good fraction of a
        // second to cross.
        const speed = (b.start === 'Instant' ? 14 : b.kind === 'electronic' ? 2.6 : 2.1) * (reduced ? 3 : 1)
        this.fill = Math.max(this.fill, Math.min(1, this.fill + Math.max(0, sub * speed * rate)))
        if (this.fill >= 0.999) this.begin('run', eol ? 0.25 + 1.4 * this.rnd() : Infinity)
        break
      }
      case 'run':
        this.fill = 1
        // A running arc keeps its own electrodes hot, so the filaments settle at emission
        // temperature without any extra heating circuit.
        driveHeat(0.28)
        // Mercury vapour pressure follows the coldest spot on the glass, not a stopwatch. It rises
        // while the arc warms the wall and falls when the tube is cold, and it is the *only* reason
        // a tube is dim for the first minute. Fast-warming makers and thin T5 envelopes differ.
        {
          const wall = spec.tube === 'T5' ? 34 : spec.tube === 'T12' ? 62 : 48
          const drive = Math.min(1.35, run.drive)
          /*
           * The cold-spot temperature the lamp is heading for, as a fraction of its design point.
           *
           * This used to target as high as 1.05, and `mercuryOutput` caps at 1, so a lamp that had
           * been running for a while produced 5% more pressure than it could use and the output sat
           * a tenth above rated — a lamp cannot be brighter than its rated lumens from warm-up, and
           * it made the whole room drift bright over the first two minutes.
           *
           * The wall constant matters more than it looks. `wall` is a 48 s time constant, so the
           * model reached full output in about a minute; real T8 lamps take 2-4 minutes to reach
           * 90% of output from cold, because the cold spot is the *coldest* part of the envelope and
           * it lags the wall it sits on. The constant is stretched to match, with T5 faster and T12
           * slower as their envelopes are.
           */
          const target = Math.min(1, Math.pow(drive, 1.3) * (0.86 + 0.18 * speed))
          this.pressure = Math.min(target, this.pressure + (sub / (wall * 2.6 * speed)) * (target - this.pressure))
          // Striations need a cold wall, a lower-than-design current, and they only appear in a
          // band: a cold lamp on reduced drive, not a warm one and not a hard-driven one.
          const wants =
            !reduced && this.pressure < 0.55 && drive < 1.02 ? Math.min(1, (0.55 - this.pressure) / 0.35) * 0.85 : 0
          this.striate += (wants - this.striate) * Math.min(1, sub * 1.7)
        }
        // A lamp with exhausted emitter rectifies and cannot hold the arc.
        if (eol && this.t >= this.hold) {
          if (!pre) this.tries++
          retry()
        }
        break
      case 'lockout':
        this.fill = 0
        this.stuck = false
          this.coolFilaments(dt, 0, 0)
        this.plasma = Math.max(0, this.plasma - sub * 8)
        this.striate = Math.max(0, this.striate - sub)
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
      this.busy = Math.max(...this.heat) > 0.35
      return o
    }
    // A cold wall. `pressure` is the mercury pool's actual vapour pressure, so what the eye sees
    // and what the shader tints are both driven by the same number rather than a decay curve.
    const cold = 1 - Math.min(1, this.pressure)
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
    const eaten = lumenDepreciation(age, spec.phosphor, spec.maintain)
    const bandLoss = 1 - Math.min(0.42, endBlackening(age, lamp.starts ?? 0, brand?.bias ?? 1) * 0.5)
    const rated =
      run.drive *
      (spec.phosphor === 'Halophosphate' ? 0.82 : spec.phosphor === 'Specialty' ? 0.7 : 1) *
      /*
       * Luminous efficacy of the coating, relative to the reference.
       *
       * This used to multiply straight through, so a maker listed at 1.06 made the lamp produce
       * 106% of its own rated lumens — a tube brighter than the label on it, which is not a thing
       * that can happen. A coating that is genuinely better at converting the arc's 254 nm into
       * visible light shows up as *higher initial lumens for the same wattage*, which the catalogue
       * already states in the lamp's own data. Here it is bounded to the rated output: the brand
       * factor can only hold a lamp nearer its rating, never above it.
       */
      Math.min(1, spec.brand?.light ?? 1) *
      eaten *
      bandLoss *
      (1 - 0.19 * wear) *
      // An arc fed by cathodes that are nearly out of emitter cannot be as bright: the electrodes
      // are in glow mode for part of every cycle and the discharge is starved.
      (0.76 + 0.24 * Math.max(this.emit[0], this.emit[1]))
    // Cathode incandescence comes straight from the filament temperature. A coil below about
    // 700 C is black; by 900 C it is visibly cherry-red, and at 1100 C the centre of the winding
    // is near white. The curve is steep, which is why a filament looks either cold or glowing and
    // almost never in between.
    const heat = (end: number) => (this.stuck ? 1 : this.glowOf(end))
    // Output follows the mercury vapour pressure, with the real saturation: below its design
    // cold-spot temperature a lamp loses most of its light, and above it the pressure climbs past
    // the optimum and output rolls off again, which is why an overdriven lamp does not simply get
    // brighter. A cold tube makes a fraction of its output; the proportion depends on the fill.
    const fill_pressure = Math.min(1, this.pressure)
    // `pressure` can sit slightly above 1 on an overdriven lamp; that excess is what costs light,
    // so it is taken from the *unclamped* value. Reading it from the clamped one made this zero
    // always, and an overdriven lamp simply got brighter than its rating.
    const overdrive = Math.max(0, this.pressure - 1)
    // Tube family and the room it is in, both of which change the mercury pressure the lamp settles at.
    // `ambient` comes from the fitting's surroundings; a sealed luminaire runs well above the room.
    const steady =
      mercuryOutput(fill_pressure, spec.tube, run.ambient ?? 25) * (1 - 0.22 * overdrive)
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
        ends = Math.max(heat(0), heat(1)) * 0.5
        break
      case 'preheat': {
        ends = Math.max(heat(0), heat(1))
        if (rapid) {
          // Rapid start holds ~3.6 V on the cathodes all the time, so once they are warm the
          // discharge creeps out of them: a dim, hissing pink glow at each end, with no arc yet.
          // It appears from the first moment the filaments are hot enough to emit.
          const pre = Math.max(0, Math.min(1, (Math.min(this.heat[0], this.heat[1]) - 0.5) / 0.3))
          level = 0.06 * pre
          fill = 0.25 * pre
          ends = Math.max(ends, pre * 0.55)
        }
        break
      }
      case 'flash':
        // The contact opened and the arc did not hold: a short, bright flash of a discharge with
        // no full-length arc behind it. `fill` is a small fraction of the tube, which is what a
        // failed strike looks like in the glass and what the shader draws.
        level = 0.6 * steady
        swirl = 0.6
        fill = Math.max(fill, 0.55)
        ends = Math.max(heat(0), heat(1))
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
        ends = Math.max(heat(0), heat(1)) * (1 - x)
        break
      }
      case 'run': {
        level = steady
        // The arc is not a constant. It is re-struck twice every mains cycle, and whether it takes
        // depends on the voltage still available after the choke, on the electrode's condition and
        // on how ionised the gas already is. Integrating that gives a light with real character:
        // a steady 100 Hz breathing on magnetic gear, occasional deep dips as the arc misses, and
        // the stutter of a worn lamp. None of it is a sine wave.
        // A reignition failure is a rare event, not a coin toss per frame. Its chance per second
        // rises with the ripple the choke cannot smooth and with how little emission the cathodes
        // still have, so a healthy lamp almost never misses and a tired one stutters.
        /*
         * `ripple` now already carries the healthy lamp's 30% swing, so it must not also drive the
         * *random* dropouts: doing both made a healthy magnetic installation miss the arc about
         * twice a second, which reads as a fault rather than as mains hum. A miss is an ageing
         * event — a spent cathode and a high reignition voltage — so it is keyed to those alone.
         */
        const missRate = (0.01 + 0.5 * Math.max(wear, age - 0.55, 0)) * (1 - 0.55 * this.emission())
        const misses = magnetic && !reduced && this.rnd() < missRate * sub ? 0.4 + 0.4 * this.rnd() : 1
        // Instant start leaves the electrodes cold, so the arc sputters for the first fifth of a
        // second until the discharge itself has heated them.
        const coldStart = b.start === 'Instant' && this.t < 0.22 ? 0.65 + 0.35 * this.rnd() : 1
        this.plasma += (1 - this.plasma) * Math.min(1, sub * 22)
        level *= this.plasma * misses * coldStart
        /*
         * The 100 Hz modulation itself, which is the defining visual signature of magnetic gear.
         *
         * It was computed above and reported in `detail.ripple` for the sound model, but it was
         * never applied to the light: the lamp's output was the same on a magnetic ballast as on
         * an electronic one, apart from occasional random dropouts. The single most obvious thing
         * about a magnetically ballasted installation was therefore absent.
         */
        level *= rippleAverage(this.clock, sub, ripple)
        // One spent cathode makes the lamp rectify: it conducts on alternate half-cycles, so the
        // light falls at mains frequency rather than twice mains, which the eye reads as violent
        // flicker. Both spent cathodes mean there is no arc at all.
        if (rectifying === 1) level *= 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(2 * Math.PI * RECTIFY_HZ * this.clock))
        else if (rectifying === 2) level *= 0.06
        // A tired lamp's arc wanders and occasionally drops out. This is a real, irregular event,
        // not a rhythm: it is driven by the same wear and by how close the lamp is to its end.
        if (tired > 0.76 && !reduced && this.rnd() < (tired - 0.76) * 0.06) level *= 0.4
        swirl = reduced
          ? 0
          : Math.min(
              0.85,
              this.striate * (0.7 + 0.3 * Math.sin(this.clock * 2.1)) +
                cold * (magnetic ? 0.45 : 0.16) +
                (age > 0.8 ? 0.3 : 0) +
                (run.drive < 0.3 ? (0.3 - run.drive) * 1.2 : 0),
            )
        ends = Math.max(heat(0), heat(1)) * 0.84
        break
      }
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
    // The cathode fall is the power the electrodes absorb, and it depends on the gear's frequency:
    // about 10 V per electrode on a 50 Hz magnetic choke, 6 V on 45 kHz electronic gear.
    this.detail.cathodeFall =
      glowEnds[0] > 0 || glowEnds[1] > 0 ? FALL_GLOW_V : cathodeFall(b.kind === 'electronic' ? 45000 : 50)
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
