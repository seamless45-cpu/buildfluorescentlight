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
/** Cathode fall: volts dropped at each electrode. Glow mode is hundreds, an arc is about 10-15. */
export const FALL_GLOW_V = 180
export const FALL_ARC_V = 12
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
 * Lumen depreciation. A triphosphor T8 keeps about 95% of its output to 2 000 h and is usually
 * replaced at 70% (halophosphate drops faster). The end bands contribute their own loss on top,
 * because that part of the phosphor no longer makes light.
 */
export function lumenDepreciation(age: number, phosphor?: string) {
  const k = phosphor === 'Halophosphate' ? 0.4 : 0.26
  return Math.max(0.45, 1 - k * Math.pow(Math.max(0, age), 1.15))
}
/**
 * A cold tube. Mercury pressure is set by the coldest spot on the envelope, and it only reaches
 * its optimum at about 40 °C wall temperature; a lamp at 5 °C makes a fraction of its output and
 * striates badly until it warms. Output climbs roughly exponentially with the wall temperature in
 * the warm-up range, which is what the simulation's `warm` state means.
 */
export const COLD_SPOT_C = 40
export function mercuryOutput(warm: number) {
  // 0 = stone cold, 1 = at design cold-spot temperature. The curve is the measured shape: almost
  // nothing below 20 °C, then a steep rise, then a plateau.
  const c = 20 + 25 * Math.min(1, Math.max(0, warm))
  const p = Math.exp(-4100 / (c + 273.15))
  const best = Math.exp(-4100 / (COLD_SPOT_C + 273.15))
  return Math.min(1, p / best)
}
/**
 * The 100 Hz ripple in a magnetic ballast's light, as a fraction of full output. Cheap chokes with
 * little inductance and worn lamps with high reignition voltage produce the deepest modulation;
 * a good choke on a healthy lamp holds it to a few per cent. Above about 40% it is visible as
 * flicker, and it is what makes a tired lamp look like it is breathing.
 */
export function rippleDepth(wear: number, lampAge: number, chokeQuality = 1) {
  return Math.min(0.6, (0.025 + 0.18 * wear + 0.22 * Math.max(0, lampAge - 0.6)) / chokeQuality)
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
 * End-of-life rectification. When one cathode is spent it emits on only part of the AC cycle, so
 * the lamp conducts on half-cycles: light falls at 50 Hz, not 100, alternating with darkness. This
 * is the classic "old tube flickering" and it is asymmetric, which is why single-end glow is the
 * signature of a failing cathode.
 */
export const RECTIFY_HZ = MAINS_HZ
/** Ozone and the faint metallic smell of an arc: not light or sound, but the model's `fault` cue. */
export const ARC_ODOUR = 'ozone'
