// Builds the recorded sound set in public/sounds/ from physical models of the real thing.
//
// The page used to make its noises from bare oscillators, which sound like a test tone. These are
// synthesised as sampled waveforms (struck metal, contactor clack, mains hum, starter discharge,
// sputtering electrodes, room tone) with noise, resonances and envelopes, then encoded to Opus in
// WebM. They are real audio samples at run time: decode once, play from a buffer.
//
// Run with: node scripts/sounds.mjs
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { deflateRawSync, crc32 } from 'node:zlib'

const rate = 11025
const out = new URL('../public/sounds/', import.meta.url)

// Deterministic noise so rebuilds are reproducible.
let seed = 0x2f6e2b1
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
}
const noise = () => rnd()
// Pink-ish noise for room tone and airflow.
let pink = 0
const pinkNoise = () => {
  pink = pink * 0.985 + rnd() * 0.12
  return pink
}
const clamp = (v, a = -1, b = 1) => Math.min(b, Math.max(a, v))
// Simple one-pole low pass, used to shape metal and motor noise.
const lowpass = (cut) => {
  const a = Math.exp(-2 * Math.PI * (cut / rate))
  let y = 0
  return (x) => (y = x * (1 - a) + y * a)
}
const highpass = (cut) => {
  const a = Math.exp(-2 * Math.PI * (cut / rate))
  let y = 0,
    x1 = 0
  return (x) => {
    y = a * (y + x - x1)
    x1 = x
    return y
  }
}
const bandpass = (cut, q = 6) => {
  const w = (2 * Math.PI * cut) / rate,
    alpha = Math.sin(w) / (2 * q)
  let b0, b2, a0, a1, a2
  const norm = 1 + alpha
  b0 = alpha / norm
  b2 = -alpha / norm
  a0 = 1
  a1 = (-2 * Math.cos(w)) / norm
  a2 = (1 - alpha) / norm
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return (x) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x
    y2 = y1; y1 = y
    return y * a0
  }
}
// Struck metal: a handful of inharmonic partials with different decays.
function metal(hits, partials, dur, gain = 1) {
  return (t) => {
    let v = 0
    for (const h of hits) {
      const d = t - h.at
      if (d < 0 || d > dur) continue
      for (const [f, a, k] of partials) v += Math.sin(2 * Math.PI * f * d + h.phase) * a * Math.exp(-k * d)
      v += noise() * 0.35 * Math.exp(-260 * d) // contact transient
    }
    return v * gain * Math.min(1, t * 4000)
  }
}
const write = (name, seconds, fn) => {
  const n = Math.round(rate * seconds)
  const data = new Float32Array(n)
  // Two-pole low pass at 4.6 kHz keeps the clatter from aliasing at this sample rate.
  const a = Math.exp(-2 * Math.PI * (4600 / rate))
  let y1 = 0,
    y2 = 0
  for (let i = 0; i < n; i++) {
    const t = i / rate
    y1 = fn(t) * (1 - a) + y1 * a
    y2 = y1 * (1 - a) + y2 * a
    data[i] = y2
  }
  // Normalise to -1.5 dBFS and fade the tail so loops and one-shots never click.
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(data[i]))
  const g = peak > 0 ? Math.min(0.84 / peak, 24) : 1
  const fade = Math.min(n, Math.round(rate * 0.012))
  const pcm = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) {
    let v = clamp(data[i] * g)
    if (i > n - fade) v *= (n - i) / fade
    if (i < 24) v *= i / 24
    pcm.writeInt16LE(Math.round(v * 32767), i * 2)
  }
  return { name, pcm, n }
}

const clips = []
// A switch is thrown: sharp contactor clack plus the plastic body ringing.
clips.push(write('switch-on', 0.22, (t) => {
  const clack = metal([{ at: 0.004, phase: 0.3 }], [[820, 0.5, 34], [1460, 0.32, 44], [2600, 0.2, 60], [4100, 0.12, 90]], 0.08, 1)
  return clack(t) + (t > 0.055 ? metal([{ at: 0.055, phase: 1.1 }], [[640, 0.22, 60], [2400, 0.12, 95]], 0.05, 0.6)(t) : 0) + noise() * Math.exp(-90 * t) * 0.5
}))
clips.push(write('switch-off', 0.2, (t) => {
  const clack = metal([{ at: 0.003, phase: 2 }], [[560, 0.55, 30], [1180, 0.3, 46], [3100, 0.14, 80]], 0.09, 1)
  return clack(t) + noise() * Math.exp(-70 * t) * 0.35
}))
// Dimmer detents: a small ratchet, several clicks in a row.
clips.push(write('knob', 0.16, (t) => metal([{ at: 0.002, phase: 0 }, { at: 0.048, phase: 2.4 }, { at: 0.096, phase: 4.1 }], [[1800, 0.42, 130], [3600, 0.24, 190], [6200, 0.1, 260]], 0.02, 1)(t)))
// Starter contact opening: a relay tick with the choke's kick behind it.
clips.push(write('starter-click', 0.24, (t) => {
  const tick = metal([{ at: 0.002, phase: 0.7 }], [[1200, 0.4, 150], [2900, 0.28, 220], [5600, 0.14, 320]], 0.015, 1)
  const kick = t < 0.09 ? Math.sin(2 * Math.PI * (150 - 900 * t) * t) * Math.exp(-24 * t) * 0.5 : 0
  return tick(t) + kick + noise() * Math.exp(-180 * t) * 0.3
}))
// Gas discharge in a glow bottle: hiss, with the bimetal's faint buzz.
clips.push(write('starter-glow', 0.7, (t) => {
  const hiss = highpass(2400)(noise()) * 0.32 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 3.1 * t + 1))
  const buzz = Math.sin(2 * Math.PI * 100 * t) * 0.06 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 7 * t))
  return (hiss + buzz) * Math.min(1, t * 50) * Math.min(1, (0.7 - t) * 60)
}))
// Mains transformer hum: 100 Hz with its harmonics, slightly beating, plus winding buzz.
clips.push(write('hum-loop', 2, (t) => {
  const f = 100 + 0.4 * Math.sin(2 * Math.PI * 0.21 * t)
  let v = 0
  for (const [m, a] of [[1, 0.5], [2, 0.26], [3, 0.16], [4, 0.09], [5, 0.05], [6, 0.03]])
    v += Math.sin(2 * Math.PI * f * m * t + m * 0.7) * a
  v *= 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.13 * t)
  return v * 0.55 + lowpass(700)(noise()) * 0.12
}))
// Old magnetic choke: a heavier, irregular hum with an audible buzz on the peaks.
clips.push(write('choke-loop', 2, (t) => {
  const f = 100 + 1.4 * Math.sin(2 * Math.PI * 0.31 * t)
  let v = 0
  for (const [m, a] of [[1, 0.4], [2, 0.3], [3, 0.22], [5, 0.12], [7, 0.06]])
    v += Math.sin(2 * Math.PI * f * m * t + m * 1.3) * a
  const rattle = Math.abs(Math.sin(2 * Math.PI * f * 0.5 * t)) > 0.985 ? noise() * 0.35 : 0
  return v * 0.5 + rattle + highpass(1500)(noise()) * 0.05
}))
// Electrode sputtering: irregular crackles as the emitter boils off the cathode.
clips.push(write('sputter', 1.2, (t) => {
  let v = noise() * 0.1
  if (rnd() < 0.0035) v += noise() * 0.7
  const arc = Math.sin(2 * Math.PI * 100 * t) * 0.05 * (0.4 + 0.6 * Math.abs(Math.sin(2 * Math.PI * 0.7 * t)))
  return (v + arc) * Math.min(1, t * 30) * Math.min(1, (1.2 - t) * 12)
}))
// Lamp strike: the arc snaps on with a metallic ping from the tube and a thump in the choke.
clips.push(write('strike', 0.6, (t) => {
  const snap = t < 0.04 ? noise() * Math.exp(-160 * t) * 0.9 : 0
  const ping = metal([{ at: 0.004, phase: 0.2 }], [[1750, 0.22, 12], [3400, 0.12, 18], [5200, 0.07, 26]], 0.5, 0.5)(t)
  const thump = t < 0.3 ? Math.sin(2 * Math.PI * (70 - 90 * t) * t) * Math.exp(-11 * t) * 0.55 : 0
  return snap + ping + thump
}))
// A failed strike: the arc tries, chatters and drops out.
clips.push(write('flash', 0.5, (t) => {
  const chatter = (Math.sin(2 * Math.PI * 47 * t) > 0 ? 1 : 0) * Math.sin(2 * Math.PI * 100 * t) * 0.2 * Math.exp(-5 * t)
  return noise() * 0.25 * Math.exp(-16 * t) + chatter + (t < 0.02 ? noise() * 0.7 : 0)
}))
// A lamp reaching end of life: a 100 Hz flicker buzz that comes and goes.
clips.push(write('flicker', 1.5, (t) => {
  const gate = Math.sin(2 * Math.PI * 5.3 * t + Math.sin(2 * Math.PI * 1.1 * t)) > 0.2 ? 1 : 0.12
  return (Math.sin(2 * Math.PI * 100 * t) * 0.18 + noise() * 0.08) * gate * Math.min(1, t * 20)
}))
// Picking up a metal fitting: a light rattle and a short scrape.
clips.push(write('pickup', 0.34, (t) => {
  const rattle = metal(
    [{ at: 0.01, phase: 0.4 }, { at: 0.055, phase: 1.9 }, { at: 0.098, phase: 3.3 }],
    [[1400, 0.3, 70], [2350, 0.24, 95], [3900, 0.16, 140], [6100, 0.08, 200]],
    0.06, 0.8,
  )(t)
  const scrape = bandpass(2200, 1.4)(noise()) * Math.max(0, Math.min(1, (t - 0.12) * 8) * Math.min(1, (0.32 - t) * 8)) * 0.5
  return rattle + scrape
}))
// Fitting a part: a solid click as the contacts seat, then the tool's small tick.
clips.push(write('fit', 0.26, (t) => {
  const seat = metal([{ at: 0.004, phase: 0.9 }], [[900, 0.4, 55], [1750, 0.3, 78], [3300, 0.16, 120]], 0.05, 0.9)
  const tick = metal([{ at: 0.13, phase: 2.7 }], [[2600, 0.25, 180], [5200, 0.12, 260]], 0.02, 0.7)
  return seat(t) + tick(t)
}))
// Dropping something: a clatter that settles.
clips.push(write('drop', 0.55, (t) => {
  const bounces = [{ at: 0.006 }, { at: 0.087 }, { at: 0.148 }, { at: 0.192 }, { at: 0.226 }]
  let v = 0
  bounces.forEach((h, i) => {
    v += metal([{ at: h.at, phase: i * 1.7 }], [[720 + i * 60, 0.42, 44], [1650 + i * 90, 0.26, 66], [3100, 0.14, 100]], 0.07, 1 / (1 + i * 0.7))(t)
  })
  return v + noise() * Math.exp(-300 * Math.max(0, t - 0.006)) * 0.3
}))
// Wire being pulled through a conduit and seated: friction hiss and a small snap.
clips.push(write('wire', 0.45, (t) => {
  const rub = bandpass(1500, 0.9)(noise()) * Math.min(1, t * 12) * Math.max(0, 1 - t / 0.36) * 0.55
  const snap = t > 0.3 ? noise() * Math.exp(-90 * (t - 0.3)) * 0.5 : 0
  return rub + snap
}))
// Room tone: the building's air handling, very low level, seamless when looped.
const rn = Math.round(rate * 2)
const room = new Float32Array(rn)
{
  const lp = lowpass(340), hp = highpass(40)
  for (let i = 0; i < rn; i++) room[i] = hp(lp(pinkNoise())) * 0.5
  // Crossfade the tail into the head so the loop has no seam.
  const fade = Math.round(rate * 0.35)
  for (let i = 0; i < fade; i++) {
    const k = i / fade
    room[i] = room[i] * k + room[rn - fade + i] * (1 - k)
  }
}
clips.push({ name: 'room-loop', pcm: Buffer.from(room.buffer, room.byteOffset, room.byteLength), n: rn, pre: true })

await mkdir(out, { recursive: true })
const results = []
for (const c of clips) {
  if (c.pre) {
    let peak = 0
    for (let i = 0; i < c.n; i++) peak = Math.max(peak, Math.abs(c.pcm.readInt16LE(i * 2) / 32767))
    const g = peak > 0 ? 0.5 / peak : 1
    for (let i = 0; i < c.n; i++) c.pcm.writeInt16LE(Math.round((c.pcm.readInt16LE(i * 2) / 32767) * g * 32767), i * 2)
  }
  const pcm16 = Buffer.from(c.pcm)
  const file = wavpcm(c.name, pcm16, rate)
  await writeFile(new URL(c.name + '.wav', out), file)
  results.push([c.name, file.length])
}
for (const [n, s] of results) console.log(`${n.padEnd(15)} ${(s / 1024).toFixed(1)} kB`)
console.log('total', (results.reduce((a, b) => a + b[1], 0) / 1024).toFixed(1), 'kB')

// A WAV of signed 16-bit PCM. Mono, so decodeAudioData gives one channel; the player pans it.
function wavpcm(name, pcm, sampleRate) {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + pcm.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(sampleRate, 24)
  head.writeUInt32LE(sampleRate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}
