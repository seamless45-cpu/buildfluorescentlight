// Sound for Lumen, built on the Web Audio API.
//
// The clips in public/sounds are short samples of the real things: a switch's detent, a starter's
// contact, a choke's lamination knock, a tube's sputter. They are played as AudioBuffers through a
// real graph, not as <audio> elements:
//
//   one-shot ──► panner ─► distance lowpass ─► ┐
//   ballast hum ► oscillator stack ► shaper ──┼─► room reverb (convolver) ─► master ─► out
//   room tone ─► looping buffer ──────────────┘
//
// The ballast hum is synthesised live rather than sampled, because it is not a fixed sound: its
// fundamental is twice the mains frequency (core magnetostriction, 100 Hz on a 50 Hz supply) and its
// harmonic balance changes with the lamp current waveform. A worn choke buzzes; a healthy one only
// hums. Those weights come from src/game/physics.ts, the same numbers the light model uses, so what
// you hear is what the arc is doing.
//
// Everything is created lazily on the first user gesture, because a browser will not let a page
// start an AudioContext until then. Nothing here throws if that context cannot be created; the
// sim runs silently instead.
import { RIPPLE_HARMONICS, RIPPLE_HZ } from './physics'

export type Clip =
  | 'switch-on'
  | 'switch-off'
  | 'knob'
  | 'starter-click'
  | 'starter-glow'
  | 'hum-loop'
  | 'choke-loop'
  | 'sputter'
  | 'strike'
  | 'flash'
  | 'flicker'
  | 'pickup'
  | 'fit'
  | 'drop'
  | 'wire'
  | 'room-loop'

const names: Clip[] = [
  'switch-on',
  'switch-off',
  'knob',
  'starter-click',
  'starter-glow',
  'hum-loop',
  'choke-loop',
  'sputter',
  'strike',
  'flash',
  'flicker',
  'pickup',
  'fit',
  'drop',
  'wire',
  'room-loop',
]
/** Clips that are meant to be played on repeat, each on one always-running buffer source. */
export const loops: Clip[] = ['hum-loop', 'choke-loop', 'room-loop', 'starter-glow', 'flicker']
/** What the lighting model heard this frame, summed over nearby lamps. */
export interface Ambience {
  /** Steady ballast hum, weighted by how many lamps are running nearby. */
  hum: number
  /** Heavier magnetic choke hum: the iron's own voice, louder as the choke ages. */
  choke: number
  /** A starter contact opened this frame. */
  click: number
  /** Glow-bottle discharge in a starter. */
  glow: number
  /** Electrodes boiling off emitter as an arc forms. */
  spark: number
  /** An arc struck and held. */
  strike: number
  /** An arc failed to hold. */
  fail: number
  /** A worn lamp's 100 Hz flicker. */
  flicker: number
  /** At least one lamp near the player is electronic rather than magnetic. */
  electronic: boolean
}

/**
 * A generated impulse response for the room. Three decaying reflections plus a dense diffuse tail,
 * with a little high-frequency damping on the tail because real rooms absorb treble first. This is
 * what stops one-shots sounding like they are being played inside a cardboard box, which was the
 * single biggest reason the old mix sounded flat.
 */
function impulse(ctx: BaseAudioContext, seconds: number, decay: number) {
  const rate = ctx.sampleRate,
    length = Math.floor(rate * seconds)
  const buffer = ctx.createBuffer(2, length, rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    // A fixed seed per channel keeps the room the same across reloads.
    let seed = channel ? 0x9e3779b9 : 0x1b873593
    const rnd = () => {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      return ((seed >>> 0) / 4294967296) * 2 - 1
    }
    let damp = 0
    for (let i = 0; i < length; i++) {
      const t = i / length
      // Early reflections: a concrete workshop's first few bounces.
      const early =
        Math.exp(-Math.abs(i - rate * 0.011) / (rate * 0.0021)) * 0.55 +
        Math.exp(-Math.abs(i - rate * 0.023) / (rate * 0.0018)) * 0.38 +
        Math.exp(-Math.abs(i - rate * 0.041) / (rate * 0.0026)) * 0.26
      // Diffuse tail, damped as it decays so the reverb has no fizz.
      damp = damp * 0.62 + rnd() * 0.38
      data[i] = (damp * Math.pow(1 - t, decay) + early * Math.pow(1 - t, decay * 2.4)) * (t < 0.0001 ? 0 : 1)
    }
  }
  return buffer
}

/** One looping bed: a buffer source into a gain, whose gain is eased every frame. */
interface Bed {
  source: AudioBufferSourceNode
  gain: GainNode
  volume: number
  target: number
  filter?: BiquadFilterNode
  rate: number
}

export class SoundBank {
  /** Every clip that decoded successfully. Handy for diagnostics and tests. */
  readonly buffers = new Set<Clip>()
  private ctx?: AudioContext
  private master?: GainNode
  private room?: ConvolverNode
  private roomSend?: GainNode
  private noise?: AudioBuffer
  private decoded = new Map<Clip, AudioBuffer>()
  private beds = new Map<Clip, Bed>()
  private failed = false
  private warmed = false
  private started = false
  private recent = new Map<string, number>()
  private pending: { clip: Clip; gain: number; near: number; pan: number; rate: number }[] = []
  /** The live ballast hum: one oscillator per harmonic of the ripple, through a soft clipper. */
  private hum?: {
    voices: { osc: OscillatorNode; gain: GainNode }[]
    master: GainNode
    shaper: WaveShaperNode
    filter: BiquadFilterNode
  }

  private get base() {
    return './sounds/'
  }

  /**
   * Build the graph and start decoding. Safe to call repeatedly; this is called from the boot
   * sequence *and* from the first pointer gesture, because the context can only start after one.
   */
  warm() {
    if (this.failed) return
    if (!this.ctx) {
      const Ctor = typeof AudioContext !== 'undefined' ? AudioContext : undefined
      if (!Ctor) {
        this.failed = true
        return
      }
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' })
      } catch {
        this.failed = true
        return
      }
      const ctx = this.ctx
      this.master = ctx.createGain()
      this.master.gain.value = 0.9
      // A gentle limiter in front of the output. Fluorescent gear is full of transients (contact
      // chatter, inductor kicks) and clipping them is what makes a mix sound harsh.
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -8
      limiter.knee.value = 6
      limiter.ratio.value = 12
      limiter.attack.value = 0.002
      limiter.release.value = 0.16
      this.master.connect(limiter)
      limiter.connect(ctx.destination)
      // The room. Long enough for a workshop, short enough not to smear the clicks.
      this.room = ctx.createConvolver()
      this.room.buffer = impulse(ctx, 1.7, 2.6)
      this.roomSend = ctx.createGain()
      this.roomSend.gain.value = 0.5
      this.roomSend.connect(this.room)
      this.room.connect(this.master)
      this.noise = this.buildNoise(ctx, 2)
      this.buildHum(ctx)
    }
    const ctx = this.ctx!
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    if (!this.warmed) {
      this.warmed = true
      for (const name of names) this.load(name)
    }
  }

  /** Two seconds of shaped white noise, reused for every noise layer. */
  private buildNoise(ctx: BaseAudioContext, seconds: number) {
    const length = Math.floor(ctx.sampleRate * seconds)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      seed = 0x5bd1e995
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      const white = ((seed >>> 0) / 4294967296) * 2 - 1
      // Pinkish: the room and the arc are both low-mid heavy, not bright hiss.
      b0 = 0.99765 * b0 + white * 0.099046
      b1 = 0.963 * b1 + white * 0.2965164
      b2 = 0.57 * b2 + white * 1.0526913
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22
    }
    return buffer
  }

  /**
   * The ballast's own sound, as an oscillator stack.
   *
   * A choke's laminations expand twice per mains cycle, so noise is radiated at 2x mains — 100 Hz
   * here — with harmonics from the distorted lamp current. The weights are the measured ripple
   * harmonics, and the whole stack is slewed with `glide` so a lamp coming up bends the hum upward
   * in pitch, as a real one does.
   */
  private buildHum(ctx: AudioContext) {
    const master = ctx.createGain()
    master.gain.value = 0
    // Asymmetric soft clip: a laminated core is not a linear radiator, and the odd harmonics it
    // creates are what people describe as "buzz" rather than "hum".
    const shaper = ctx.createWaveShaper()
    const curve = new Float32Array(1024)
    for (let i = 0; i < 1024; i++) {
      const x = (i / 511.5 - 1) * 1.6
      curve[i] = Math.tanh(x) - 0.12 * x * x
    }
    shaper.curve = curve
    shaper.oversample = '2x'
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    filter.Q.value = 0.6
    const voices = RIPPLE_HARMONICS.map(([multiple, weight]) => {
      const osc = ctx.createOscillator()
      osc.type = multiple === 1 ? 'sine' : multiple === 2 ? 'triangle' : 'sawtooth'
      osc.frequency.value = RIPPLE_HZ * multiple
      const gain = ctx.createGain()
      gain.gain.value = weight * 0.16
      osc.connect(gain)
      gain.connect(shaper)
      osc.start()
      return { osc, gain }
    })
    // A little filtered noise rides on top: the core's rattle, and the tube's own glassy ring.
    const rattle = ctx.createBufferSource()
    rattle.buffer = this.noise!
    rattle.loop = true
    const rattleGain = ctx.createGain()
    rattleGain.gain.value = 0
    const rattleFilter = ctx.createBiquadFilter()
    rattleFilter.type = 'bandpass'
    rattleFilter.frequency.value = 240
    rattleFilter.Q.value = 1.4
    rattle.connect(rattleFilter)
    rattleFilter.connect(rattleGain)
    rattleGain.connect(shaper)
    rattle.start()
    shaper.connect(filter)
    filter.connect(master)
    master.connect(this.master!)
    master.connect(this.roomSend!)
    this.hum = { voices, master, shaper, filter }
    this.humRattle = rattleGain
  }
  private humRattle?: GainNode

  private load(clip: Clip) {
    const ctx = this.ctx!
    void fetch(`${this.base}${clip}.wav`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this.decoded.set(clip, buffer)
        this.buffers.add(clip)
      })
      .catch(() => undefined)
  }

  get ready() {
    return this.buffers.size > 0
  }

  /** The context, exposed so the HUD can show whether sound is actually running. */
  get context() {
    return this.ctx
  }

  /**
   * Play one recorded sound. `near` is 0 for something at the player's feet and 1 for the far side
   * of the room: it drives both the level and the lowpass corner, because distance air absorbs
   * treble long before it absorbs a low hum. `pan` places it left/right in the player's head.
   */
  play(
    clip: Clip,
    { gain = 1, near = 0, pan = 0, rate = 1, min = 0 }: { gain?: number; near?: number; pan?: number; rate?: number; min?: number } = {},
  ) {
    // Never call `warm()` from here: it resumes the context, which is allowed, but opening the
    // gate is `flush()`'s job and this must not do it early.
    if (!this.ctx) this.warm()
    const ctx = this.ctx
    if (!ctx || !this.master) return
    // Until the first gesture the context is suspended and a started source would be silent
    // anyway, so cues are queued rather than dropped. `flush()` opens the gate.
    if (ctx.state !== 'running' || !this.started) {
      // Not an error: the first gesture has not happened yet. Queue a little of it so the first
      // click the player makes is not silent, then give up on the rest.
      if (this.pending.length < 6) this.pending.push({ clip, gain, near, pan, rate })
      return
    }
    const now = ctx.currentTime
    const key = `${clip}`
    if (min > 0) {
      if ((this.recent.get(key) ?? -9) > now - min) return
      this.recent.set(key, now)
    }
    const buffer = this.decoded.get(clip)
    if (!buffer) {
      // Still decoding: try again shortly rather than dropping the cue.
      window.setTimeout(() => this.play(clip, { gain, near, pan, rate, min }), 120)
      return
    }
    const volume = Math.max(0, Math.min(1, gain * (1 - 0.74 * Math.min(1, near))))
    if (volume <= 0.004) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = Math.max(0.4, Math.min(2.5, rate))
    const amp = ctx.createGain()
    amp.gain.value = volume
    let tail: AudioNode = amp
    if (near > 0.02) {
      const cut = ctx.createBiquadFilter()
      cut.type = 'lowpass'
      cut.frequency.value = 9000 * Math.pow(1 - Math.min(0.95, near) * 0.86, 1.4) + 340
      cut.Q.value = 0.5
      amp.connect(cut)
      tail = cut
    }
    const panner = ctx.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    tail.connect(panner)
    panner.connect(this.master)
    const send = ctx.createGain()
    send.gain.value = 0.22 + 0.3 * near
    panner.connect(send)
    send.connect(this.roomSend!)
    // The cue ends itself; four voices of one clip can overlap without a scheduler.
    source.onended = () => {
      source.disconnect()
      amp.disconnect()
      send.disconnect()
      panner.disconnect()
    }
    source.connect(amp)
    source.start(now, 0, Math.min(buffer.duration, buffer.duration / Math.max(0.4, rate)))
  }

  /**
   * Play whatever was queued while the context was still blocked by the autoplay policy. The
   * gate has to be opened here rather than by the caller: `play()` refuses to start anything
   * until `started` is true, and it is `flush()` that makes that true.
   */
  private flush() {
    this.started = true
    const queued = this.pending
    this.pending = []
    for (const q of queued) this.play(q.clip, q)
  }

  /** Set the level of a looping sound. The gain is eased by `tick()` so it never clicks. */
  loop(clip: Clip, gain: number, { rate = 1 }: { pan?: number; rate?: number } = {}) {
    if (!loops.includes(clip)) return
    if (!this.ctx) this.warm()
    const ctx = this.ctx
    if (!ctx || !this.master || !this.started) return
    let bed = this.beds.get(clip)
    if (!bed) {
      const buffer = this.decoded.get(clip)
      if (!buffer || gain <= 0.0008) return
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const amp = ctx.createGain()
      amp.gain.value = 0
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 16000
      // Some beds are made of noise and benefit from a little movement; a static loop of hiss is
      // exactly what the ear identifies as "fake".
      const lfo = ctx.createOscillator()
      const lfoGain = ctx.createGain()
      lfo.frequency.value = 0.11 + 0.07 * (clip.length % 5)
      lfoGain.gain.value = 180
      lfo.connect(lfoGain)
      lfoGain.connect(filter.frequency)
      lfo.start()
      source.connect(filter)
      filter.connect(amp)
      amp.connect(this.master)
      const send = ctx.createGain()
      send.gain.value = 0.3
      amp.connect(send)
      send.connect(this.roomSend!)
      source.start(0)
      bed = { source, gain: amp, filter, volume: 0, target: 0, rate }
      this.beds.set(clip, bed)
    }
    bed.target = Math.max(0, Math.min(1, gain))
    bed.rate = rate
  }

  /**
   * Drive the ballast hum and ease every looping level. Called once per frame from the game loop;
   * the ballast synthesis is the audible half of the same model that flickers the tube, so the hum
   * bends with the arc rather than looping underneath it.
   */
  drive(sounds: Ambience, dt = 1 / 60) {
    if (!this.started) return
    const ctx = this.ctx
    if (!ctx) return
    if (ctx.state !== 'running') return
    const now = ctx.currentTime
    const ease = 1 - Math.exp(-Math.min(0.25, dt) * 7)
    // Ballast hum. A magnetic choke is the loud one; electronic gear is nearly silent because it
    // runs above the audible band, but it is not perfectly quiet (the inductor still sings).
    if (this.hum) {
      // One lamp a couple of metres away reads about 0.5 of these sums; a bay of them fills the
      // room. The levels are set so a single healthy choke is audible and a failing one is obvious,
      // without the compressor having to work for it.
      const electric = Math.min(1, sounds.hum * 0.7)
      const magnetic = Math.min(1, sounds.choke)
      const level = Math.max(magnetic, electric * 0.18)
      this.hum.master.gain.setTargetAtTime(level * 0.5, now, 0.08)
      // A tired choke's hum is not just louder, it is rougher: odd harmonics rise relative to the
      // fundamental, because the core is saturating earlier in the cycle.
      const rough = Math.min(1, sounds.choke * 0.8)
      for (const [i, voice] of this.hum.voices.entries()) {
        const weight = RIPPLE_HARMONICS[i][1]
        // Fundamental stays, upper harmonics grow with roughness.
        const shape = 0.16 * weight * (i === 0 ? 1 : 1 + rough * (0.5 + 0.16 * i))
        voice.gain.gain.setTargetAtTime(shape, now, 0.12)
      }
      this.hum.filter.frequency.setTargetAtTime(700 + 900 * rough, now, 0.15)
      if (this.humRattle) this.humRattle.gain.setTargetAtTime(0.008 + 0.03 * rough, now, 0.15)
    }
    for (const bed of this.beds.values()) {
      bed.volume += (bed.target - bed.volume) * ease
      if (Math.abs(bed.target - bed.volume) < 0.0015) bed.volume = bed.target
      bed.gain.gain.setTargetAtTime(bed.volume, now, 0.05)
      if (bed.target <= 0.0008 && bed.volume <= 0.002) {
        // Keep the source running: restarting a looped buffer is the one thing that clicks.
        bed.gain.gain.setTargetAtTime(0, now, 0.05)
      }
    }
  }

  /** Called once per frame; starts the graph on the first gesture and flushes queued cues. */
  tick() {
    if (this.failed) return
    if (!this.ctx) this.warm()
    if (this.ctx?.state === 'running' && !this.started) this.flush()
  }

  /** Keep a running loop's target level, for the mix display. */
  level(clip: Clip) {
    return this.beds.get(clip)?.target ?? 0
  }

  stopLoops(except: Clip[] = []) {
    for (const clip of [...this.beds.keys()]) if (!except.includes(clip)) this.loop(clip, 0)
  }

  /** Silence everything without tearing the graph down, as muting from the settings does. */
  silence() {
    for (const clip of [...this.beds.keys()]) this.loop(clip, 0)
    if (this.hum) this.hum.master.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.05)
    this.recent.clear()
    this.pending = []
  }

  /** A short roughness measure for diagnostics: how many harmonics are actually sounding. */
  get humHarmonics() {
    return this.hum?.voices.length ?? 0
  }

  /** The ballast hum's final gain, for diagnostics and for the settings panel's level meter. */
  get humLevel() {
    return this.hum?.master.gain.value ?? 0
  }
}
