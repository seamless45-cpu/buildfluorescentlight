// Builds the sound set in public/sounds/ from physical models of the real thing.
//
// The clips are short sampled waveforms of struck metal, contactor clacks, a ballast hum, a glow
// starter's discharge, sputtering electrodes and room tone, all synthesised with noise, resonant
// modes and envelopes, then written as WAV. At run time they are decoded once and played from
// buffers through a Web Audio graph (src/game/audio.ts), which adds the room and the panners.
//
// Three things matter more than any individual sound:
//
//  1. Bandwidth. These are 48 kHz, so there is real air above 5 kHz. The old set was 11 kHz, which
//     is why everything sounded like a walkie-talkie no matter what shape the model had.
//  2. Loudness. Each clip is normalised to a target *RMS*, not peak, so a starter tick stays a
//     tick and a struck arc stays a hit. Peak normalisation is what made the set annoying: quiet
//     detail cues were being lifted to full scale. A peak ceiling still guards the transients.
//  3. Weight. Fast, bright partials alone read as a click. Every mechanical cue gets a low body
//     mode, and every noise cue gets a low-mid band, because that is what makes a sound feel like
//     an object rather than a mouse click.
//
// Run with: node scripts/sounds.mjs
import { mkdir, writeFile } from 'node:fs/promises'

const rate = 48000

// ---------------------------------------------------------------------------------------------
// Deterministic noise. One stream per channel, seeded from the clip name, so a rebuild is bit for
// bit identical but the two channels are decorrelated: that is what gives the set its width.
function hash(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}
class Chan {
  constructor(seed) {
    this.seed = seed >>> 0
    this.pink = 0
    this.brown = 0
    this.filters = new Map()
  }
  rnd() {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0
    let t = this.seed
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
  n() {
    return this.rnd()
  }
  /** Pink-ish: equal energy per octave, which is what room air and arc noise actually sounds like. */
  p() {
    this.pink = this.pink * 0.985 + this.rnd() * 0.12
    return this.pink
  }
  /** Brown: integrated noise, the rumble under everything. */
  b() {
    this.brown = (this.brown + this.rnd() * 0.02) * 0.9995
    return this.brown
  }
  f(kind, cut, q = 0.707) {
    const key = `${kind}:${cut.toFixed(1)}:${q}`
    let filter = this.filters.get(key)
    if (!filter) {
      filter = biquad(kind, cut, q)
      this.filters.set(key, filter)
    }
    return filter
  }
  lp(cut) {
    return this.f('lp', cut)
  }
  hp(cut) {
    return this.f('hp', cut)
  }
  bp(cut, q = 1) {
    return this.f('bp', cut, q)
  }
}
/** RBJ biquad, normalised so a 0 dB gain at the centre. */
function biquad(kind, cut, q) {
  const w = (2 * Math.PI * Math.min(cut, rate * 0.45)) / rate
  const cos = Math.cos(w),
    sin = Math.sin(w),
    alpha = sin / (2 * q)
  let b0, b1, b2
  if (kind === 'lp') {
    b0 = (1 - cos) / 2
    b1 = 1 - cos
    b2 = (1 - cos) / 2
  } else if (kind === 'hp') {
    b0 = (1 + cos) / 2
    b1 = -(1 + cos)
    b2 = (1 + cos) / 2
  } else {
    b0 = alpha
    b1 = 0
    b2 = -alpha
  }
  const a0 = 1 + alpha,
    a1 = -2 * cos,
    a2 = 1 - alpha
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}
const clamp = (v, a = -1, b = 1) => Math.min(b, Math.max(a, v))
/** A sum of damped modes. `t60` is seconds to -60 dB, which is how a real object rings. */
function modes(t, partials, level = 1) {
  let v = 0
  for (const [f, a, t60] of partials) v += Math.sin(2 * Math.PI * f * t) * a * Math.exp((-6.9078 * t) / t60)
  return v * level
}
const env = (t, attack, decay) => Math.min(1, t / attack) * Math.exp(-t / decay)
/** Closing window over the last `tail` seconds, so a clip ends in silence instead of a click. */
const tail = (t, duration, tailLength = 0.02) => Math.min(1, Math.max(0, (duration - t) / tailLength))

// ---------------------------------------------------------------------------------------------
// Clips.
//
// `rms` is the target level of the whole clip. Loudness differences between clips are deliberate:
// the switch is a foreground cue, the room is a bed, and the arc's own sputter sits between them.
const clips = []

/**
 * Render one clip. Each channel is synthesised independently (same model, different noise), and a
 * looping clip is rendered with extra tail that is folded back into the head, so it repeats with no
 * seam at all: no crossfade, no click, no audible "start of loop" pulse.
 */
function write(name, seconds, model, { channels = 2, loop = false, rms = 0.1, peakLimit = 0.92 } = {}) {
  const fold = loop ? Math.round(rate * 0.35) : 0
  const n = Math.round(rate * seconds)
  const total = n + fold
  const buffers = []
  // Every source is mono. A stereo clip cannot be panned by the graph, and the room convolution
  // already produces a wide image from a point source; baking width into the file throws that away.
  channels = 1
  for (let ch = 0; ch < channels; ch++) {
    const chan = new Chan(hash(`${name}:${ch}`))
    const data = new Float32Array(total)
    for (let i = 0; i < total; i++) {
      const t = i / rate
      data[i] = clamp(model(t, chan), -4, 4)
    }
    if (loop) {
      for (let i = 0; i < fold; i++) {
        const k = i / fold
        data[i] = data[i] * k + data[n + i] * (1 - k)
      }
    }
    buffers.push(data.subarray(0, n))
  }
  // Loudness: match RMS, then pull down if that would clip the peaks.
  let sum = 0
  for (const b of buffers) for (let i = 0; i < n; i++) sum += b[i] * b[i]
  const measured = Math.sqrt(sum / (n * channels))
  let gain = measured > 0 ? rms / measured : 1
  let peak = 0
  for (const b of buffers) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(b[i] * gain))
  if (peak > peakLimit) gain *= peakLimit / peak
  clips.push({ name, buffers, n, channels, gain, seconds, loop })
}

// A rocker switch being thrown. Real ones have three events in quick succession: the spring's
// snap, the contacts meeting, then the plastic body settling. That sequence is the difference
// between a switch and a click.
write('switch-on', 0.3, (t, c) => {
  const snap = t >= 0.003 ? modes(t - 0.003, [[1180, 0.34, 0.014], [2480, 0.22, 0.02], [4200, 0.12, 0.03]], env(t - 0.003, 0.0004, 0.02)) : 0
  const body = t >= 0.003 ? modes(t - 0.003, [[196, 0.30, 0.09], [402, 0.18, 0.06]], env(t - 0.003, 0.001, 0.05)) : 0
  const contact = t >= 0.011 ? modes(t - 0.011, [[760, 0.26, 0.03], [1620, 0.18, 0.04], [3050, 0.10, 0.05]], env(t - 0.011, 0.0006, 0.03)) : 0
  const grit = c.bp(3400, 0.9)(c.n()) * (t > 0.003 && t < 0.02 ? 0.5 : 0) * Math.exp(-160 * Math.max(0, t - 0.003))
  const settle = t >= 0.055 ? modes(t - 0.055, [[620, 0.08, 0.05], [1500, 0.05, 0.06]], env(t - 0.055, 0.001, 0.04)) : 0
  return (snap + body + contact + grit + settle) * tail(t, 0.3, 0.05)
}, { rms: 0.115 })

write('switch-off', 0.26, (t, c) => {
  const snap = t >= 0.002 ? modes(t - 0.002, [[900, 0.3, 0.016], [1980, 0.2, 0.022], [3600, 0.1, 0.03]], env(t - 0.002, 0.0004, 0.018)) : 0
  const body = t >= 0.002 ? modes(t - 0.002, [[172, 0.32, 0.1], [350, 0.16, 0.07]], env(t - 0.002, 0.0012, 0.055)) : 0
  const grit = c.bp(2600, 0.8)(c.n()) * Math.exp(-150 * Math.max(0, t - 0.002)) * 0.45
  return (snap + body + grit) * tail(t, 0.26, 0.05)
}, { rms: 0.105 })

// Dimmer detents. Three notches, each with its own pitch, because a real detent wheel is not
// identical tooth to tooth and perfect repetition is what makes a synthesised click sound fake.
write('knob', 0.2, (t, c) => {
  let v = 0
  for (const [at, f, a] of [[0.002, 1750, 1], [0.062, 1620, 0.85], [0.122, 1860, 0.7]]) {
    if (t < at) continue
    const d = t - at
    v += modes(d, [[f, 0.3, 0.012], [f * 2.03, 0.14, 0.016], [620, 0.14, 0.02]], env(d, 0.0004, 0.014)) * a
    v += c.bp(2900, 1.2)(c.n()) * Math.exp(-260 * d) * 0.4 * a
  }
  return v * tail(t, 0.2, 0.03)
}, { rms: 0.1 })

// A glow starter's contact opening. The relay tick is the small part; the choke's inductive kick
// is the body of the sound, a short buzz that sweeps down as the current collapses.
write('starter-click', 0.34, (t, c) => {
  const tick = t >= 0.002 ? modes(t - 0.002, [[1450, 0.3, 0.01], [3100, 0.2, 0.014], [5400, 0.1, 0.02]], env(t - 0.002, 0.0003, 0.008)) : 0
  const d = Math.max(0, t - 0.002)
  const kick = d < 0.12 ? modes(d, [[128, 0.34, 0.05], [256, 0.18, 0.035], [384, 0.1, 0.03]], Math.exp(-14 * d)) : 0
  const sizzle = c.bp(4200, 0.7)(c.n()) * Math.exp(-70 * d) * 0.3
  const body = c.lp(300)(c.n()) * Math.exp(-40 * d) * 0.3
  return (tick + kick + sizzle + body) * tail(t, 0.34, 0.04)
}, { rms: 0.105 })

// The glow bottle: a cold-cathode glow discharge in argon, which is a hiss rather than a tone,
// modulated at twice mains by the ballast current passing through it.
write('starter-glow', 0.9, (t, c) => {
  const hiss = c.bp(3200, 0.55)(c.n()) * 0.5 + c.hp(5200)(c.n()) * 0.16
  const flutter = 0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 100 * t))
  const wander = 0.8 + 0.2 * Math.sin(2 * Math.PI * 1.4 * t)
  const glassy = modes(t, [[2650, 0.035, 0.5], [3970, 0.02, 0.4]], 1)
  const body = c.lp(420)(c.n()) * 0.22
  return (hiss * flutter * wander + glassy + body) * Math.min(1, t / 0.06) * tail(t, 0.9, 0.08)
}, { loop: true, rms: 0.055 })

// The ballast's steady hum: twice mains plus the harmonic series of a distorted lamp current.
// Exactly periodic over the loop, so it can repeat for ever without a seam.
write('hum-loop', 1, (t, c) => {
  const harmonics = [[1, 0.5], [2, 0.26], [3, 0.15], [4, 0.08], [5, 0.05], [6, 0.028], [8, 0.014]]
  let v = 0
  for (const [m, a] of harmonics) v += Math.sin(2 * Math.PI * 100 * m * t + m * 0.7) * a * Math.exp(-m * 0.02)
  // A slow beat between two halves of a twin ballast, one integer cycle over the loop.
  v *= 0.82 + 0.18 * Math.sin(2 * Math.PI * 1 * t)
  const core = c.lp(240)(c.n()) * 0.13
  return (v * 0.6 + core) * tail(t, 1, 0.002)
}, { loop: true, rms: 0.07 })

// The same hum through a choke that has started to delaminate: more upper harmonics (the core is
// saturating earlier), a rougher rattle, and an audible beat from loose laminations.
write('choke-loop', 1, (t, c) => {
  const harmonics = [[1, 0.38], [2, 0.3], [3, 0.24], [4, 0.16], [5, 0.13], [6, 0.09], [7, 0.07], [9, 0.04]]
  let v = 0
  for (const [m, a] of harmonics) v += Math.sin(2 * Math.PI * 100 * m * t + m * 1.3) * a * Math.exp(-m * 0.015)
  v *= 0.75 + 0.25 * Math.sin(2 * Math.PI * 2 * t)
  const rattle = c.bp(1150, 2.2)(c.n()) * (0.25 + 0.25 * Math.sin(2 * Math.PI * 100 * t)) * 0.5
  const core = c.lp(200)(c.n()) * 0.16
  return (v * 0.55 + rattle + core) * tail(t, 1, 0.002)
}, { loop: true, rms: 0.075 })

// Electrodes boiling emitter off the coil while an arc forms or fails to form. Crackles with real
// dynamics: a few big pops, many small ones, and a low bed of ionised gas under it.
write('sputter', 1.4, (t, c) => {
  const bed = c.bp(900, 0.6)(c.n()) * 0.35 + c.lp(260)(c.n()) * 0.3
  let v = bed * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t))
  const density = 0.0025 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.1 * t))
  if (c.rnd() < density) {
    const big = c.rnd() < 0.12
    v += c.hp(big ? 700 : 2400)(c.n()) * (big ? 0.9 : 0.3)
  }
  const arc = modes(t, [[100, 0.05, 0.6], [200, 0.03, 0.5], [300, 0.02, 0.4]], 1)
  return (v + arc) * Math.min(1, t / 0.08) * tail(t, 1.4, 0.12)
}, { rms: 0.062 })

// An arc catches. Three things at once: the gas breaking down (a soft snap, not a click), the
// choke's current settling into a 100 Hz buzz, and the tube's glass ringing at its own pitch.
write('strike', 0.8, (t, c) => {
  const breakdown = c.bp(2600, 0.55)(c.n()) * Math.exp(-70 * t) * 0.55 + c.lp(700)(c.n()) * Math.exp(-24 * t) * 0.5
  const buzz = t < 0.3 ? modes(t, [[100, 0.2, 0.18], [200, 0.12, 0.14], [300, 0.07, 0.1]], env(t, 0.004, 0.12)) : 0
  const ring = modes(t, [[1580, 0.07, 0.4], [3120, 0.04, 0.3], [4850, 0.02, 0.2]], env(t, 0.002, 0.2))
  const thump = modes(t, [[68, 0.3, 0.16], [118, 0.18, 0.1]], env(t, 0.002, 0.09))
  return (breakdown + buzz + ring + thump) * tail(t, 0.8, 0.1)
}, { rms: 0.115 })

// A strike that fails: the gas lights briefly, chatters at the starter's repetition rate, and
// drops out. Softer than a strike, and it ends open rather than resolved.
write('flash', 0.7, (t, c) => {
  const chatter = Math.max(0, Math.sin(2 * Math.PI * 23 * t)) ** 2 * modes(t, [[100, 0.1, 0.3], [200, 0.06, 0.25]], 1)
  const gas = c.bp(1800, 0.7)(c.n()) * Math.exp(-9 * t) * 0.55
  const body = c.lp(400)(c.n()) * Math.exp(-18 * t) * 0.4
  return (chatter * 0.5 + gas + body) * Math.min(1, t / 0.01) * tail(t, 0.7, 0.15)
}, { rms: 0.085 })

// A worn lamp running: 100 Hz ripple it cannot smooth, gated on and off as the arc gains and
// loses the electrode.
write('flicker', 1, (t, c) => {
  const gate = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * t + Math.sin(2 * Math.PI * 1 * t))
  const ripple = Math.abs(Math.sin(Math.PI * 100 * t)) * 0.45 + Math.abs(Math.sin(Math.PI * 50 * t)) * 0.2
  const hiss = c.hp(3000)(c.n()) * 0.18
  return (ripple * gate + hiss * (0.3 + 0.7 * gate)) * Math.min(1, t / 0.05) * tail(t, 1, 0.002)
}, { loop: true, rms: 0.05 })

// Picking up a metal fitting: the sheet steel rings, the fixings rattle, and the hand's friction
// against the paint is a broad band of noise, not a hiss.
write('pickup', 0.42, (t, c) => {
  let v = 0
  for (const [at, f, a] of [[0.008, 1180, 1], [0.052, 1760, 0.7], [0.096, 1420, 0.5]]) {
    if (t < at) continue
    const d = t - at
    v += modes(d, [[f, 0.26, 0.09], [f * 2.4, 0.14, 0.06], [f * 4.1, 0.06, 0.04]], env(d, 0.0008, 0.05)) * a
  }
  const scrape = c.bp(1400, 0.7)(c.n()) * Math.min(1, Math.max(0, (t - 0.12) / 0.02)) * tail(t - 0.12, 0.2, 0.06) * 0.5
  const body = c.lp(300)(c.n()) * 0.25 * Math.exp(-8 * t)
  return (v + scrape + body) * tail(t, 0.42, 0.06)
}, { rms: 0.095 })

// A part seating in its holder: the contacts take up, then the housing stops it. Two events, the
// second lower, which is the sound of something arriving rather than being hit.
write('fit', 0.34, (t, c) => {
  const seat = t >= 0.004 ? modes(t - 0.004, [[840, 0.3, 0.035], [1650, 0.2, 0.045], [2980, 0.1, 0.05]], env(t - 0.004, 0.0005, 0.03)) : 0
  const stop = t >= 0.026 ? modes(t - 0.026, [[310, 0.22, 0.06], [620, 0.12, 0.05]], env(t - 0.026, 0.0008, 0.04)) : 0
  const grit = c.bp(3000, 1)(c.n()) * Math.exp(-120 * Math.max(0, t - 0.004)) * 0.4
  return (seat + stop + grit) * tail(t, 0.34, 0.05)
}, { rms: 0.1 })

// Dropping a fitting: a clatter that loses energy with each bounce, plus the floor's own thump.
write('drop', 0.8, (t, c) => {
  let v = 0
  const bounces = [[0.005, 1], [0.088, 0.55], [0.152, 0.34], [0.198, 0.2], [0.232, 0.12], [0.258, 0.07]]
  for (const [at, a] of bounces) {
    if (t < at) continue
    const d = t - at
    v += modes(d, [[680, 0.24, 0.08], [1420, 0.16, 0.06], [2760, 0.1, 0.05], [4200, 0.05, 0.04]], env(d, 0.0006, 0.04)) * a
  }
  const thump = modes(t, [[92, 0.24, 0.12], [160, 0.14, 0.09]], env(t, 0.001, 0.07))
  const skitter = c.bp(2600, 0.8)(c.n()) * Math.exp(-9 * t) * 0.25
  return (v + thump + skitter) * tail(t, 0.8, 0.1)
}, { rms: 0.105 })

// Cable pulled through a conduit: friction noise with a resonant peak moving as the hand moves, a
// scuff at the bend, then the strand seating.
write('wire', 0.6, (t, c) => {
  const slide = Math.min(1, t / 0.04) * Math.max(0, 1 - t / 0.42)
  const rub = c.bp(1100 + 900 * Math.sin(t * 9), 0.8)(c.n()) * slide * 0.55
  const scuff = c.lp(600)(c.n()) * slide * 0.18
  const d = Math.max(0, t - 0.42)
  const seat = d > 0 && d < 0.16 ? modes(d, [[720, 0.2, 0.05], [1840, 0.1, 0.04]], Math.exp(-40 * d)) : 0
  return (rub + scuff + seat) * tail(t, 0.6, 0.06)
}, { rms: 0.095 })

// Room tone: a workshop at night with no plant running. Air handling, the building's own
// resonance, and a very low bed. A bed that has a shape is a bed you stop hearing; flat noise is
// what makes an ambience sound like a hissing speaker.
write('room-loop', 3, (t, c) => {
  const air = c.lp(420)(c.p()) * 0.5
  const rumble = c.lp(90)(c.n()) * 0.5
  const resonance = c.bp(185, 3)(c.n()) * 0.18
  const far = c.bp(2400, 1.4)(c.n()) * 0.035
  // Slow swells, periodic over the loop so there is no audible cycle.
  const swell = 0.85 + 0.15 * Math.sin(2 * Math.PI * (1 / 3) * t) * Math.sin(2 * Math.PI * (2 / 3) * t)
  return (air + rumble + resonance + far) * swell
}, { loop: true, rms: 0.05 })

// ---------------------------------------------------------------------------------------------
await mkdir(new URL('../public/sounds/', import.meta.url), { recursive: true })
const results = []
for (const clip of clips) {
  const pcm = Buffer.alloc(clip.n * clip.channels * 2)
  for (let i = 0; i < clip.n; i++)
    for (let ch = 0; ch < clip.channels; ch++) {
      const v = clamp(clip.buffers[ch][i] * clip.gain, -1, 1)
      pcm.writeInt16LE(Math.round(v * 32767), (i * clip.channels + ch) * 2)
    }
  const file = wavpcm(clip.name, pcm, rate, clip.channels)
  await writeFile(new URL('../public/sounds/' + clip.name + '.wav', import.meta.url), file)
  results.push([clip.name, file.length, clip.channels, clip.seconds])
}
for (const [n, s, ch, sec] of results)
  console.log(`${n.padEnd(15)} ${(s / 1024).toFixed(1).padStart(7)} kB  ${ch === 2 ? 'stereo' : 'mono  '}  ${sec.toFixed(2)} s`)
console.log('total', (results.reduce((a, b) => a + b[1], 0) / 1024).toFixed(1), 'kB')

/** A WAV of signed 16-bit PCM. */
function wavpcm(name, pcm, sampleRate, channels) {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + pcm.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(channels, 22)
  head.writeUInt32LE(sampleRate, 24)
  head.writeUInt32LE(sampleRate * channels * 2, 28)
  head.writeUInt16LE(channels * 2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}
