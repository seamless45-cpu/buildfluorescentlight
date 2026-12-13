// Recorded sound set. The clips in public/sounds are sampled waveforms of the real things: metal
// contacts, the mains hum of a ballast, a starter's glow discharge, sputtering electrodes. They are
// decoded once and played from buffers, so nothing is synthesised on the audio thread at run time.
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
/** Clips that are meant to be played on repeat. */
const loops: Clip[] = ['hum-loop', 'choke-loop', 'room-loop']

/** What the lighting model heard this frame, summed over nearby lamps. */
export interface Ambience {
  /** Steady ballast hum from electronic gear. */
  hum: number
  /** Heavier magnetic choke hum. */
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

export class SoundBank {
  private context?: AudioContext
  readonly buffers = new Map<Clip, AudioBuffer>()
  private master?: GainNode
  private failed = false
  /** One-shots can be asked for several times a second, so identical requests are rate limited. */
  private recent = new Map<string, number>()
  private loopsOn = new Map<Clip, { gain: GainNode; source: AudioBufferSourceNode }>()

  /** Built on the first sound so browsers without audio never open a context. */
  private ensure() {
    if (this.failed) return undefined
    if (!this.context) {
      if (typeof AudioContext === 'undefined') {
        this.failed = true
        return undefined
      }
      this.context = new AudioContext()
      const master = (this.master = this.context.createGain())
      master.gain.value = 0.9
      // A gentle limiter keeps a room full of starters from clipping the mix.
      const compressor = this.context.createDynamicsCompressor()
      compressor.threshold.value = -14
      compressor.knee.value = 18
      compressor.ratio.value = 4
      compressor.attack.value = 0.004
      compressor.release.value = 0.18
      master.connect(compressor)
      compressor.connect(this.context.destination)
      void this.load()
    }
    if (this.context.state === 'suspended') void this.context.resume()
    return this.context
  }
  private async load() {
    const context = this.context!,
      // The page's base already points at the published public directory; map textures use it too.
      base = './sounds/'
    await Promise.all(
      names.map(async (name) => {
        try {
          const response = await fetch(`${base}${name}.wav`)
          if (!response.ok) throw new Error(String(response.status))
          this.buffers.set(name, await context.decodeAudioData(await response.arrayBuffer()))
        } catch {
          // A missing clip only loses that sound; the rest of the interface keeps working.
        }
      }),
    )
  }
  /** Load the whole set without playing anything, so the first click is not silent. */
  warm() {
    this.ensure()
  }
  get ready() {
    return this.buffers.size > 0
  }
  /**
   * Play one recorded sound. `near` is 0 for something in the player's hands and 1 for a sound on
   * the far side of the room; it drives distance attenuation and stereo placement.
   */
  play(clip: Clip, { gain = 1, near = 0, pan = 0, rate = 1, min = 0 } = {}) {
    const context = this.ensure()
    if (!context) return
    if (min > 0) {
      const now = context.currentTime
      if ((this.recent.get(clip) ?? -9) > now - min) return
      this.recent.set(clip, now)
    }
    const buffer = this.buffers.get(clip)
    // The bank is still decoding on the very first interaction; that one is simply skipped.
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    const volume = context.createGain()
    volume.gain.value = gain * (1 - 0.72 * Math.min(1, near))
    const panner = context.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    source.connect(volume)
    volume.connect(panner)
    panner.connect(this.master!)
    source.start(context.currentTime + 0.001)
  }
  /** Set the level of a looping sound, starting or stopping its source as needed. */
  loop(clip: Clip, gain: number, { pan = 0, rate = 1 } = {}) {
    const context = this.ensure()
    if (!context) return
    const on = this.loopsOn.get(clip)
    if (gain <= 0.0008) {
      if (on) {
        on.source.stop(context.currentTime + 0.08)
        this.loopsOn.delete(clip)
      }
      return
    }
    if (!on) {
      const buffer = this.buffers.get(clip)
      if (!buffer || !loops.includes(clip)) return
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = buffer.duration
      source.playbackRate.value = rate
      const volume = context.createGain()
      volume.gain.value = 0
      const panner = context.createStereoPanner()
      panner.pan.value = pan
      source.connect(volume)
      volume.connect(panner)
      panner.connect(this.master!)
      source.start()
      this.loopsOn.set(clip, { gain: volume, source })
      volume.gain.setTargetAtTime(gain, context.currentTime, 0.25)
    } else {
      on.gain.gain.setTargetAtTime(gain, context.currentTime, 0.25)
    }
  }
  /** Keep a running loop's volume in step with the nearest lamp. */
  level(clip: Clip) {
    return this.loopsOn.get(clip)?.gain.gain.value ?? 0
  }
  stopLoops(except: Clip[] = []) {
    for (const clip of [...this.loopsOn.keys()]) if (!except.includes(clip)) this.loop(clip, 0)
  }
  silence() {
    if (!this.context) return
    for (const clip of [...this.loopsOn.keys()]) this.loop(clip, 0)
    this.recent.clear()
  }
}
