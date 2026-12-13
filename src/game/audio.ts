// Recorded sound set. The clips in public/sounds are sampled waveforms of the real things: metal
// contacts, the mains hum of a ballast, a starter's glow discharge, sputtering electrodes.
//
// There is no Web Audio API here: no AudioContext, no oscillators, no graph. Each clip is played
// by a small pool of plain <audio> elements, which the browser decodes and mixes itself. Loops are
// one element with `loop` set, their level driven by `volume`; one-shots take a free element from
// the pool so two strikes can overlap without cutting each other off.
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
/** Clips that are meant to be played on repeat, each on one always-running element. */
export const loops: Clip[] = ['hum-loop', 'choke-loop', 'room-loop', 'starter-glow', 'flicker']
/**
 * How many copies of a clip may sound at once. Loops need one; short repeated cues need a few so
 * a bay of starters clicking does not cut itself off. Every copy is a decoded buffer, so this is
 * kept tight.
 */
const voicesFor = (clip: Clip) =>
  loops.includes(clip) ? 1 : ['strike', 'flash', 'sputter', 'starter-click'].includes(clip) ? 3 : 2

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

/** A looping bed: one element, its level eased towards where the room wants it. */
interface Bed {
  element: HTMLAudioElement
  volume: number
  target: number
  rate: number
  running: boolean
}

export class SoundBank {
  /** Every clip that loaded, by name. Handy for diagnostics and tests. */
  readonly buffers = new Set<Clip>()
  private pools = new Map<Clip, HTMLAudioElement[]>()
  /** A hidden container the voices live in, created on first use. */
  private holder?: HTMLElement
  private beds = new Map<Clip, Bed>()
  private failed = false
  private started = false
  /** One-shots can be asked for several times a second, so identical requests are rate limited. */
  private recent = new Map<string, number>()

  private base() {
    return './sounds/'
  }
  private source(clip: Clip) {
    return `${this.base()}${clip}.wav`
  }
  /**
   * Build the element pools. Nothing is fetched until an element is asked to play, and the browser
   * only decodes a clip when it is first used, so loading the page stays light.
   */
  warm() {
    if (this.started || this.failed) return
    this.started = true
    if (typeof document !== 'undefined' && document.body) {
      this.holder = document.createElement('div')
      this.holder.id = 'lumen-audio'
      this.holder.style.display = 'none'
      this.holder.setAttribute('aria-hidden', 'true')
      document.body.appendChild(this.holder)
    }
    for (const name of names) {
      const pool: HTMLAudioElement[] = []
      for (let i = 0; i < voicesFor(name); i++) {
        const element = new Audio()
        element.src = this.source(name)
        element.preload = 'auto'
        element.volume = 1
        // Some browsers will not play unattached media, so keep every voice in the document.
        if (element.style) element.style.display = 'none'
        element.setAttribute?.('aria-hidden', 'true')
        // A failed clip only loses that sound; the rest of the interface keeps working.
        element.addEventListener('error', () => {
          if (pool.every((e) => e.error)) this.buffers.delete(name)
        })
        element.addEventListener('canplay', () => this.buffers.add(name), { once: true })
        pool.push(element)
        if (this.holder && element.nodeType) this.holder.appendChild(element)
      }
      this.pools.set(name, pool)
    }
    // Loops own their first element for their whole life; the queue is spun up on first use.
    window.setInterval(() => this.ease(), 100)
  }
  get ready() {
    return this.buffers.size > 0
  }
  /**
   * Play one recorded sound. `near` is 0 for something in the player's hands and 1 for a sound on
   * the far side of the room; it drives distance attenuation. (An <audio> element cannot pan
   * without a Web Audio graph, so `pan` is accepted and ignored.)
   */
  play(
    clip: Clip,
    { gain = 1, near = 0, rate = 1, min = 0 }: { gain?: number; near?: number; pan?: number; rate?: number; min?: number } = {},
  ) {
    if (!this.started) this.warm()
    const pool = this.pools.get(clip)
    if (!pool) return
    const now = performance.now() / 1000
    if (min > 0) {
      if ((this.recent.get(clip) ?? -9) > now - min) return
      this.recent.set(clip, now)
    }
    // Take an element that is not sounding. If every voice is busy, the oldest (lowest position)
    // is restarted, so a click never queues behind a sound that is about to end anyway.
    const element = pool.find((e) => e.paused || e.ended) ?? pool.reduce((a, b) => (a.currentTime > b.currentTime ? a : b))
    const volume = Math.max(0, Math.min(1, gain * (1 - 0.72 * Math.min(1, near))))
    if (volume <= 0.004) return
    element.volume = volume
    element.playbackRate = Math.max(0.5, Math.min(2, rate))
    try {
      element.currentTime = 0
    } catch {
      // Setting currentTime before metadata is ready throws; play() from the start does the same.
    }
    void element.play().catch(() => {
      // Autoplay policy before the first gesture; the next click will succeed.
    })
  }
  /** Set the level of a looping sound. The level is eased so it never clicks. */
  loop(clip: Clip, gain: number, { rate = 1 }: { pan?: number; rate?: number } = {}) {
    if (!loops.includes(clip)) return
    if (!this.started) this.warm()
    let bed = this.beds.get(clip)
    if (!bed) {
      if (gain <= 0.0008) return
      const element = this.pools.get(clip)![0]
      element.loop = true
      element.volume = 0
      bed = { element, volume: 0, target: 0, rate, running: false }
      this.beds.set(clip, bed)
    }
    bed.target = Math.max(0, Math.min(1, gain))
    bed.rate = rate
    if (bed.target > 0.0008 && !bed.running) {
      bed.running = true
      bed.element.playbackRate = Math.max(0.5, Math.min(2, rate))
      void bed.element.play().catch(() => {
        bed!.running = false
      })
    }
  }
  /** Move each bed towards its target level and stop it once it is silent. */
  private ease() {
    for (const bed of this.beds.values()) {
      const step = (bed.target - bed.volume) * 0.25
      bed.volume = Math.abs(step) < 0.002 ? bed.target : bed.volume + step
      bed.element.volume = Math.max(0, Math.min(1, bed.volume))
      if (bed.target <= 0.0008 && bed.volume <= 0.002) {
        bed.element.pause()
        bed.running = false
      }
    }
  }
  /** Keep a running loop's volume in step with the nearest lamp. */
  level(clip: Clip) {
    return this.beds.get(clip)?.target ?? 0
  }
  stopLoops(except: Clip[] = []) {
    for (const clip of [...this.beds.keys()]) if (!except.includes(clip)) this.loop(clip, 0)
  }
  silence() {
    for (const clip of [...this.beds.keys()]) this.loop(clip, 0)
    for (const pool of this.pools.values()) for (const e of pool) e.pause()
    this.recent.clear()
  }
}
