import {
  ballastAt,
  bySlot,
  fit,
  insert,
  judge,
  starterAt,
  isBallast,
  isInsert,
  isStarter,
  isNode,
  isRoute,
  part,
  specs,
  type Kind,
  type Part,
  type Quat,
  type Vec,
} from './catalog'
import { solve } from './power'
import { SoundBank, type Ambience } from './audio'
import { anchor, closestLane, newPose, type Hit } from './tools'
import {
  createWorld,
  detachPart,
  guideCable,
  guidePosition,
  isGuide,
  port,
  putPoint,
  route,
  spawn,
  type Link,
  sanitizeWorld,
  type World,
} from './world'

export type Panel = 'inventory' | 'inspect' | 'circuits' | 'worlds' | 'settings' | 'help' | 'controls' | null
type SaveIndex = { id: string; name: string; template: string; updated: number }
export const defaults = {
  sensitivity: 1,
  fov: 64,
  shadows: true,
  bloom: false,
  quality: 1,
  joystick: true,
  motion: true,
  sound: true,
  flash: false,
  speed: 1,
  /** Hold the viewport fullscreen while playing. The browser still decides whether it may. */
  fullscreen: false,
}
const saveKey = 'lumen-world-v2-'
function load<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key)
    if (s) return JSON.parse(s) as T
  } catch {
    /* session-only mode */
  }
  return fallback
}
export const isControl = (e: Part) => ['power', 'switch', 'dimmer'].includes(specs[e.sku].kind)
export const isPhysical = (h: Hit) => h.object && isNode(specs[h.object.sku])

/**
 * Turn whatever came out of storage into a world that is safe to solve and draw.
 *
 * A missing or unreadable save is simply a new room. Anything else is passed through the same
 * repair that `openSave` uses, so startup and loading cannot drift apart.
 */
function repair(world: World | null | undefined): { world: World; dropped: number; reset: boolean } {
  if (!world || !Array.isArray(world.objects)) return { world: createWorld(), dropped: 0, reset: true }
  try {
    const { world: fixed, dropped } = sanitizeWorld(world)
    // A world that lost every object is not worth keeping: an empty room with no walls and no
    // floor is more confusing than a fresh workshop.
    if (!fixed.objects.length) return { world: createWorld(), dropped, reset: true }
    return { world: fixed, dropped, reset: false }
  } catch {
    return { world: createWorld(), dropped: 0, reset: true }
  }
}

export class Session {
  saves = load<SaveIndex[]>('lumen-index', [])
  /**
   * The world the player left behind, repaired before anything reads it.
   *
   * This used to be a bare `load(...) || createWorld()`. A save naming a SKU that a later build had
   * retired then reached `solve()` — which reads `specs[sku].kind` — and threw during the
   * constructor. The app could not start at all, so the player could not even reach the menu to
   * choose another world. Sanitising here means a damaged save costs its damaged parts and
   * nothing else.
   */
  w: World
  /** Set when the saved world had to be repaired on startup, so the player is told why. */
  repaired: number
  circuit: ReturnType<typeof solve>
  constructor() {
    const loaded = repair(load<World>(saveKey + load('lumen-current', ''), null!))
    this.w = loaded.world
    this.repaired = loaded.dropped
    this.circuit = solve(this.w)
  }
  settings = { ...defaults, ...load('lumen-settings', {}) }
  panel: Panel = null
  prev: Panel = null
  category: Kind | 'stash' = 'fixture'
  focus: Part | null = null
  owner: Part | null = null
  comparison: Part | null = null
  inspectedFrom: 'world' | 'catalog' | 'carried' | 'stash' = 'world'
  selectedLink?: Link
  operated?: Part
  opChannel = 0
  positioning = false
  tool = newPose()
  transform?: { p: Vec; q: Quat }
  route?: Link
  editPoint?: { id: string; i: number }
  target?: Hit
  ready = false
  /**
   * The boot screen's hand-over request. The screen is a countdown, not a loading bar, so a player
   * who wants to get on with it can set this at any time; the first drawn frame then skips the
   * rest of the sequence instead of leaving them waiting.
   */
  skipBoot() {
    this.booting = false
    this.notify()
  }
  /**
   * True until the opening sequence is finished or skipped. A world that was already saved opens
   * straight into play, so there is no sequence to wait for.
   */
  booting = !this.saves.length
  toast = ''
  version = 0
  revision = 0
  test = 0
  keys = new Set<string>()
  steps = new Set<string>()
  joystick = [0, 0]
  crouch = false
  running = false
  jump = false
  zoom = false
  locked = false
  history: string[] = []
  private listeners = new Set<() => void>()
  private timer = 0
  /** Recorded sounds, decoded once and played from memory. */
  readonly bank = new SoundBank()
  private queued = false
  sub = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.version
  notify = () => {
    this.version++
    for (const fn of this.listeners) fn()
  }
  get held() {
    return this.w.held
  }
  get spec() {
    return this.held ? specs[this.held.sku] : null
  }
  get paused() {
    return !!this.panel
  }
  sound(on = true, soft = false) {
    if (!this.settings.sound) return
    const clip = soft ? 'pickup' : on ? 'switch-on' : 'switch-off'
    this.bank.play(clip, { gain: soft ? 0.55 : 0.72, near: 0, rate: 0.97 + Math.random() * 0.06 })
  }
  /** Open the audio context and decode the set, so the first real click is not silent. */
  listen() {
    if (this.settings.sound) this.bank.warm()
  }
  /** A dimmer detent or other small knob. */
  turn(on: boolean) {
    if (!this.settings.sound) return
    this.bank.play('knob', { gain: 0.45, near: 0, rate: on ? 1.06 : 0.94, min: 0.045 })
  }
  /** A cable or wire being seated. */
  connect() {
    if (!this.settings.sound) return
    this.bank.play('wire', { gain: 0.6, near: 0 })
  }
  /** Something heavy being put down. */
  drop() {
    if (!this.settings.sound) return
    this.bank.play('drop', { gain: 0.55, near: 0 })
  }
  /** A part being fitted into a fixture. */
  fitted() {
    if (!this.settings.sound) return
    this.bank.play('fit', { gain: 0.6, near: 0 })
  }
  /**
   * Room sound driven by the lamps nearest the player: a ballast hum, the occasional starter
   * contact, electrode sputter in a lamp that is still striking, and the building's own air.
   * `sounds` is what the lighting model heard this frame.
   */
  ambience(sounds: Ambience, night = false) {
    if (!this.bank.ready) return
    if (!this.settings.sound) {
      this.bank.silence()
      return
    }
    this.bank.tick()
    // The ballast hum is synthesised from the ripple itself (see SoundBank.drive), so a choke that
    // is buzzing in the picture buzzes in the head too. What the sampled beds add is the room: one
    // lamp's core is a tone, a room full of them is a texture, and that is the sampled loop's job.
    const gear = sounds.hum + sounds.choke
    const room = Math.min(1, gear * 0.05)
    this.bank.drive(sounds)
    this.bank.loop('hum-loop', Math.min(0.24, sounds.hum * 0.02), { rate: 0.98 + 0.02 * Math.min(1, sounds.hum) })
    this.bank.loop('choke-loop', Math.min(0.26, sounds.choke * 0.022), { rate: 0.99 + 0.015 * Math.min(1, sounds.choke) })
    // The building gets quieter as the gear fills it with sound, so the mix never gets louder than
    // the room it is in.
    this.bank.loop('room-loop', (night ? 0.05 : 0.075) * (1 - Math.min(0.6, room)))
    if (sounds.click > 0) this.bank.play('starter-click', { gain: Math.min(0.75, 0.4 * sounds.click), near: 0, min: 0.05 })
    if (sounds.glow > 0)
      this.bank.loop('starter-glow', Math.min(0.22, 0.1 * sounds.glow), { rate: 0.96 + 0.06 * sounds.glow })
    else this.bank.loop('starter-glow', 0)
    if (sounds.spark > 0) this.bank.play('sputter', { gain: Math.min(0.7, 0.3 * sounds.spark), near: 0, min: 0.22, rate: 0.9 + 0.2 * sounds.spark })
    if (sounds.strike > 0) this.bank.play('strike', { gain: Math.min(0.8, 0.36 * sounds.strike), near: 0, min: 0.09 })
    if (sounds.fail > 0) this.bank.play('flash', { gain: Math.min(0.6, 0.3 * sounds.fail), near: 0, min: 0.12 })
    if (sounds.flicker > 0) this.bank.loop('flicker', Math.min(0.14, 0.08 * sounds.flicker))
    else this.bank.loop('flicker', 0)
  }
  /**
   * A new build has installed itself and is waiting to take over.
   *
   * The worker deliberately does not activate on its own: swapping the cached shell mid-session
   * would reload the app under a player who is halfway through wiring a circuit. The HUD shows a
   * quiet offer instead, and `applyUpdate` is what the player's click runs.
   */
  updateReady = false
  applyUpdate?: () => void
  offerUpdate(apply: () => void) {
    this.applyUpdate = () => {
      this.updateReady = false
      apply()
      // The new worker claims the page on activation; a reload is what actually runs its shell.
      window.setTimeout(() => window.location.reload(), 120)
    }
    this.updateReady = true
    this.notify()
  }
  say(message: string) {
    clearTimeout(this.timer)
    this.toast = message
    this.notify()
    this.timer = window.setTimeout(() => {
      this.toast = ''
      this.notify()
    }, 2250)
  }
  aim(hit: Hit) {
    const old = this.target
    this.target = hit
    if (
      old?.object !== hit.object ||
      old?.link !== hit.link ||
      old?.piece !== hit.piece ||
      old?.channel !== hit.channel
    )
      this.notify()
  }
  clearKeys() {
    this.keys.clear()
    this.steps.clear()
    this.joystick = [0, 0]
    this.jump = false
    this.zoom = false
  }
  show(p: Panel) {
    if (p) {
      this.clearKeys()
      this.toast = ''
      if (document.pointerLockElement) document.exitPointerLock()
    }
    this.panel = p
    this.notify()
  }
  save(explicit = false) {
    const w = this.w
    w.updated = Date.now()
    this.saves = [
      { id: w.id, name: w.name, template: w.template, updated: w.updated },
      ...this.saves.filter((s) => s.id !== w.id),
    ]
    try {
      localStorage.setItem(saveKey + w.id, JSON.stringify(w))
      localStorage.setItem('lumen-current', JSON.stringify(w.id))
      localStorage.setItem('lumen-index', JSON.stringify(this.saves))
      localStorage.setItem('lumen-settings', JSON.stringify(this.settings))
      if (explicit) {
        this.say('World saved on this device')
        this.sound(true, true)
      }
    } catch {
      this.say('Storage unavailable. Export a copy in Worlds.')
    }
  }
  queueSave() {
    if (!this.queued) {
      this.queued = true
      window.setTimeout(() => {
        this.queued = false
        this.save()
      }, 650)
    }
  }
  loadWorld(world: World) {
    this.save()
    // Same repair as startup: a world can be loaded from disk, from a file, or from a save written
    // by an older build, and any of those can name a part this build no longer has.
    const repaired = sanitizeWorld(world)
    world = repaired.world
    if (repaired.dropped) this.say(`Repaired ${repaired.dropped} part${repaired.dropped === 1 ? '' : 's'} this build no longer has`)
    this.w = world
    this.history = []
    this.resetTemporary()
    this.comparison = null
    this.focus = null
    this.show(null)
    this.changed()
    this.save()
    this.say(world.name)
  }
  openSave(id: string) {
    if (id === this.w.id) {
      this.show(null)
      return
    }
    const w = load<World | null>(saveKey + id, null)
    if (w) this.loadWorld(w)
    else this.say('Save unavailable')
  }
  resetPlayer() {
    Object.assign(this.w.player, spawn(this.w.template))
    this.show(null)
    this.say('Returned to entrance')
  }
  removeSave(id: string) {
    if (id === this.w.id) return
    this.saves = this.saves.filter((s) => s.id !== id)
    localStorage.removeItem(saveKey + id)
    this.save()
    this.notify()
  }
  mark() {
    this.history.push(JSON.stringify(this.w))
    if (this.history.length > 32) this.history.shift()
  }
  undo() {
    if (this.route && this.route.points.length) {
      this.route.points.pop()
      this.route.ties?.pop()
      this.notify()
      return
    }
    const last = this.history.pop()
    if (last) {
      const player = this.w.player
      this.w = JSON.parse(last)
      this.w.player = player
      this.resetTemporary()
      this.show(null)
      this.changed()
      this.say('Last action undone')
    } else this.say('Nothing to undo')
  }
  changed() {
    this.circuit = solve(this.w)
    this.revision++
    this.queueSave()
    this.notify()
  }
  private resetTemporary() {
    this.tool = newPose()
    this.positioning = false
    this.target = undefined
    this.transform = undefined
    this.route = undefined
    this.editPoint = undefined
    this.selectedLink = undefined
  }
  cancel() {
    if (this.panel === 'inspect' && this.prev) {
      this.show(this.prev)
      this.prev = null
      return
    }
    if (this.panel) {
      this.show(null)
      return
    }
    if (this.positioning || this.route || this.editPoint) {
      this.resetTemporary()
      this.notify()
      return
    }
    if (this.held) {
      this.store()
      return
    }
    this.show('settings')
  }
  private stashHeld() {
    if (!this.held) return
    this.w.stash.push(this.held)
    this.w.held = null
  }
  store() {
    if (this.positioning || this.route || this.editPoint) {
      this.resetTemporary()
      this.notify()
      return
    }
    if (!this.held) {
      this.grab()
      return
    }
    this.mark()
    this.stashHeld()
    this.changed()
    this.bank.play('drop', { gain: 0.45, near: 0 })
    this.say('Stored in inventory')
  }
  splitHeldPart(e: Part, p: Part, pickUp: boolean) {
    if (!e.parts.includes(p)) return
    this.mark()
    detachPart(e, p)
    if (pickUp) {
      this.stashHeld()
      this.w.held = p
    } else this.w.stash.push(p)
    this.resetTemporary()
    this.show(null)
    this.changed()
    this.sound()
  }
  equip(p: string | Part) {
    const e = typeof p === 'string' ? part(p) : p
    if (this.held?.id === e.id) {
      this.show(null)
      return
    }
    this.mark()
    this.stashHeld()
    this.w.stash = this.w.stash.filter((q) => q.id !== e.id)
    this.w.held = e
    this.resetTemporary()
    this.show(null)
    this.sound(true, true)
    this.changed()
  }
  grab(e = this.target?.object, sub?: Part) {
    if (!e) {
      if (this.target?.link) {
        this.manageLink(this.target.link)
        return
      }
      this.say('Aim at an object to pick it up')
      return
    }
    if (!this.w.objects.includes(e)) return
    this.mark()
    this.stashHeld()
    this.resetTemporary()
    if (sub && e.parts.includes(sub)) detachPart(e, sub)
    else this.w.objects = this.w.objects.filter((o) => o !== e)
    this.w.held = sub || e
    this.show(null)
    this.bank.play('pickup', { gain: 0.7, near: 0, rate: 0.9 + Math.random() * 0.1 })
    this.changed()
    this.say(`Picked up ${specs[this.held!.sku].name}`)
  }
  dismantle(e: Part, sub?: Part) {
    this.mark()
    if (sub && e.parts.includes(sub)) detachPart(e, sub)
    else this.w.objects = this.w.objects.filter((o) => o !== e)
    this.w.stash.push(sub || e)
    this.show(null)
    this.sound(false, true)
    this.changed()
    this.say('Removed to inventory')
  }
  inspect(e = this.held || this.target?.object, source?: Session['inspectedFrom'], owner?: Part) {
    if (!e) {
      if (this.target?.link) this.manageLink(this.target.link)
      else this.say('Aim at a part or pick one from inventory')
      return
    }
    this.focus = e
    this.owner = owner || null
    this.inspectedFrom = source || (this.w.held === e ? 'carried' : 'world')
    if (this.panel !== 'inspect') this.prev = this.panel
    this.show('inspect')
  }
  examine(hit: Hit) {
    if (hit.link) {
      this.manageLink(hit.link)
      return
    }
    if (hit.object) {
      if (isControl(hit.object)) this.operate(hit)
      else if (hit.piece) this.inspect(hit.piece, 'world', hit.object)
      else this.inspect(hit.object, 'world')
    }
  }
  operate(hit: Hit, delta?: number) {
    const e = hit.object
    if (!e || !isControl(e)) return
    if (e.fault) {
      this.say('Control fault. Inspect to diagnose.')
      return
    }
    const s = specs[e.sku],
      c = Math.min(e.channels.length - 1, hit.channel)
    if (s.kind === 'dimmer') {
      this.operated = e
      this.opChannel = c
      if (delta === undefined) {
        this.mark()
        this.show('controls')
      } else {
        this.turn(delta > 0)
        this.brightness((e.channels.length > 1 ? e.channels[c] : e.level) + delta)
      }
      return
    }
    this.mark()
    e.channels[c] = e.channels[c] ? 0 : 1
    this.sound(!!e.channels[c])
    this.changed()
    this.say(
      `${e.name || s.name}${e.channels.length > 1 ? ' ' + (c + 1) : ''} ${e.channels[c] ? 'on' : 'off'}${s.kind === 'switch' && !this.circuit.feeds.has(e.id) ? ' / No power' : ''}`,
    )
  }
  brightness(value: number) {
    const e = this.operated
    if (!e) return
    const level = Math.min(1, Math.max(0, value))
    if (e.channels.length === 1) {
      e.level = level
      e.channels[0] = level ? 1 : 0
    } else e.channels[this.opChannel] = level
    this.changed()
  }
  get canFit() {
    const e = this.target?.object,
      s = this.spec
    return !!(e && s && specs[e.sku].kind === 'fixture' && isInsert(s) && !this.tool.free)
  }
  beginPosition() {
    if (!this.spec || isRoute(this.spec)) return
    this.positioning = true
    this.notify()
  }
  rotate(axis = 2, dir = 1) {
    if (!this.spec || isRoute(this.spec)) return
    if (!this.positioning) this.beginPosition()
    this.tool.spin[axis] = (this.tool.spin[axis] + (this.tool.fine ? 2.5 : 15) * dir + 360) % 360
    this.notify()
  }
  nudge(axis: number, direction: number) {
    if (this.tool.free && axis === 2)
      this.tool.distance = Math.max(0.25, Math.min(35, this.tool.distance - direction * (this.tool.fine ? 0.01 : 0.15)))
    else this.tool.offset[axis] += direction * (this.tool.fine ? 0.001 : 0.025)
    this.notify()
  }
  fitPart(target: Part, p: Part, slot?: number) {
    const res = fit(target, specs[p.sku], slot)
    if (res.error) {
      this.say(res.error)
      return
    }
    this.mark()
    insert(target, p, res.slot)
    this.w.held = null
    this.resetTemporary()
    this.fitted()
    this.changed()
    // Warn about a part that does not suit the fixture, but never refuse to fit it. Judge the
    // combination directly: the circuit's own run reports missing gear while the rest is absent,
    // which would hide the mismatch the player just created.
    const s = specs[p.sku]
    const verdict =
      s.kind === 'tube' || isBallast(s) || isStarter(s)
        ? judge(
            specs[target.sku],
            ballastAt(target, res.slot) && specs[ballastAt(target, res.slot)!.sku],
            bySlot(target, 'tube', res.slot) && specs[bySlot(target, 'tube', res.slot)!.sku],
            starterAt(target, res.slot) && specs[starterAt(target, res.slot)!.sku],
          )
        : undefined
    this.circuit = solve(this.w)
    this.say(
      verdict && verdict.fit !== 'good'
        ? `${s.name} fitted / ${verdict.why}`
        : `${s.name} fitted to ${specs[target.sku].name}`,
    )
  }
  primary(hit = this.target) {
    if (!hit || this.paused) return
    this.target = hit
    const o = hit.object,
      held = this.held,
      s = this.spec
    if (this.editPoint) {
      const l = this.w.links.find((c) => c.id === this.editPoint?.id)
      if (l) {
        this.mark()
        l.points[this.editPoint.i] = anchor(hit, specs[l.sku].width! * 0.5)
        if (l.ties) l.ties[this.editPoint.i] = null
      }
      this.resetTemporary()
      this.changed()
      this.say('Anchor moved')
      return
    }
    if (!held || !s) {
      if (o && isControl(o)) {
        this.operate(hit)
        return
      }
      if (hit.link) {
        this.manageLink(hit.link)
        return
      }
      if (o) this.inspect(o)
      else this.show('inventory')
      return
    }
    if (isRoute(s)) {
      this.routeClick(hit)
      return
    }
    if (!this.positioning && o && isControl(o)) {
      this.operate(hit)
      return
    }
    if (o && this.canFit) {
      this.fitPart(o, held, closestLane(o, hit.p))
      return
    }
    if (!this.positioning) {
      this.beginPosition()
      return
    }
    if (!this.transform) return
    this.mark()
    Object.assign(held, this.transform)
    this.w.objects.push(held)
    if (hit.link && isGuide(held) && !hit.link.ties?.includes(held.id)) guideCable(this.w, hit.link, held)
    this.w.held = null
    this.resetTemporary()
    this.changed()
    this.bank.play('drop', { gain: 0.5, near: 0, rate: 1.02 })
    this.say(`${s.name} placed`)
  }
  routeClick(hit: Hit) {
    const s = this.spec!,
      o = hit.object
    const node = o && isNode(specs[o.sku]) && s.kind === 'wire' ? o : null
    const l = (this.route ??= { id: this.held!.id, sku: s.sku, points: [], ac: hit.channel, bc: 0 })
    if (node && !l.a && !l.points.length) l.a = node.id
    else if (node && l.a !== node.id) {
      l.b = node.id
      l.bc = hit.channel
      this.finish()
      return
    } else if (o && isGuide(o)) {
      putPoint(l, guidePosition(o), o.id)
      this.say('Cable secured to ' + specs[o.sku].name)
    } else if (hit.link && specs[hit.link.sku].kind === 'conduit' && s.kind === 'wire') {
      const points = route(this.w, hit.link),
        start = route(this.w, l).at(-1) || hit.p
      const order = points.map((_, i) => i)
      const dist = (p: Vec) => Math.hypot(...p.map((v, i) => v - start[i]))
      if (dist(points[0]) > dist(points.at(-1)!)) order.reverse()
      for (const i of order) putPoint(l, points[i], hit.link.id + ':' + i)
      this.say('Cable routed through ' + specs[hit.link.sku].name)
    } else putPoint(l, anchor(hit, s.width! * 0.5))
    this.connect()
    this.notify()
  }
  finish() {
    const l = this.route
    if (!l || l.points.length + Number(!!l.a) + Number(!!l.b) < 2) {
      this.say('Add another point to finish')
      return
    }
    this.mark()
    const editing = this.w.links.findIndex((link) => link.id === l.id)
    if (editing === -1) this.w.links.push(l)
    else this.w.links.splice(editing, 1, l)
    this.w.held = null
    this.resetTemporary()
    this.changed()
    this.fitted()
    this.say(l.a && l.b ? 'Components linked' : 'Route secured')
  }
  manageLink(l: Link) {
    this.selectedLink = l
    this.show('circuits')
  }
  startRoute(e: Part, c = 0) {
    this.equip('cable')
    this.route = { id: this.held!.id, sku: 'cable', points: [], a: e.id, ac: c, bc: 0 }
    this.notify()
  }
  removeLink(l: Link) {
    this.mark()
    this.w.links = this.w.links.filter((r) => r.id !== l.id)
    this.w.stash.push(part(l.sku))
    this.selectedLink = undefined
    this.changed()
  }
  reroute(l: Link) {
    this.mark()
    this.stashHeld()
    this.w.held = part(l.sku)
    this.resetTemporary()
    this.route = { ...l, b: undefined, ties: undefined, points: l.a ? [] : l.points.slice(0, 1) }
    this.show(null)
    this.changed()
  }
  movePoint(l: Link, i: number) {
    this.resetTemporary()
    this.editPoint = { id: l.id, i }
    this.show(null)
    this.say('Select a new anchor point')
  }
  toggleTime() {
    this.w.day = !this.w.day
    this.sound(true, true)
    this.changed()
  }
  toggleCase(e: Part) {
    e.open = !e.open
    this.changed()
  }
  setFault(e: Part | Link) {
    this.mark()
    e.fault = !e.fault
    this.changed()
  }
  cycle() {
    this.test++
    this.show(null)
    // The test cuts the circuit and brings it back, so the sounds come from the lamps striking.
    this.sound(false)
    this.say('Testing connected lamps')
  }
  addMiddle(l: Link) {
    const a = this.w.objects.find((o) => o.id === l.a),
      b = this.w.objects.find((o) => o.id === l.b)
    const start = l.points.at(-1) || (a && port(a)),
      end = b && port(b)
    if (start && end) {
      this.mark()
      putPoint(l, start.map((n, i) => (n + end[i]) * 0.5) as Vec)
      this.changed()
    }
  }
}
