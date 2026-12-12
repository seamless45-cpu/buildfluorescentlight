import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isBuilding, isRoute, part, shortcuts, specs, type Part, type Vec } from '../game/catalog'
import { isPhysical, Session } from '../game/session'
import { anchor, pose, type Hit } from '../game/tools'
import { route, type Link } from '../game/world'
import { dust, outside } from './buildings'
import { Finish } from './finish'
import { Illumination, makeLight, type FixtureLight } from './lighting'
import { cable, model, type LampRig } from './models'
import { Movement } from './movement'
import { linkProbes } from './shading'
import { disposeModel, envMap, maps } from './solids'

type Representation = { key: string; root: T.Group; light?: FixtureLight; o: Part; link?: Link; bounds: T.Box3 }
const zero = new T.Vector2(0, 0)
const walkKeys = ['KeyA', 'KeyD', 'KeyW', 'KeyS']

export class Viewport {
  renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(64, 1, 0.019, 116)
  private lights: Illumination
  private environment: T.WebGLRenderTarget
  private sky = outside()
  private motes = dust()
  private rendered = new Map<string, Representation>()
  private movement: Movement
  private finish: Finish
  private lastRevision = -1
  private ghost?: T.Group
  private preview?: T.Group
  private ghostKey = ''
  private raycaster = new T.Raycaster()
  private frame = 0
  private last = 0
  private lastMotion = 0
  private lastVersion = -1
  private controller = new AbortController()
  private cursor = new T.Vector2()
  private drag?: { id: number; x: number; y: number; button: number; moved: boolean }
  private size = ''
  private worldId = ''
  private pointer = false
  private shadow = true
  private software = false
  private lastDraw = ''
  private updated = 0
  private textureVersion = 0
  private motionUntil = 0
  private refresh = true
  private firstTime = 0
  private aimed = 0
  // Static world geometry merged per material. The originals stay for picking only.
  private merged?: T.Group
  private stale = false
  // Adaptive resolution.
  private auto = 1
  private pace = 16
  private scaled = 0
  private cap = 1
  private capUntil = 0
  private wasQuick = false

  constructor(
    private canvas: HTMLCanvasElement,
    public game: Session,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
    const gl = this.renderer.getContext(),
      debug = gl.getExtension('WEBGL_debug_renderer_info')
    this.software = !!debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
    this.finish = new Finish(this.renderer, this.software)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.toneMapping = T.CustomToneMapping
    this.scene.background = new T.Color('#c6d6e1')
    this.scene.fog = new T.FogExp2('#afc3d3', 0.017)
    this.environment = envMap(this.renderer)
    this.scene.environment = this.environment.texture
    this.scene.add(this.sky, this.motes)
    this.lights = new Illumination(this.scene, game, !this.software)
    this.movement = new Movement(game, this.camera)
    this.events()
    this.sync()
    this.render(performance.now())
  }

  private resize(moving = false) {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    const maxPixels = this.software && moving ? 168000 : 2150000
    const dpr =
      Math.min(window.devicePixelRatio, 1.65, Math.sqrt(maxPixels / Math.max(w * h, 1))) *
      this.game.settings.quality *
      this.auto
    const size = [w, h, dpr].join()
    if (this.size === size || w === 0 || h === 0) return
    this.size = size
    this.renderer.setDrawingBufferSize(w, h, dpr)
    this.refresh = true
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
  /** Trade resolution for frame rate when the GPU cannot keep up, and recover it when it can. */
  private tune(time: number, ms: number) {
    this.pace += (ms - this.pace) * 0.06
    if (time - this.scaled < 1200) return
    if (this.pace > 25 && this.auto > 0.5) {
      this.cap = this.auto * 0.93
      this.capUntil = time + 45000
      this.auto = Math.max(0.5, this.auto * 0.82)
      this.scaled = time
      this.pace = 17
    } else if (this.pace < 18.5 && time - this.scaled > 5000) {
      const limit = time > this.capUntil ? 1 : this.cap
      if (this.auto < limit) {
        this.auto = Math.min(limit, this.auto * 1.1)
        this.scaled = time
      }
    }
  }

  private merge() {
    if (this.merged) {
      this.merged.traverse((o) => {
        if (o instanceof T.Mesh) o.geometry.dispose()
      })
      this.merged.removeFromParent()
    }
    const sets = new Map<string, { mat: T.Material; cast: boolean; meshes: T.Mesh[] }>()
    for (const v of this.rendered.values()) {
      if (v.link || !isBuilding(specs[v.o.sku])) continue
      v.root.traverse((o) => {
        if (!(o instanceof T.Mesh) || o.material.transparent || o.userData.decor) return
        const id = o.material.uuid + (o.castShadow ? 'c' : '')
        let set = sets.get(id)
        if (!set) sets.set(id, (set = { mat: o.material, cast: o.castShadow, meshes: [] }))
        set.meshes.push(o)
      })
    }
    const group = (this.merged = new T.Group())
    for (const { mat, cast, meshes } of sets.values()) {
      const parts = meshes.map((m) => {
        const shape = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
        return shape.applyMatrix4(m.matrixWorld)
      })
      const shape = parts.length ? mergeGeometries(parts, false) : null
      for (const p of parts) p.dispose()
      for (const m of meshes) m.visible = !shape
      if (!shape) continue
      const mesh = new T.Mesh(shape, mat)
      mesh.castShadow = cast
      mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
      group.add(mesh)
    }
    this.scene.add(group)
  }

  private sync() {
    const { w, revision } = this.game
    if (revision === this.lastRevision) return
    const active = new Set<string>()
    let rebuilt = false
    if (this.worldId !== w.id) {
      this.movement.velocity.setScalar(0)
      this.movement.vertical = 0
      this.worldId = w.id
      this.pointer = false
      this.cursor.copy(zero)
    }
    const ensure = (o: Part, link?: Link) => {
      const points = link ? route(w, link) : undefined,
        s = specs[o.sku]
      const key = JSON.stringify(points || o, (key, value) => (key === 'age' ? Math.floor(value * 20) : value))
      if (points && points.length < 2) return
      active.add(o.id)
      const old = this.rendered.get(o.id)
      if (old && old.key === key && (link ? old.link === link : old.o === o)) return
      rebuilt = true
      if (old) disposeModel(old.root)
      const rigs: LampRig[] = []
      const root = points
        ? cable(s, points, false, link)
        : model(o, o.open ? 'open' : 'assembled', s.kind !== 'fixture' || !!o.open, rigs)
      if (!link) {
        root.position.set(...o.p)
        root.quaternion.set(...o.q)
      }
      linkProbes(root)
      root.updateMatrixWorld(true)
      this.scene.add(root)
      const bounds = new T.Box3()
      root.traverse((obj) => {
        if (obj instanceof T.Mesh && !obj.userData.decor) {
          if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox()
          bounds.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld))
        }
      })
      const light = s.kind === 'fixture' ? makeLight(o, rigs) : undefined
      if (!link && isBuilding(s)) this.stale = true
      this.rendered.set(o.id, { root, o, link, key, light, bounds })
    }
    for (const o of w.objects) ensure(o)
    for (const link of w.links) ensure({ ...part(link.sku), id: link.id }, link)
    this.movement.walls = []
    this.lights.lamps = []
    for (const [id, v] of this.rendered) {
      const o = v.o
      if (!active.has(id)) {
        if (!v.link && isBuilding(specs[o.sku])) this.stale = true
        disposeModel(v.root)
        this.rendered.delete(id)
        rebuilt = true
        continue
      }
      if (v.light) this.lights.lamps.push(v.light)
      if (!v.link && isBuilding(specs[o.sku]) && !['frame', 'doorframe', 'rack', 'services'].includes(o.sku))
        this.movement.walls.push(v)
    }
    if (this.stale) {
      this.merge()
      this.stale = false
    }
    if (rebuilt) {
      this.lights.sun.shadow.needsUpdate = true
      this.updated++
    }
    this.lastRevision = revision
    this.scene.background = new T.Color(w.day ? '#b8d0e0' : '#121d31')
    this.scene.fog!.color.set(w.day ? '#c3d3e2' : '#182133')
    this.sky.userData.sky.color.setScalar(w.day ? 1.04 : 0.037)
    this.motes.visible = w.day && w.template === 'shop'
  }

  private cast(point: T.Vector2): Hit {
    const rc = this.raycaster
    rc.setFromCamera(point, this.camera)
    rc.far = 42
    const direction = rc.ray.direction
    let hit: Hit = {
      p: rc.ray.at(3, new T.Vector3()).toArray(),
      n: [-direction.x, 0, -direction.z],
      channel: 0,
      distance: 42,
    }
    const current = this.game.spec
    for (const v of this.rendered.values()) {
      if (
        v.link &&
        (this.game.editPoint ||
          (current && isRoute(current) && !(current.kind === 'wire' && specs[v.link.sku].kind === 'conduit')))
      )
        continue
      if (!rc.ray.intersectsBox(v.bounds)) continue
      const items = rc.intersectObject(v.root, true)
      const first = items.find((q) => !q.object.userData.decor && q.face)
      if (!first || first.distance >= hit.distance) continue
      let node: T.Object3D | null = first.object
      let piece: Part | undefined,
        channel = 0
      while (node && node !== v.root) {
        if (node.userData.piece) piece = v.o.parts.find((p) => p.id === node!.userData.piece)
        if (node.userData.channel !== undefined) channel = node.userData.channel
        node = node.parent
      }
      const n = first.face!.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(first.object.matrixWorld))
      if (n.dot(direction) > 0) n.negate()
      hit = {
        object: v.link ? undefined : v.o,
        piece,
        link: v.link,
        p: first.point.toArray(),
        distance: first.distance,
        n: n.toArray(),
        channel,
      }
      rc.far = hit.distance
    }
    return hit
  }
  private clearGhost() {
    if (this.ghost) {
      disposeModel(this.ghost)
      this.ghost = undefined
    }
    this.ghostKey = ''
  }
  private aim(centre = false) {
    const game = this.game
    if (game.paused) return
    const pos = centre ? zero : this.pointer ? this.cursor : zero
    const hit = this.cast(pos)
    game.aim(hit)
    if (this.preview) {
      disposeModel(this.preview)
      this.preview = undefined
    }
    const held = game.held
    if (held && game.positioning && !game.canFit) {
      game.transform = pose(game.tool, held, hit, this.camera.position, this.raycaster.ray.direction, game.w.player.yaw)
      const key = held.id + JSON.stringify(held.size)
      if (!this.ghost || key !== this.ghostKey) {
        this.clearGhost()
        this.ghost = model(held, 'assembled', false)
        this.ghostKey = key
        const mat = new T.MeshStandardMaterial({
          color: '#bcff8b',
          roughness: 0.39,
          emissive: '#4b7e2b',
          transparent: true,
          opacity: 0.71,
        })
        mat.userData.temporary = true
        this.ghost.traverse((m) => {
          if (m instanceof T.Mesh) {
            m.material = mat
            m.castShadow = false
            m.visible = !m.userData.decor
          }
        })
        this.scene.add(this.ghost)
      }
      this.ghost.position.set(...game.transform.p)
      this.ghost.quaternion.set(...game.transform.q)
    } else if (this.ghost) this.clearGhost()
    if (game.route) {
      const l = game.route,
        s = specs[l.sku],
        points = route(game.w, l)
      if (isPhysical(hit) && s.kind === 'wire') points.push(hit.object!.p)
      else points.push(anchor(hit, s.width! * 0.5))
      this.preview = cable(s, points, true, l)
      this.scene.add(this.preview)
    }
    if (game.editPoint) {
      const l = game.w.links.find((l) => l.id === game.editPoint!.id)
      if (l) {
        const points: Vec[] = l.points.slice()
        points[game.editPoint.i] = anchor(hit, specs[l.sku].width! * 0.5)
        const ties = l.ties?.slice()
        if (ties) ties[game.editPoint.i] = null
        this.preview = cable(specs[l.sku], route(game.w, { ...l, points, ties }), true, l)
        this.scene.add(this.preview)
      }
    }
  }

  private render = (time: number) => {
    this.frame = requestAnimationFrame(this.render)
    const game = this.game
    if (document.hidden) return
    if (!this.firstTime) this.firstTime = time
    if (!game.ready && maps.pending && time - this.firstTime < 8000) return
    const eye = game.keys.has('KeyC') || game.keys.has('ControlLeft') || game.crouch ? 0.96 : 1.63
    const moving =
      game.keys.size > 0 ||
      game.steps.size > 0 ||
      !!game.joystick[0] ||
      !!game.joystick[1] ||
      game.jump ||
      Math.abs(eye - this.movement.eye) > 0.008 ||
      !this.movement.grounded ||
      this.movement.velocity.lengthSq() > 0.002
    const dirty =
      game.version !== this.lastVersion || this.textureVersion !== maps.version || this.lastRevision !== game.revision
    if (moving || this.lastMotion > this.last || (game.panel === 'controls' && dirty)) this.motionUntil = time + 340
    const flashing = this.lights.busy
    const quick = time < this.motionUntil || flashing
    if (game.ready && game.paused && game.panel !== 'controls') {
      game.ambience(0, 0)
      return
    }
    this.resize(quick)
    if (!this.refresh && !dirty && !quick) {
      if (this.software && time - this.last < (game.settings.speed > 1 ? 380 : 5000)) return
      if (time - this.last < (this.lights.drift ? 33 : 61)) return
    }
    this.textureVersion = maps.version
    this.refresh = false
    const elapsed = Math.max(0, (time - this.last) / 1000),
      dt = Math.min(0.16, elapsed)
    // Only consecutive full-rate frames say anything about GPU load. Idle frames are paced on purpose.
    if (!this.software && quick && this.wasQuick && game.ready) this.tune(time, Math.min(120, elapsed * 1000))
    this.wasQuick = quick
    this.last = time
    this.sync()
    if (this.shadow !== game.settings.shadows) {
      this.shadow = game.settings.shadows
      this.lights.sun.castShadow = this.shadow
      this.lights.sun.shadow.needsUpdate = true
    }
    this.movement.update(dt)
    if (this.movement.walk) {
      this.pointer = false
      this.lastMotion = time
    }
    if (maps.pending && time - this.firstTime < 8000) return
    // Picking is the main per-frame CPU cost, so it runs at 30 Hz unless something is being placed.
    if (dirty || game.positioning || game.route || game.editPoint || time - this.aimed > 30) {
      this.aim()
      this.aimed = time
    }
    this.motes.position.set(Math.sin(time * 0.000069) * 0.51, Math.cos(time * 0.00013) * 0.19, 0)
    this.lights.update(time / 1000, this.camera, Math.min(5, elapsed))
    this.renderer.toneMappingExposure = this.lights.exposure
    game.ambience(this.lights.hum, this.lights.clicks)
    this.lastVersion = game.version
    if (this.software) {
      const key = [
        this.updated,
        game.w.day,
        this.size,
        this.textureVersion,
        this.shadow,
        this.camera.fov,
        this.lights.exposure.toFixed(2),
        ...this.camera.matrixWorld.elements.map((n) => n.toFixed(5)),
        this.ghostKey,
        game.positioning ? JSON.stringify(game.transform) : '',
        ...this.lights.lamps.map((l) => l.power.toFixed(1)),
      ].join()
      if (!flashing && !this.preview && !game.route && key === this.lastDraw) return
      this.lastDraw = this.preview ? '' : key
    }
    // The contact-shading pass is the first thing to go on a GPU that is already struggling.
    const post = game.settings.quality >= 0.79 && this.auto > 0.62 && !(this.software && quick)
    if (post) this.finish.draw(this.renderer, this.scene, this.camera)
    else this.renderer.render(this.scene, this.camera)
    if (!game.ready) {
      game.ready = true
      game.notify()
    }
  }

  private events() {
    const canvas = this.canvas,
      game = this.game,
      opts = { signal: this.controller.signal }
    const dirty = () => {
      this.lastMotion = performance.now()
      this.refresh = true
    }
    const setCursor = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      this.cursor.set(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2)
    }
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts)
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (game.paused || this.drag) return
        canvas.focus({ preventScroll: true })
        if (!game.locked) canvas.setPointerCapture(e.pointerId)
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, button: e.button }
      },
      opts,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (game.paused) return
        if (game.locked) {
          dirty()
          this.movement.look(e.movementX, e.movementY)
          this.pointer = false
          return
        }
        if (this.drag?.id === e.pointerId) {
          dirty()
          const d = this.drag,
            dx = e.clientX - d.x,
            dy = e.clientY - d.y
          if (!d.moved && Math.hypot(dx, dy) < 4) return
          this.movement.look(dx, dy)
          d.x = e.clientX
          d.y = e.clientY
          d.moved = true
          this.pointer = false
        } else if (e.pointerType === 'mouse' && (game.positioning || game.route || game.editPoint)) {
          setCursor(e)
          this.pointer = true
          dirty()
        }
      },
      opts,
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        const d = this.drag
        if (!d || d.id !== e.pointerId) return
        this.drag = undefined
        if (d.moved || game.paused) return
        this.pointer = !game.locked
        setCursor(e)
        this.aim()
        if (d.button === 2) {
          if (game.target) game.examine(game.target)
        } else game.primary()
        if (!game.positioning && !game.route && !game.editPoint) this.pointer = false
      },
      opts,
    )
    canvas.addEventListener(
      'pointercancel',
      () => {
        this.drag = undefined
      },
      opts,
    )
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (game.paused) return
        dirty()
        const n = Math.sign(e.deltaY)
        if (game.positioning) game.nudge(2, -n)
        else if (game.target?.object && specs[game.target.object.sku].kind === 'dimmer')
          game.operate(game.target, -n * 0.05)
        else {
          game.zoom = n < 0
          game.notify()
        }
      },
      { ...opts, passive: false },
    )
    document.addEventListener(
      'pointerlockchange',
      () => {
        game.locked = document.pointerLockElement === canvas
        this.pointer = false
        game.notify()
      },
      opts,
    )
    window.addEventListener('keydown', this.keydown, opts)
    window.addEventListener(
      'keyup',
      (e) => {
        game.keys.delete(e.code)
        if (e.code === 'KeyZ') game.zoom = false
      },
      opts,
    )
    window.addEventListener(
      'blur',
      () => {
        game.clearKeys()
        this.drag = undefined
      },
      opts,
    )
    window.addEventListener('pagehide', () => game.save(), opts)
    window.addEventListener('resize', dirty, opts)
    const timer = window.setInterval(() => game.save(), 9000)
    this.controller.signal.addEventListener('abort', () => clearInterval(timer))
  }

  private keydown = (e: KeyboardEvent) => {
    const g = this.game,
      k = e.code
    if (k === 'Escape') {
      e.preventDefault()
      g.cancel()
      return
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    if (k === 'Tab' || k === 'Space' || k.startsWith('Arrow')) e.preventDefault()
    if (k === 'Tab' || k === 'KeyI') {
      if (!e.repeat) g.show(g.panel === 'inventory' ? null : 'inventory')
      return
    }
    if (g.panel) {
      if (
        (k === 'KeyF' && g.panel === 'inspect') ||
        (k === 'KeyH' && g.panel === 'help') ||
        (k === 'KeyP' && g.panel === 'circuits')
      )
        g.cancel()
      return
    }
    if ([...walkKeys, 'Space', 'KeyC', 'KeyZ'].includes(k) || g.positioning) this.lastMotion = performance.now()
    if (e.ctrlKey || e.metaKey) {
      if (k === 'KeyZ') {
        e.preventDefault()
        g.undo()
        return
      }
      if (k === 'KeyS') {
        e.preventDefault()
        g.save(true)
        return
      }
    }
    g.keys.add(k)
    if (walkKeys.includes(k)) g.steps.add(k)
    if (e.repeat && !k.startsWith('Arrow') && !['KeyR', 'KeyX', 'KeyY', 'KeyZ'].includes(k)) return
    if (k === 'Space') g.jump = true
    if (k === 'KeyZ' && !g.positioning) g.zoom = true
    if (k === 'KeyE' || k === 'Enter') {
      if (k === 'Enter' && g.route) g.finish()
      else {
        this.pointer = false
        this.aim(true)
        g.primary()
      }
    }
    if (k === 'KeyG') g.grab(g.target?.object, g.target?.object?.open ? g.target?.piece : undefined)
    if (k === 'KeyF') g.inspect()
    if (k === 'KeyQ') g.store()
    if (k === 'KeyH' || k === 'Slash') g.show('help')
    if (k === 'KeyP') g.show('circuits')
    if (k === 'KeyN') g.toggleTime()
    if (k === 'KeyL') {
      if (g.locked) document.exitPointerLock()
      else this.canvas.requestPointerLock?.()?.catch(() => g.say('Drag to look in this browser'))
    }
    if (k === 'KeyO' && g.target?.object && specs[g.target.object.sku].internal) g.toggleCase(g.target.object)
    if (k === 'KeyR' || k === 'KeyX' || k === 'KeyY' || (k === 'KeyZ' && g.positioning))
      g.rotate(k === 'KeyX' ? 0 : k === 'KeyY' ? 1 : 2, e.shiftKey ? -1 : 1)
    if (g.positioning) {
      if (k === 'KeyV') g.tool.free = !g.tool.free
      if (k === 'KeyT') g.tool.snap = !g.tool.snap
      if (k === 'KeyB') g.tool.fine = !g.tool.fine
      if (k === 'ArrowLeft' || k === 'ArrowRight') g.nudge(0, k === 'ArrowLeft' ? -1 : 1)
      if (k === 'ArrowUp' || k === 'ArrowDown') g.nudge(1, k === 'ArrowUp' ? 1 : -1)
      g.notify()
    }
    const index = Number(k.replace('Digit', '')) - 1
    if (shortcuts[index]) {
      if (g.held?.sku === shortcuts[index]) g.store()
      else g.equip(shortcuts[index])
    }
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.controller.abort()
    this.clearGhost()
    this.finish.dispose()
    this.environment.dispose()
    this.lights.dispose()
    this.renderer.dispose()
  }
}
