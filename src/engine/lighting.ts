import * as T from 'three'
import { length, specs, type Part } from '../game/catalog'
import type { Ambience } from '../game/audio'
import { LampSim } from '../game/power'
import { lampCct, phosphorSpectrum, unitLuminance } from '../game/lampcolor'
import { templates } from '../game/world'
import type { Session } from '../game/session'
import { beam, suspension, transmission, type LampRig } from './models'
import { directions, irradiance, lightBudget, nx, ny, nz, tubeAxes, volumeData, volumeScale } from './shading'

export interface FixtureLight {
  o: Part
  pos: T.Vector3
  normal: T.Vector3
  axis: T.Vector3
  rigs: LampRig[]
  power: number
  color: T.Color
  score: number
  bounce: T.Vector3
}

export function makeLight(o: Part, rigs: LampRig[]): FixtureLight {
  const s = specs[o.sku],
    hang = suspension(s) && !o.finish?.startsWith('suspended') ? 0.46 : 0
  const q = new T.Quaternion(...o.q)
  const normal = new T.Vector3(0, 0, 1).applyQuaternion(q)
  const axis = new T.Vector3(1, 0, 0).applyQuaternion(q)
  const pos = new T.Vector3(...o.p).addScaledVector(normal, 0.24 + hang)
  const bounce = pos.clone().addScaledVector(normal, Math.min(2.35, Math.max(0.34, pos.y - 0.2)))
  return { o, normal, axis, pos, rigs, power: 0, score: 0, color: new T.Color(), bounce }
}

const hash = (id: string) => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}

export class Illumination {
  sun = new T.DirectionalLight('#ffe2bc', 5.8)
  ambient = new T.HemisphereLight('#d6e5ff', '#ffe1c2', 0.9)
  lights: T.PointLight[] = []
  lamps: FixtureLight[] = []
  /** Some lamp is starting, flashing or flickering and needs full-rate frames. */
  busy = false
  /** Slow visible change only, such as striations in a cold tube. */
  drift = false
  /** Eye adaptation, applied as tone-mapping exposure. */
  exposure = 1
  /** Chromatic adaptation gain, from the colour of the light at the camera. */
  readonly adaptGain = new T.Vector3(1, 1, 1)
  private adaptTint = new T.Vector3(1, 1, 1)
  /** Cached per-SKU phosphor modulation, so the spectrum is not rebuilt every frame. */
  private spectra = new Map<string, T.Vector3>()
  /** Sound cues for the player, summed over the lamps nearest the camera. */
  readonly sound: Ambience = {
    hum: 0,
    choke: 0,
    click: 0,
    glow: 0,
    spark: 0,
    strike: 0,
    fail: 0,
    flicker: 0,
    electronic: false,
  }
  private keyLight?: T.SpotLight
  private sims = new Map<string, LampSim>()
  private live = new Set<string>()
  private rev = -1
  private gridStamp = ''
  private test = 0
  /** Last revision the lighting pass saw, so a circuit change is never throttled away. */
  private circuitRev = -1
  private id = ''
  private gridAt = 0
  /** Which lamps are actually lit: a change here recolours the room and cannot wait. */
  private litStamp = ''
  private lampStamp = ''
  private c = new T.Color()
  private v = new T.Vector3()

  constructor(
    public scene: T.Scene,
    public session: Session,
    localShadows = true,
    budget = 6,
  ) {
    const sun = this.sun
    sun.position.set(-16, 8.5, -8.5)
    sun.castShadow = true
    // The sun never moves and the room is static, so a 1024 map is plenty and costs a quarter of
    // the fill of 2048. Resolution here was buying almost nothing: the room is lit mostly by its
    // lamps, and the sun's shadows are broad.
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.016
    sun.shadow.bias = -0.00022
    sun.shadow.radius = 2
    sun.shadow.camera.left = sun.shadow.camera.bottom = -11
    sun.shadow.camera.right = sun.shadow.camera.top = 11
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 49
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.autoUpdate = false
    sun.shadow.needsUpdate = true
    scene.add(sun, this.ambient, sun.target)
    // The direct-lamp budget is a shader cost paid by every lit pixel, so weak renderers get fewer
    // local lights while the probe volume keeps the rest of the room evenly filled.
    lightBudget.count = budget
    for (let i = 0; i < budget; i++) {
      const light = new T.PointLight(0xffffff, 0, 6.5, 2)
      this.lights.push(light)
      scene.add(light)
    }
    if (localShadows) {
      const spot = (this.keyLight = new T.SpotLight('#ffffff', 0, 7, Math.PI * 0.43, 0.65, 2))
      spot.castShadow = true
      spot.shadow.mapSize.set(768, 768)
      spot.shadow.radius = 4
      spot.shadow.camera.near = 0.065
      spot.shadow.normalBias = 0.012
      spot.shadow.bias = -0.00045
      spot.shadow.autoUpdate = false
      scene.add(spot, spot.target)
    }
  }
  dispose() {
    this.sun.shadow.dispose()
    this.keyLight?.shadow.dispose()
  }

  // One-bounce irradiance volume. All sources contribute, even beyond the direct light budget.
  private bounce() {
    const { w } = this.session,
      [, width, , height] = templates[w.template]
    const fills = w.day ? w.objects.filter((o) => o.sku === 'window').length : 0
    let i = 0
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const X = ((x + 0.5) / nx - 0.5) / volumeScale.x,
            Y = (y + 0.5) / ny / volumeScale.y,
            Z = ((z + 0.5) / nz - 0.5) / volumeScale.z
          const distance = Math.abs(X + width * 0.5)
          const daylight = fills ? 1.62 / (1 + 0.11 * distance * distance + 0.32 * (Y - height * 0.48) ** 2) : 0
          let r = daylight * 0.87,
            g = daylight * 0.96,
            b = daylight * 1.1
          for (const l of this.lamps) {
            if (l.power < 0.01) continue
            const p = l.pos,
              t = l.bounce
            const v =
              l.power *
              (0.37 / (2.4 + (X - t.x) ** 2 + (Y - t.y) ** 2 + (Z - t.z) ** 2) +
                0.18 / (0.54 + (X - p.x) ** 2 + (Y - p.y) ** 2 + (Z - p.z) ** 2))
            r += l.color.r * v
            g += l.color.g * v
            b += l.color.b * v
          }
          volumeData[i++] = Math.min(255, r * 63)
          volumeData[i++] = Math.min(255, g * 63)
          volumeData[i++] = Math.min(255, b * 63)
          volumeData[i++] = 255
        }
    irradiance.needsUpdate = true
  }
  /** Indirect light level around a point, read back from the CPU copy of the volume. */
  private volumeCell(p: T.Vector3) {
    const cell = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
    const x = cell(p.x * volumeScale.x + 0.5, nx),
      y = cell(p.y * volumeScale.y, ny),
      z = cell(p.z * volumeScale.z + 0.5, nz)
    return 4 * (x + nx * (y + ny * z))
  }
  private ambientAt(p: T.Vector3) {
    const i = this.volumeCell(p)
    return (volumeData[i] * 0.3 + volumeData[i + 1] * 0.6 + volumeData[i + 2] * 0.1) / 63
  }
  /** The colour of the light at a point, as the probe volume holds it. */
  private ambientColorAt(p: T.Vector3, out: T.Vector3) {
    const i = this.volumeCell(p)
    const r = volumeData[i] / 63,
      g = volumeData[i + 1] / 63,
      b = volumeData[i + 2] / 63
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (luma < 0.004) return out.set(1, 1, 1)
    // Normalise to unit luminance: it is the *hue* of the illuminant that gets discounted, not its
    // brightness, which the exposure term already handles.
    return out.set(r / luma, g / luma, b / luma)
  }

  update(now: number, camera: T.Camera, dt: number, frameGap = dt) {
    const game = this.session,
      w = game.w,
      day = w.day,
      first = this.id !== w.id
    if (first) this.sims.clear()
    const retest = this.test !== game.test
    this.test = game.test
    const prune = this.rev !== game.revision
    if (prune) {
      this.rev = game.revision
      this.live.clear()
    }
    // A change in the circuit is a change the eye must see: the frame loop throttles work while
    // the picture is still, so mark the lighting pass busy for this frame and let the fade run.
    if (game.revision !== this.circuitRev) {
      this.circuitRev = game.revision
      this.busy = true
    }
    const outdoors = ['canopy', 'empty'].includes(w.template)
    this.ambient.intensity = day ? (outdoors ? 1.8 : 0.52) : 0.17
    this.sun.intensity = day ? 11.6 : 0.058
    this.scene.environmentIntensity = day ? 0.46 : 0.106
    const c = this.c,
      reduced = game.settings.flash,
      speed = game.settings.speed
    let busy = false,
      drift = false
    const sound = this.sound
    sound.hum = sound.choke = sound.click = sound.glow = sound.spark = sound.strike = sound.fail = sound.flicker = 0
    sound.electronic = false
    let stamp = (day ? 'd' : 'n') + w.id + ':' + game.revision + ';'
    // A coarse "which lamps are lit" signature: one character per lamp, so a strike or a death is
    // distinguishable from a lamp that is merely dimming through its warm-up.
    let lit = (day ? 'd' : 'n') + w.id + ':'
    for (const l of this.lamps) {
      l.color.setRGB(0, 0, 0)
      l.power = 0
      const runs = game.circuit.runs.get(l.o.id),
        s = specs[l.o.sku]
      if (!runs) continue
      const near = camera.position.distanceToSquared(l.pos),
        pass = transmission(s)
      for (const rig of l.rigs) {
        const run = runs[rig.index]
        if (!run?.lamp) continue
        const lamp = run.lamp,
          ts = specs[lamp.sku],
          special = ts.phosphor === 'Specialty'
        let sim = this.sims.get(lamp.id)
        if (!sim) {
          sim = new LampSim(hash(lamp.id))
          this.sims.set(lamp.id, sim)
          if (first && run.drive) sim.settle(lamp.age)
        }
        if (prune) this.live.add(lamp.id)
        if (retest) sim.restart()
        const g = sim.step(dt, run, reduced)
        // Afterglow is a real-time phosphor decay, not something that should speed up when the
        // frame rate drops. `dt` is clamped for arc stability, so top the fade up separately.
        if (frameGap > dt + 0.02) sim.catchUp(frameGap - dt)

        c.set(ts.color!)
        /*
         * Compensate the colour's own luminance.
         *
         * `c` is a pure chromaticity: sRGB cannot hold a saturated 2700 K at full brightness, so
         * the warm lamps arrive dimmer than the cool ones even at identical wattage. Dividing by
         * the colour's luminance puts the brightness back where the physics says it belongs — the
         * power term — so a warm room is as bright as a cool one, only warmer. Without this the
         * 827 lamps lit the workshop at roughly half the level of the 865s for no stated reason.
         */
        c.multiplyScalar(unitLuminance([c.r, c.g, c.b]))
        if (ts.phosphor === 'Halophosphate') {
          c.r *= 0.93
          c.b *= 0.854
        }
        // A cold discharge is dimmer and slightly pink until the mercury vapour builds up.
        if (!special && g.tint > 0.02) {
          c.r *= 1 + 0.05 * g.tint
          c.g *= 1 - 0.11 * g.tint
          c.b *= 1 - 0.03 * g.tint
        }
        /*
         * Dimming shifts the colour, and it shifts it toward magenta.
         *
         * A fluorescent lamp's colour is defined at full output, where the mercury vapour pressure
         * is highest and the arc is at its most blue-green. Turn it down and the pressure falls,
         * which costs the green far more than the red: the 546 nm mercury line loses intensity
         * while the 611 nm phosphor red holds up, so the tube walks off the blackbody locus into
         * the magenta region. Measured, a lamp dimmed over the usual range drops roughly 465 K in
         * colour temperature with a visible loss of green.
         *
         * This is why a dimmed fluorescent room looks subtly wrong in a way a dimmed incandescent
         * one never does — skin goes pink rather than orange. Reported separately from the
         * cold-start tint above because the two have different causes: that one is pressure that
         * has not come up yet, this one is pressure that has been turned down.
         */
        // `run.drive` is the electrical drive as the ballast actually delivers it, so this follows
        // a dimmer, a weak choke or an undervoltage supply equally.
        if (!special && run.drive < 0.94) {
          const d = Math.min(1, (0.94 - run.drive) / 0.8)
          c.r *= 1 + 0.045 * d
          c.g *= 1 - 0.085 * d
          c.b *= 1 + 0.02 * d
        }
        // A tube that has lost its emitter runs weak and cold at the ends; the arc narrows there.
        // The tint is a material property, so it stays with the glass; but a lamp that is not
        // running gets no emissive light at all. A spent tube must go black, not keep a ghost.
        const spent = Math.max(0, (lamp.age - 0.45) / 0.55)
        const glowing = g.fill > 0.001 && g.intensity > 0.001
        rig.lamp.emissive.copy(c).multiplyScalar(glowing ? 1 - 0.25 * spent : 0)
        rig.lamp.emissive.b += glowing ? 0.05 * spent : 0
        // The shader draws the arc; the afterglow is passed as the fourth arc channel so a lamp
        // that has just been switched off keeps the phosphor's own fade, then goes fully dark.
        rig.arc.value.set(g.intensity * (special ? 1.56 : 3.7), g.fill, g.swirl, now % 628)
        /*
         * The tube's colour: base spectrum per SKU, cached; the ripple's skew applied per lamp.
         *
         * The mercury spectrum does not dim uniformly across a mains cycle. The 405 and 436 nm
         * lines come from the mercury *ion*, whose population collapses as the arc current falls
         * toward the end of each half-cycle, so they swing almost completely; the 546 nm green and
         * 611 nm red lines come from neutral excited mercury and the phosphor, and hold on at
         * roughly -30 % and -70 % of the total swing. Measured per-wavelength modulation at 45 %
         * overall is about 0 % at 405/436 nm, -30 % at 544 nm, -70 % at 611 nm.
         *
         * What survives to the eye is not a shimmer — 100 Hz is far above flicker fusion — but a
         * few percent of redder *average* light from a choke-ballasted lamp, because red and green
         * are what is left when the blue is gone. The depth comes from the running gear, so the
         * shift is zero on electronic gear, where the arc does not ripple at all. It is applied at
         * copy time rather than baked into the cache: a lamp whose first frame was unlit still
         * gets the right colour once it strikes.
         */
        let base = this.spectra.get(ts.sku)
        if (!base) {
          const spec = phosphorSpectrum(ts.phosphor, lampCct[ts.code ?? ''] ?? 4000)
          base = new T.Vector3(...spec.modulation)
          this.spectra.set(ts.sku, base)
        }
        const swing = Math.min(1, sim.detail.ripple / 0.45)
        rig.spectrum.value.set(
          base.x * (1 + 0.035 * swing),
          base.y,
          base.z * (1 - 0.06 * swing),
        )
        rig.end.value.set(g.ends[0], g.ends[1], Math.min(1, lamp.age * lamp.age * 0.94), g.after)
        // Glow mode at a spent cathode. It is drawn only for the ends that have actually lost their
        // emitter, so a worn lamp reads as one or two small orange beads, never as a lit tube.
        rig.glow.value.set(g.glowEnds[0], g.glowEnds[1])
        if (rig.starter) rig.starter.opacity = g.starter * (0.62 + 0.38 * Math.sin(now * 83 + rig.index * 2))
        // Light that is going out still has to be drawn: the afterglow fade and the cooling
        // electrodes are a visible change, and without this the loop idles and leaves a frozen
        // glow on the glass until the next repaint.
        if (g.after > 0.004 || g.ends[0] > 0.004 || g.ends[1] > 0.004 || g.glowEnds[0] || g.glowEnds[1]) busy = true
        const out = g.intensity * g.fill
        // Halo follows the lit arc and the afterglow, but never a spent, dead lamp.
        if (rig.halo) rig.halo.opacity = lamp.age >= 1 ? 0 : Math.min(0.37, (out + 0.34 * g.after) * 0.29)
        const gain = out * (ts.watts! / 36) * 1.81 * pass
        l.power += gain
        l.color.r += c.r * gain
        l.color.g += c.g * gain
        l.color.b += c.b * gain

        if (sim.busy) busy = true
        if (g.swirl > 0.03 && near < 400) drift = true
        // Sound is mixed by distance, but only from lamps the player could actually hear.
        if (near < 260) {
          const close = 1 / (1.6 + near * 0.35)
          const gear = run.gear ? specs[run.gear.sku] : undefined
          if (run.drive && gear) {
            const worn = 1 + 2 * (run.gear!.age || 0)
            if (gear.kind === 'magnetic') sound.choke += close * worn * (1 + (g.swirl > 0.05 ? 0.4 : 0))
            else {
              sound.hum += close * worn
              sound.electronic = true
            }
          }
          if (g.click) sound.click += 1 / (1 + near * 0.08)
          sound.glow += g.starter * close * 0.8
          if (g.swirl > 0.05) sound.spark += g.swirl * close
          // The moment the arc reaches full length is the strike; a flash is a failed one.
          if (sim.phase === 'spread' && sim.fill > 0.7 && sim.strike === 0) {
            sim.strike = 1
            sound.strike += close * 1.4
          }
          if (sim.phase === 'flash' && sim.fail === 0) {
            sim.fail = 1
            sound.fail += close
          }
          if (sim.phase !== 'spread' && sim.phase !== 'glow') sim.strike = 0
          if (sim.phase !== 'flash') sim.fail = 0
          if (lamp.age > 0.8 && sim.phase === 'run') sound.flicker += close * (lamp.age - 0.8) * 5
        }
        if (run.drive && speed > 0) {
          const hours = (dt * speed) / 3600,
            alive = lamp.age < 1
          // Every start costs emitter, but that is charged by LampSim itself, from the start method
          // and into the lamp's own start count. Charging it here too would bill a lamp twice for
          // one ignition, and make the difference between instant and programmed start vanish.
          lamp.age = Math.min(
            1,
            lamp.age + (hours * (ts.brand ? 1 / ts.brand.life : 1)) / (ts.phosphor === 'Triphosphor' ? 22000 : 10000),
          )
          if (run.gear) run.gear.age = Math.min(1, run.gear.age + hours / (35000 * specs[run.gear.sku].lamps!))
          if (run.starter) run.starter.age = Math.min(1, run.starter.age + hours / 16500)
          if (alive && (lamp.age >= 1 || run.gear?.age === 1 || run.starter?.age === 1)) game.changed()
        }
      }
      if (l.power > 0) l.color.multiplyScalar(1 / l.power)
      l.score = l.power / (2 + near)
      stamp += Math.round(l.power * 2) + ','
      lit += l.power > 0.02 ? '1' : '0'
    }
    if (prune) for (const id of this.sims.keys()) if (!this.live.has(id)) this.sims.delete(id)
    // The probe volume is the most expensive CPU work in the frame: every cell of the grid sums all
    // the lamps, and the whole thing is then uploaded as a 3D texture. Rebuilding it whenever a
    // lamp's wattage moved by half a watt meant ten rebuilds a second for the whole of a warm-up: a
    // steady tax that is felt as lag while you walk. Instead, the volume is rebuilt when the set of
    // lit lamps changes (a strike or a death repaints the room and must be immediate), and
    // otherwise at most about once a second, which is faster than the eye can see a lamp settle.
    this.lampStamp = lit
    const now2 = performance.now()
    if (stamp !== this.gridStamp) {
      this.gridStamp = stamp
      const immediate = first || this.lampStamp !== this.litStamp || now2 - this.gridAt > 900
      if (immediate) {
        this.litStamp = this.lampStamp
        this.gridAt = now2
        this.bounce()
      }
    }
    this.id = w.id

    // Eyes open up in a dark room and close down again when the lamps strike. Adaptation is not a
    // single exponential: the cones settle in a fraction of a second and the rods take many
    // seconds, so the curve is the sum of a fast and a slow term. Squinting against a lamp that
    // has just struck is the fast term; the room coming back after a blackout is the slow one.
    const level = this.ambientAt(camera.position) + (day ? (outdoors ? 1.6 : 0.22) : 0)
    const target = 1.75 - 0.75 * Math.min(1, level / 0.9)
    if (first) this.exposure = target
    else {
      // Adaptation runs faster toward darkness than toward light: the iris closes quickly but the
      // retina takes its time to bleach back.
      const fast = 1 - Math.exp(-dt * (target < this.exposure ? 9 : 3.4))
      const slow = 1 - Math.exp(-dt * (target < this.exposure ? 1.05 : 0.55))
      this.exposure += (target - this.exposure) * (0.62 * fast + 0.38 * slow)
    }
    this.busy = busy || Math.abs(target - this.exposure) > 0.02
    this.drift = drift

    /*
     * Chromatic adaptation, from the light the camera is standing in.
     *
     * `tint` is the illuminant's hue (unit luminance). The gain that cancels it is its reciprocal,
     * but only partially: the eye discounts an illuminant over a few seconds and never completely,
     * and a fully neutralised room looks grey and lifeless. `strength` is how much of the cast is
     * removed — enough that a 2700 K room reads as warm-white rather than amber, not so much that
     * the difference between a warm and a cool installation disappears.
     */
    const tint = this.ambientColorAt(camera.position, this.adaptTint)
    const strength = 0.45
    this.adaptGain.set(
      1 + (1 / Math.max(0.2, tint.x) - 1) * strength,
      1 + (1 / Math.max(0.2, tint.y) - 1) * strength,
      1 + (1 / Math.max(0.2, tint.z) - 1) * strength,
    )


    const closest = this.lamps.filter((l) => l.power > 0).sort((a, b) => b.score - a.score)
    const spot = this.keyLight,
      primary = closest[0]
    if (spot) {
      spot.castShadow = game.settings.shadows
      spot.intensity = 0
      if (primary && spot.castShadow) {
        /*
         * The key light's shadow map is the most expensive draw in the frame, so it is refreshed
         * only when the *fixture* moves — never because the lamp's brightness changed.
         *
         * It used to key on `this.sun.shadow.needsUpdate`, which is the sun's flag: leaving it set
         * made the spot re-render a 768² map on every frame for as long as anything was lit. On top
         * of that, `primary.pos` is rebuilt each frame and the primary lamp's power ripples at
         * 100 Hz on magnetic gear, so a moving fixture was not the only trigger either. The map is
         * a property of the geometry casting it; the arc's brightness belongs to the colour.
         */
        const moved =
          spot.position.distanceToSquared(primary.pos) > 1e-4 ||
          spot.target.position.distanceToSquared(primary.normal) > 1e-6
        spot.position.copy(primary.pos)
        spot.target.position.copy(primary.pos).add(primary.normal)
        spot.color.copy(primary.color)
        spot.intensity = 0.53 * primary.power
        if (moved) {
          spot.shadow.needsUpdate = true
          spot.target.updateMatrixWorld()
        }
      }
    }
    const v = this.v
    for (const [i, light] of this.lights.entries()) {
      const lamp = closest[i]
      if (!lamp) {
        light.intensity = 0
        continue
      }
      const s = specs[lamp.o.sku],
        len = length(s)
      light.position.copy(lamp.pos)
      light.color.copy(lamp.color)
      light.intensity = lamp.power * (i === 0 && spot?.castShadow ? 0.58 : 1)
      /*
       * `distance` is a *cutoff*, not a falloff: past it the light contributes exactly nothing. That
       * is not a thing lamps do, and it was visible — walk away from a lit batten and the wall went
       * black in a ring rather than fading. The cutoff has to exist for the shader's windowing, but
       * it is pushed well past where the inverse-square term has already died (about 2% at this
       * radius), so what a player sees is the physical falloff and not the window.
       */
      light.distance = Math.min(28, 12 + len * 2.6)
      tubeAxes[i]
        .copy(lamp.axis)
        .transformDirection(camera.matrixWorldInverse)
        .multiplyScalar(len * 0.43)
      v.copy(lamp.normal).transformDirection(camera.matrixWorldInverse)
      directions[i].set(v.x, v.y, v.z, beam(s))
    }
  }
}
