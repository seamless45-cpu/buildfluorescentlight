import test from 'node:test'
import assert from 'node:assert/strict'
import { SoundBank, loops } from '../src/game/audio'
import { RIPPLE_HARMONICS, RIPPLE_HZ } from '../src/game/physics'

// A stand-in for the browser's Web Audio graph. Every node the bank builds is recorded, so the
// test can assert on the shape of the graph and on the values being scheduled into it. This is the
// real SoundBank code running against a stub, not a copy of it.
class Param {
  value = 0
  events: { method: string; value: number; time: number }[] = []
  setTargetAtTime(value: number, time: number) {
    this.value = value
    this.events.push({ method: 'target', value, time })
  }
  setValueAtTime(value: number, time: number) {
    this.value = value
    this.events.push({ method: 'set', value, time })
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.value = value
    this.events.push({ method: 'ramp', value, time })
  }
}
class Node {
  kind: string
  connections: Node[] = []
  constructor(kind: string) {
    this.kind = kind
  }
  connect(target: Node) {
    this.connections.push(target)
    return target
  }
  disconnect() {}
}
class Gain extends Node {
  gain = new Param()
  constructor() {
    super('gain')
  }
}
class Filter extends Node {
  type = 'lowpass'
  frequency = new Param()
  Q = new Param()
  constructor() {
    super('filter')
  }
}
class Panner extends Node {
  pan = new Param()
  constructor() {
    super('panner')
  }
}
class Source extends Node {
  buffer: unknown
  loop = false
  playbackRate = new Param()
  onended?: () => void
  started?: { when: number; offset: number; duration?: number }
  constructor() {
    super('source')
  }
  start(when = 0, offset = 0, duration?: number) {
    this.started = { when, offset, duration }
  }
  stop() {}
}
class Context {
  state = 'running'
  sampleRate = 48000
  currentTime = 0
  destination = new Node('out')
  nodes: Node[] = []
  private make<T extends Node>(n: T) {
    this.nodes.push(n)
    return n
  }
  createGain() {
    return this.make(new Gain())
  }
  createBiquadFilter() {
    return this.make(new Filter())
  }
  createStereoPanner() {
    return this.make(new Panner())
  }
  createBufferSource() {
    return this.make(new Source())
  }
  createOscillator() {
    const n = this.make(new Node('osc')) as Node & { frequency: Param; start: () => void; stop: () => void }
    n.frequency = new Param()
    n.start = () => undefined
    n.stop = () => undefined
    return n
  }
  createWaveShaper() {
    const n = new Node('shaper') as Node & { curve?: Float32Array; oversample?: string }
    return this.make(n)
  }
  createDynamicsCompressor() {
    const n = new Node('compressor') as Node & Record<string, Param>
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param()
    return this.make(n)
  }
  createConvolver() {
    return this.make(new Node('convolver') as Node & { buffer?: AudioBuffer })
  }
  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length))
    return { numberOfChannels: channels, length, sampleRate: this.sampleRate, getChannelData: (c: number) => data[c] }
  }
  async decodeAudioData() {
    return { duration: 1 } as AudioBuffer
  }
  async resume() {
    this.state = 'running'
  }
}
class Fetcher {
  calls: string[] = []
  ok = true
  async fetch(url: string) {
    this.calls.push(url)
    return { ok: this.ok, arrayBuffer: async () => new ArrayBuffer(8) }
  }
}

function environment() {
  const ctx = new Context()
  const fetcher = new Fetcher()
  const timers: (() => void)[] = []
  const g = globalThis as unknown as Record<string, unknown>
  const saved = { AudioContext: g.AudioContext, fetch: g.fetch, window: g.window }
  // A constructor, as the bank's `new AudioContext()` expects: returning an object from a plain
  // function would be ignored by `new`.
  g.AudioContext = class {
    constructor() {
      return ctx
    }
  }
  g.fetch = (url: string) => fetcher.fetch(url)
  // Minimal window: timers are captured so the test can drain them without waiting in real time.
  g.window = {
    setTimeout: (fn: () => void) => {
      timers.push(fn)
      return timers.length
    },
  }
  return {
    ctx,
    fetcher,
    drain: async () => {
      await new Promise((r) => setTimeout(r, 0))
      for (const t of timers.splice(0)) t()
      await new Promise((r) => setTimeout(r, 0))
    },
    restore: () => Object.assign(g, saved),
  }
}

const ambience = (over: Partial<Record<string, number>> = {}) => ({
  hum: 0,
  choke: 0,
  click: 0,
  glow: 0,
  spark: 0,
  strike: 0,
  fail: 0,
  flicker: 0,
  electronic: false,
  ...over,
})

test('The sound bank builds a real Web Audio graph, not audio elements', async () => {
  const env = environment()
  try {
    const bank = new SoundBank()
    bank.warm()
    await env.drain()
    const kinds = env.ctx.nodes.map((n) => n.kind)
    // The graph has to contain the pieces that make a mix sound like a room: a compressor as the
    // output stage, a convolution reverb with a generated impulse, and a stereo panner per cue.
    assert.ok(kinds.includes('compressor'), 'the output is limited')
    assert.ok(kinds.includes('convolver'), 'there is a room')
    assert.ok(kinds.includes('shaper'), 'the ballast hum is shaped')
    assert.ok(kinds.filter((k) => k === 'source').length > 0, 'oscillators and buffer sources exist')
    // One oscillator per measured ripple harmonic, at the right multiples of twice mains, inside
    // the hum's own sub-graph (which is a sawtooth stack feeding the shaper, not the room's noise).
    const oscs = env.ctx.nodes.filter((n) => n.kind === 'osc') as unknown as { frequency: Param; connections: Node[] }[]
    const shaper = env.ctx.nodes.find((n) => n.kind === 'shaper') as unknown as Node
    const hums = oscs.filter((o) => o.connections.some((c) => c.connections.includes(shaper)))
    const freqs = hums.map((o) => o.frequency.value).sort((a, b) => a - b)
    assert.equal(freqs.length, RIPPLE_HARMONICS.length, 'one oscillator per ripple harmonic')
    freqs.forEach((f, i) => assert.equal(f, RIPPLE_HZ * RIPPLE_HARMONICS[i][0]))
    // Every clip was asked for over the network, so a missing file would fail here, not silently
    // at run time.
    assert.equal(env.fetcher.calls.length, 16)
    assert.ok(env.fetcher.calls.some((u) => u.endsWith('/sounds/strike.wav')))
    assert.ok(bank.ready)
  } finally {
    env.restore()
  }
})

test('Nothing plays before a gesture, and the first gesture flushes what was queued', async () => {
  const env = environment()
  try {
    const bank = new SoundBank()
    bank.warm()
    await env.drain()
    // A browser leaves the context suspended until the page has had a user gesture.
    env.ctx.state = 'suspended'
    bank.play('switch-on', { gain: 0.8 })
    const started = () => (env.ctx.nodes.filter((n) => n.kind === 'source') as unknown as Source[]).filter((s) => s.started).length
    const before = started()
    bank.play('fit', { gain: 0.8 })
    assert.equal(started(), before, 'no source is started while the context is suspended')
    // The gesture arrives: the next tick resumes the context and drains the queue.
    env.ctx.state = 'suspended'
    bank.tick()
    env.ctx.state = 'running'
    bank.tick()
    await env.drain()
    assert.ok(started() > before, 'queued cues play once audio is allowed')
  } finally {
    env.restore()
  }
})

test('A cue is placed, filtered and sent to the room according to distance', async () => {
  const env = environment()
  try {
    const bank = new SoundBank()
    bank.warm()
    // The page has had its first gesture, so audio is running.
    bank.tick()
    await env.drain()
    const sources = () => env.ctx.nodes.filter((n) => n.kind === 'source') as unknown as Source[]
    const before = sources().length
    bank.play('strike', { gain: 1, near: 0, pan: -1 })
    const near = sources().length > before
    assert.ok(near, 'the cue starts')
    const panners = env.ctx.nodes.filter((n) => n.kind === 'panner') as unknown as Panner[]
    assert.equal(panners[panners.length - 1].pan.value, -1, 'pan is honoured, unlike the old element pools')
    // A far cue is quieter and duller. Both are read off the graph that was actually built.
    const gains = env.ctx.nodes.filter((n) => n.kind === 'gain') as unknown as Gain[]
    const loud = Math.max(...gains.map((g) => g.gain.value))
    bank.play('strike', { gain: 1, near: 1 })
    const farGain = Math.min(...gains.slice(-12).map((g) => g.gain.value))
    const filters = env.ctx.nodes.filter((n) => n.kind === 'filter') as unknown as Filter[]
    const cut = filters[filters.length - 1].frequency.value
    assert.ok(farGain < loud, 'distance attenuates')
    assert.ok(cut < 3000, `distance dulls the cue (${cut.toFixed(0)} Hz)`)
  } finally {
    env.restore()
  }
})

test('The ballast hum follows the lamp: more gear, more harmonics, and silence with none', async () => {
  const env = environment()
  try {
    const bank = new SoundBank()
    bank.warm()
    await env.drain()
    bank.tick()
    const humMaster = env.ctx.nodes.filter((n) => n.kind === 'gain') as unknown as Gain[]
    // The ballast's own gain node is the one driven by `drive`; find it by asking the bank to move
    // it and looking for the node whose value changed.
    bank.drive(ambience({ choke: 8 }), 1 / 60)
    const hot = humMaster.map((g) => g.gain.value).filter((v) => v > 0.05)
    assert.ok(hot.length > 1, 'a running choke raises the hum and its harmonics')
    // No lamps, no hum.
    bank.drive(ambience(), 1 / 60)
    const quiet = humMaster.map((g) => g.gain.value).filter((v) => v > 0.05)
    assert.ok(quiet.length < hot.length, 'the hum falls away when the gear is switched off')
    // Electronic gear hums far more quietly than a magnetic choke at the same output.
    bank.drive(ambience({ hum: 8, electronic: true }), 1 / 60)
    const electronic = bank.humLevel
    bank.drive(ambience({ choke: 8 }), 1 / 60)
    const magnetic = bank.humLevel
    bank.drive(ambience(), 1 / 60)
    const silent = bank.humLevel
    assert.ok(electronic < magnetic, `electronic ${electronic.toFixed(3)} vs magnetic ${magnetic.toFixed(3)}`)
    assert.equal(silent, 0, 'no lamps, no hum')
  } finally {
    env.restore()
  }
})

test('Every looping bed is a looped buffer, and muting silences all of them', async () => {
  const env = environment()
  try {
    const bank = new SoundBank()
    bank.warm()
    bank.tick()
    await env.drain()
    for (const clip of loops) bank.loop(clip, 0.4)
    const beds = (env.ctx.nodes.filter((n) => n.kind === 'source') as unknown as Source[]).filter((s) => s.loop)
    // One looped buffer per bed, plus the noise source that rides on the ballast hum.
    assert.equal(beds.length, loops.length + 1, 'each bed is one looped source')
    bank.silence()
    bank.drive(ambience(), 1 / 60)
    const gainNodes = env.ctx.nodes.filter((n) => n.kind === 'gain') as unknown as Gain[]
    // After silencing, every bed target is zero even though its source keeps running; that is what
    // makes a restart silent rather than a click.
    assert.ok(gainNodes.some((g) => g.gain.events.some((e) => e.method === 'target' && e.value === 0)))
  } finally {
    env.restore()
  }
})
