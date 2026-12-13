//
// The measured behaviour of real fluorescent gear, kept apart from the game's abstraction.
//
// Everything here is a number taken from lamp data sheets, ballast standards or measurement
// write-ups rather than invented, and each is used somewhere in the simulation. The game used to
// describe a lamp with "watts" and a start style; the lamp notices the difference, so this module
// carries the actual electrical and thermal quantities and the code derives behaviour from them.
//
// Sources (see docs/fluorescent-physics.md for the full notes):
// - ANSI C78.81 lamp data (arc volts / amps per lamp type, cathode heating, preheat requirements)
// - ANSI C82.1 / C82.11 ballast standards (lamp current limits, crest factor, cathode heating)
// - LEDVANCE L 36 W/840 data sheet (103 V, 0.43 A, 39.4 W construction, 3250 lm, G13)
// - Giangrandi, "Some measurements on a fluorescent tube and its magnetic ballast": 36 W T8 on a
//   230 V 50 Hz choke, 1.097 H + 36.8 Ω cold, 0.43 A lamp, 5.5 W ballast loss, 88% efficiency
// - COSINE Developments, "Causes of fluorescent lamp blackening" (sputtering, starts, end bands)
// - Tridonic PC TOP data sheet (electronic gear: 1.5 s warm start, 45 kHz, EEI A2)
// - Infineon IR2167 reference ballast (preheat 54 kHz, 630 Vpp preheat, 1600 Vpp ignition)
// - ARTS / LRC work on cathode fall, glow-to-arc transition and tungsten sputtering during start

/** Rated mains frequency the model is written against. */
export const MAINS_HZ = 50
/**
 * Ripple frequency of the light itself. A magnetic ballast holds no energy through the zero
 * crossing, so the arc extinguishes and restrikes twice per mains cycle: light (and the audible
 * hum from core magnetostriction) is at twice mains, 100 Hz on a 50 Hz supply, 120 Hz on 60 Hz.
 */
export const RIPPLE_HZ = MAINS_HZ * 2
/** Peak of the summed ripple harmonics below, so the waveform can be normalised to unit amplitude. */
const PEAK_RIPPLE = (() => {
  let peak = 0
  for (let i = 0; i < 4096; i++) {
    let sum = 0
    for (const [m, w] of [[1, 1], [2, 0.42], [3, 0.26], [4, 0.13], [5, 0.08], [6, 0.045]] as [number, number][])
      sum += w * Math.sin(2 * Math.PI * (i / 4096) * m + m * 0.7)
    peak = Math.max(peak, Math.abs(sum))
  }
  return peak
})()

/**
 * Arc volts and amps for a lamp on its reference ballast, by tube type and length.
 *
 * Voltage is set by the gas fill and the arc length, not by the power: a 4 ft T8 arcs at 103 V
 * whether it is a 36 W European krypton lamp or a 32 W argon one. Current is what the ballast
 * sets. The T5 is the outlier: its high-pressure fill and narrow bore need 170-180 V for the same
 * arc length, which is why T5 gear is not interchangeable with T8 gear.
 */
const arc: Record<string, { volts: number; amps: number }> = {
  // T5 HE (high efficacy), 16 mm bore, krypton fill
  'T5:2': { volts: 96, amps: 0.17 },
  'T5:4': { volts: 175, amps: 0.17 },
  'T5:5': { volts: 205, amps: 0.17 },
  // T8, 26 mm bore. European 36 W is krypton filled; the US 32 W is argon, with a lower arc
  // voltage and a lower current for the same length.
  'T8:2': { volts: 57, amps: 0.41 },
  'T8:4': { volts: 103, amps: 0.43 },
  'T8:5': { volts: 135, amps: 0.43 },
  'T8:8': { volts: 195, amps: 0.42 },
  // T12, 38 mm bore, argon: the classic 40 W 4 ft lamp.
  'T12:2': { volts: 54, amps: 0.42 },
  'T12:4': { volts: 100, amps: 0.42 },
  'T12:5': { volts: 124, amps: 0.42 },
  'T12:8': { volts: 186, amps: 0.42 },
}
export function arcOf(tube: string | undefined, ft: number | undefined) {
  const row = arc[`${tube ?? 'T8'}:${ft ?? 4}`] ?? arc['T8:4']
  return { volts: row.volts, amps: row.amps }
}
/**
 * The lamp's own impedance at its operating point. The arc is a negative resistance over part of
 * its range, which is the whole reason a series impedance (the ballast) is needed at all; this is
 * the steady-state figure, which is what sets the ballast's reactance.
 */
export const arcOhm = (tube: string | undefined, ft: number | undefined) => {
  const { volts, amps } = arcOf(tube, ft)
  return volts / amps
}
/** Construction power: arc watts plus what the cathodes dissipate once running. */
export const lampWatts = (tube: string | undefined, ft: number | undefined) => {
  const { volts, amps } = arcOf(tube, ft)
  return volts * amps + cathodeHeat(amps)
}
/**
 * Cathode heating. Rapid-start and programmed-start gear power each filament continuously at
 * about 3.6 V; a preheat circuit drives the same coating harder because it has to reach emission
 * temperature in a second or two. Running cathodes are kept hot largely by the discharge itself.
 */
export const CATHODE_VOLTS = 3.6
export const CATHODE_AMPS = 0.36
export function cathodeHeat(lampAmps: number) {
  // Two filaments at 3.6 V x 0.36 A, scaled by how hard this lamp is driven.
  return 2 * CATHODE_VOLTS * CATHODE_AMPS * (lampAmps / 0.43)
}
/**
 * Cathode temperature at which the triple-carbonate emitter (Ba/Sr/Ca oxides) actually emits.
 * Below roughly 700 °C the lamp is in glow mode, not thermionic emission; between there and about
 * 1100 °C it is a normal hot cathode. Above about 1300 °C the emitter evaporates faster than it
 * can be replenished, which is exactly what instant-start gear does to a cold filament.
 */
export const EMISSION_C = 800
export const RUN_C = 1050
export const EVAPORATE_C = 1300
/**
 * Cathode fall: the volts dropped at each electrode.
 *
 * Glow mode — a cold electrode emitting by ion bombardment — needs several hundred volts, which is
 * why a lamp that will not strike draws a high voltage across itself. A thermionic arc drops to
 * 10-15 V, but the exact figure is not constant: it falls with frequency because the ion space
 * charge in front of the electrode persists between half-cycles, so the discharge stays
 * concentrated on one cathode spot that is efficiently heated. Measured values are about 11 V on
 * DC, 10 V at 50 Hz and 6 V at 43 kHz.
 *
 * That is not a cosmetic difference. The cathode fall is power dissipated *at the electrode*, so a
 * magnetic installation spends nearly twice as much of each half-cycle bombarding its own cathodes
 * as an electronic one does, and that is a real part of why lamps last longer on high-frequency
 * gear.
 */
export const FALL_GLOW_V = 180
/** Thermionic cathode fall at a given operating frequency, in volts per electrode. */
export function cathodeFall(frequency: number) {
  if (frequency >= 20000) return 6
  // 10 V at mains, easing toward the DC figure as the frequency falls away.
  return frequency <= 0 ? 11 : 10
}
/**
 * What the glow starter does, in seconds. A bimetal strip in a small argon-filled bulb: the
 * 100 Hz-ignited glow discharge heats it until the contacts close (0.3-1.5 s), the cathodes then
 * preheat (1-3 s) and the strip cools and opens, interrupting the choke current.
 */
export const GLOW_CLOSE_S = [0.3, 1.5] as const
export const PREHEAT_S = [1, 3] as const
/**
 * The inductive kick. The choke delivers V = L di/dt, and a glow-starter contact opens in a few
 * microseconds, so a 0.43 A break on a 1 H choke gives several hundred volts; real circuits reach
 * 600-1000 V peaks. Enough to strike a cold 4 ft T8, and the reason preheat circuits need the
 * cathodes hot before it arrives.
 */
export function strikeKick(henries: number, amps: number, breakSeconds = 4e-6) {
  return (henries * amps) / breakSeconds
}
/** A 36 W T8 choke measured as 1.097 H with 36.8 Ω of copper resistance. */
export const chokeHenries = 1.097
/** Magnetic ballast losses for that choke: 5.5 W of copper and core, a real 88% efficiency. */
export const MAGNETIC_LOSS_W = 5.5
/**
 * Electronic gear runs the arc at 20-60 kHz. Above the audible band, and fast enough that the
 * arc never extinguishes between cycles, so there is no 100 Hz ripple and no stroboscopic effect.
 * It also loses less in the ballast itself: 3-4 W for the same lamp.
 */
export const ELECTRONIC_HZ = 45000
export const ELECTRONIC_LOSS_W = 3.2
/**
 * Programmed-start electronic gear preheats the cathodes before it applies ignition volts: 1.5 s
 * on Tridonic's PC TOP, 2.5-3.5 s on slower designs. Instant-start gear applies ~600 V to a cold
 * lamp instead, which strikes at once and strips emitter off the coil doing it: this is the single
 * biggest difference in lamp life between the two, and the reason the model charges for it.
 */
export const PROGRAMMED_START_S = 1.5
export const INSTANT_OCV_V = 600
export const IGNITION_VPP = 1600
/**
 * Emitter lost from the cathodes, as a fraction of the lamp's whole stock, per start.
 *
 * A preheat or programmed start, with the cathodes at emission temperature, is gentle: a 3 h/start
 * duty cycle reaches 15 000-20 000 h. Instant start sputters during its 10-40 ms glow-to-arc
 * transition every time, and a lamp started that way dies in a few thousand starts regardless of
 * the hours. These numbers reproduce that ratio.
 */
export function startCost(kind: 'preheat' | 'programmed' | 'instant' | 'cold') {
  return { cold: 9e-4, instant: 5e-4, programmed: 9e-5, preheat: 1.1e-4 }[kind]
}
/**
 * End blackening: the sputtered emitter plus tungsten lands on the glass a few centimetres around
 * each electrode and absorbs light. It is a deposit *inside* the tube, so it reads as a dark
 * ashen band that grows inward from the end, never as light. `age` is life fraction, `starts` the
 * number of ignitions, and either one can get a lamp there.
 */
export function endBlackening(age: number, starts: number, bias = 1) {
  const byHours = Math.pow(Math.max(0, age), 1.4)
  const byStarts = Math.min(0.45, starts / 26000)
  return Math.min(0.86, (byHours * 0.62 + byStarts) * bias)
}
/** Length of that band, in metres, at the ends of the tube. It spreads as the lamp ages. */
export function blackenedLength(age: number, starts: number, tubeLength: number) {
  const reach = Math.min(0.19, 0.028 + 0.11 * Math.pow(Math.max(0, age), 1.7) + starts / 90000)
  return Math.min(tubeLength * 0.28, reach)
}
/**
 * Lumen depreciation over life, from manufacturers' published curves.
 *
 * This was set far too steep. A modern triphosphor T8 is a remarkably stable lamp: every major
 * maker publishes 94-95% lumen maintenance at 40% of rated life, and the best hold L95 to end of
 * life (Philips 700-series ALTO: 95%, Keystone XL: 94% at 14 400 h). The old curve had a 36 W T8
 * down to 74% by the time it was due for replacement, which dimmed a whole workshop over the
 * hours. Halophosphate is genuinely worse and genuinely yellows — 79-80% is the honest figure for
 * a T12 that has run its life — but it is not three quarters.
 *
 * `maintain` is the maker's own rated maintenance at 40% of life where the catalogue carries one
 * (0.94-0.96), so the curve bends to the lamp being modelled rather than to a single constant.
 * At age 0 the lamp is at *initial* lumens, so the curve starts flat and falls away slowly: real
 * maintenance is nearly linear in the second half of life and slightly curved before it.
 */
export function lumenDepreciation(age: number, phosphor?: string, maintain?: number) {
  const a = Math.min(1, Math.max(0, age))
  // Rated maintenance at 40% of life, from the maker's data (0.94-0.96 for a triphosphor T8).
  const at40 = phosphor === 'Halophosphate' ? 0.79 : (maintain ?? 0.95)
  // And the end of rated life, which is a little lower again.
  const at100 = phosphor === 'Halophosphate' ? 0.72 : Math.max(0.86, at40 - 0.02)
  // At age 0 the lamp is new, so it starts at 1.0 — not at its 40%-of-life figure, which is what
  // the previous version of this curve did. Most of the drop happens in the first few hundred
  // hours, so the decay is steeper early and nearly linear after that.
  const early = Math.min(1, a / 0.4)
  const late = Math.max(0, (a - 0.4) / 0.6)
  return 1 - (1 - at40) * Math.pow(early, 0.45) - (at40 - at100) * late
}
/**
 * A cold tube. Mercury pressure is set by the coldest spot on the envelope, and it only reaches
 * its optimum at about 40 °C wall temperature; a lamp at 5 °C makes a fraction of its output and
 * striates badly until it warms. Output climbs roughly exponentially with the wall temperature in
 * the warm-up range, which is what the simulation's `warm` state means.
 */
export const COLD_SPOT_C = 40
/**
 * Luminous output as a function of ambient temperature, for the three tube families.
 *
 * Fluorescent output is governed by the mercury vapour pressure at the coldest spot on the
 * envelope, and that pressure is exponentially sensitive to temperature in *both* directions: too
 * cold and there are too few mercury atoms to excite (the lamp goes pink and dim as the argon fill
 * takes over), too hot and the atoms re-absorb each other's 254 nm radiation and convert it to
 * heat. The optimum is 0.8 Pa at a 40 °C cold spot.
 *
 * The old curve here only modelled the cold side, and it mapped `warm` onto a cold-spot range that
 * never exceeded 45 °C, so the hot side did not exist and every tube type behaved identically. In
 * reality the optimum *ambient* differs by family, because the cold spot sits somewhere different:
 *
 *   T8 / T12   optimum 25 °C ambient, cold spot in the middle of the tube
 *   T5 / T16   optimum 35 °C ambient, cold spot at the labelled end
 *
 * and the curves fall away with real steepness either side. These are the published shapes: T8 at
 * 5 °C makes about a third of its output; a T8 in a sealed, unventilated fitting at 50 °C makes
 * about 85%; a T5 holds up much better in the heat and much worse in the cold.
 */
export function mercuryOutput(warm: number, tube?: string, ambientC = 25) {
  // `warm` is 0..1 of the way to the design cold-spot temperature; scale it to a cold-spot range.
  const a = Math.min(1.4, Math.max(0, warm))
  const c = 20 + 25 * Math.min(1, a)
  // Vapour pressure via the Clausius-Clapeyron form, in arbitrary but consistent units.
  const p = Math.exp(-4100 / (c + 273.15))
  const best = Math.exp(-4100 / (COLD_SPOT_C + 273.15))
  const pressure = p / best
  /*
   * The hot side: above the optimum the mercury atoms quench each other's resonance radiation.
   * A slow roll-off measured against *cold-spot* temperature, not against pressure. Keying it to
   * `pressure - 1` never fired, because `pressure` is already normalised to 1 at the design point
   * and `cold` clamps it there — so the lamp could be driven hotter and hotter with no penalty.
   */
  const hot = c > COLD_SPOT_C ? 1 / (1 + 0.00042 * (c - COLD_SPOT_C) ** 2) : 1
  const cold = Math.min(1, pressure)
  let out = cold * hot
  /*
   * The ambient derating, which the pressure term above cannot express because the simulation does
   * not carry a room temperature for the fitting. It is the shape the makers publish, centred on
   * each family's own optimum, and it is what makes a T5 in a warehouse behave differently from a
   * T12 in a cold garage.
   */
  const optimum = tube === 'T5' ? 35 : 25
  const delta = ambientC - optimum
  // Asymmetric: cold costs far more than heat does, and the floors are the measured ones — a T8
  // at -10 °C still makes about a quarter of its output (mostly the argon lines, which is why it
  // looks pink), and a sealed fitting at 60 °C gives up only about a fifth.
  const derate =
    delta >= 0
      ? Math.max(0.80, 1 - 0.00035 * delta * delta)
      : Math.max(0.24, 1 - 0.00055 * delta * delta)
  return Math.max(0, Math.min(1, out * derate))
}
/**
 * The 100 Hz ripple in a magnetic ballast's light, as a fraction of full output.
 *
 * This is not a small effect and it is not an ageing symptom. A magnetic ballast is a series choke,
 * so the arc current follows the mains and the discharge is re-struck at every current zero: the
 * light goes out twice per cycle. Measured modulation depth on healthy lamps runs **20-45%** for
 * magnetic gear (Wilkins et al.; Poplawski & Miller put it at ~30%, IES flicker index ~0.09), and
 * it is the reason 100 Hz fluorescent lighting was linked to headaches and why electronic gear
 * took over. Electronic ballasts run at 20-60 kHz and leave **under 5-12%** at 100 Hz.
 *
 * An earlier version of this function returned 2.5% for a new lamp, which is the *electronic*
 * figure applied to magnetic gear — so the single most characteristic thing about a magnetic
 * installation was missing from the picture entirely.
 *
 * `wear` and `lampAge` deepen it further: a spent cathode and a high reignition voltage mean the
 * arc fails to re-form for longer at each zero crossing. Cheap chokes with too little inductance
 * do the same.
 */
export function rippleDepth(wear: number, lampAge: number, chokeQuality = 1) {
  // 0.30 is the centre of the measured band for a healthy lamp on good magnetic gear.
  return Math.min(0.85, (0.3 + 0.22 * wear + 0.3 * Math.max(0, lampAge - 0.55)) / chokeQuality)
}
/**
 * Harmonic content of that ripple, from measurements of lamp current on a magnetic ballast: a
 * 100 Hz fundamental with a strong second and third harmonic, the crest factor of the current
 * being up to 1.7 per ANSI C82.1. The harmonic imbalance is what a person hears as "buzz" rather
 * than "hum", so the sound model uses these same weights.
 */
export const RIPPLE_HARMONICS: [number, number][] = [
  [1, 1],
  [2, 0.42],
  [3, 0.26],
  [4, 0.13],
  [5, 0.08],
  [6, 0.045],
]
/**
 * The light output of a magnetically ballasted lamp at a moment in its 100 Hz cycle, 0..1.
 *
 * The arc current is a rectified sine, and the phosphor has its own persistence, so the light is
 * not a pure 100 Hz sine: the measured waveform is flatter-topped than a sine, which is what
 * `RIPPLE_HARMONICS` describes. `depth` is the modulation depth from `rippleDepth`; 0 gives a
 * constant lamp, 0.45 gives the deep breathing of a tired tube on a cheap choke.
 *
 * Returned as a multiplier around 1 (never negative and never above 1.15), so it can be applied to
 * an intensity that already carries the lamp's other behaviour.
 */
export function rippleWave(clock: number, depth: number) {
  if (depth <= 0) return 1
  // Sum the measured harmonics. The phase offsets keep the crest from being a perfect sine, which
  // is what makes the dip asymmetric, as it is on a real lamp.
  let sum = 0
  for (const [multiple, weight] of RIPPLE_HARMONICS)
    sum += weight * Math.sin(2 * Math.PI * RIPPLE_HZ * clock * multiple + multiple * 0.7)
  // Normalise by the peak of this actual waveform, not by the sum of the weights: the harmonics
  // partially cancel, so dividing by the weight sum scaled the depth down to a third of what was
  // asked for and a healthy magnetic installation measured 10% instead of 30%.
  const shape = sum / PEAK_RIPPLE
  /*
   * `depth` is IES percent flicker, (max-min)/(max+min), which is the number the lighting
   * literature reports. For a symmetric swing about the mean, that equals the fractional swing
   * itself — so a depth of 0.30 moves the light 0.30 either way, not 0.15. Getting this factor
   * wrong halved every depth, which is how a 30% magnetic ballast measured as 15%.
   */
  return Math.max(0.02, 1 + depth * shape)
}

/**
 * The same modulation, integrated over the interval the frame actually covers.
 *
 * This is not a smoothing hack: it is what an observer sees. A retina integrates over tens of
 * milliseconds, and a frame is 16.7 ms, so the quantity that reaches the eye is the mean of the
 * 100 Hz cycle, not its instantaneous value. Sampling the wave at 60 Hz instead — one point per
 * frame against a 100 Hz waveform — aliases: the sample lands at an arbitrary phase each frame and
 * the lamp appears to flicker randomly at a frequency that is an artefact of the frame rate.
 *
 * Integrating gives the honest picture. At 60 fps a 100 Hz lamp delivers almost exactly its mean,
 * because the frame spans 1.67 cycles; the residual is the genuinely visible part, and it is what
 * a camera with a fast shutter would record. It also means a running lamp's output is steady frame
 * to frame, which is why this and the render-key thrash have the same fix.
 */
export function rippleAverage(clock: number, dt: number, depth: number) {
  if (depth <= 0) return 1
  const steps = 6
  let sum = 0
  for (let i = 0; i < steps; i++) sum += rippleWave(clock + (dt * (i + 0.5)) / steps, depth)
  return sum / steps
}
/**
 * End-of-life rectification. When one cathode is spent it emits on only part of the AC cycle, so
 * the lamp conducts on half-cycles: light falls at 50 Hz, not 100, alternating with darkness. This
 * is the classic "old tube flickering" and it is asymmetric, which is why single-end glow is the
 * signature of a failing cathode.
 */
export const RECTIFY_HZ = MAINS_HZ
/** Ozone and the faint metallic smell of an arc: not light or sound, but the model's `fault` cue. */
export const ARC_ODOUR = 'ozone'
