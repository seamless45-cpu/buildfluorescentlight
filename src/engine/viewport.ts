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
import type { Ambience } from '../game/audio'
import { disposeModel, envMap, maps, setAnisotropy } from './solids'

type Representation = { key: string; root: T.Group; light?: FixtureLight; o: Part; link?: Link; bounds: T.Box3 }
const zero = new T.Vector2(0, 0)
// A quiet ambience for paused panels, where the workshop is still running behind the glass.
const silent: Ambience = {
  hum: 0,
  choke: 0,
  click: 0,
  glow: 0,
  spark: 0,
  strike: 0,
  fail: 0,
  flicker: 0,
  electronic: false,
}
const walkKeys = ['KeyA', 'KeyD', 'KeyW', 'KeyS']

export class Viewport {
  renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(64, 1, 0.019, 116)
  private lights: Illumination
  private environment: T.WebGLRenderTarget
  private sky = outside()
  private motes = dust()
  /** When the dust was last repainted, so a still room still drifts at a visible rate. */
  private dusted = 0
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
  /** Last known value of `settings.shadows`, so a change is caught once and the key stays stable. */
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
  /** Batch slots by material, so new geometry can be added without rebuilding the room. */
  private slots = new Map<string | T.Material, { mesh: T.Mesh; capacity: number; parts: T.BufferGeometry[] }>()
  private stale = false
  // Adaptive resolution.
  private auto = 1
  private pace = 16
  private scaled = 0
  private cap = 1
  private capUntil = 0
  private painted = false
  private renderCost = 0
  // The last time the dust was allowed to move, and the last time it forced a repaint.
  /** Short grace window in which the last known busy state still forces full-rate frames. */
  private busyUntil = 0
  /** Set when geometry changed and the sun's shadow map needs one settled rebuild. */
  private shadowDue = false
  /** Last frame that reached the render body, whether or not it painted. */
  private seen = 0
  /** Shader programs for the first picture have been built (behind the boot screen). */
  private compiled = false

  constructor(
    private canvas: HTMLCanvasElement,
    public game: Session,
  ) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
    const gl = this.renderer.getContext(),
      debug = gl.getExtension('WEBGL_debug_renderer_info')
    this.software = !!debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
    // Surface maps get the strongest filtering the device offers: grazing floors and walls are
    // where crawling shimmer survives even a perfectly multisampled frame.
    setAnisotropy(this.renderer.capabilities.getMaxAnisotropy())
    this.finish = new Finish(this.renderer, this.software)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.toneMapping = T.CustomToneMapping
    this.scene.background = new T.Color('#c6d6e1')
    this.scene.fog = new T.FogExp2('#afc3d3', 0.017)
    this.environment = envMap(this.renderer)
    this.scene.environment = this.environment.texture
    this.scene.add(this.sky, this.motes)
    this.lights = new Illumination(this.scene, game, !this.software, this.software ? 4 : 6)
    this.movement = new Movement(game, this.camera)
    // Test hook: `__tune` is injected by the QA harness before the app boots.
    ;(globalThis as { __tune?: (v: Viewport) => void }).__tune?.(this)
    this.events()
    this.sync()
    // Compile the shader programs behind the loading screen. Doing it lazily meant the first
    // frames of play each carried a second or more of driver work.
    this.prewarm()
    this.render(performance.now())
  }

  private prewarm() {
    // Decode the sound set while the loader is still up. Shader work is *not* done here: the boot
    // sequence runs on this same thread and a compile would freeze it halfway. The first frame of
    // play compiles instead, behind the boot screen.
    this.game.bank.warm()
  }

  private resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    // One resolution for every frame. This used to hand moving frames a much smaller buffer than
    // still ones, which meant the drawing buffer *and* the multisampled render target were thrown
    // away and rebuilt every time the player started or stopped walking: a visible hitch at exactly
    // the moment the eye notices, twice per movement. Motion is cheaper because it draws fewer
    // post-process pixels, not because it changes size.
    //
    // The cap is the whole display (retina included) up to a sane ceiling. At 1.8 megapixels a
    // 1080p window was rendered at 0.93x and stretched, which is its own kind of blur and makes
    // every multisampled edge look softer than it needs to. The adaptive tuner is what protects a
    // slow machine; a fixed cap that undersamples a normal screen only protects the wrong one.
    // Software rasterisers still need a much smaller buffer to stay responsive.
    /*
     * The pixel budget, and why it is not 4.2 megapixels.
     *
     * Every one of these pixels is shaded by a `MeshStandardMaterial` with area lights and an
     * irradiance volume sample, then resolved from a 4x multisample buffer, then run through a
     * ten-sample occlusion pass. At 4.2 MP that is around seventeen million shader invocations per
     * frame, which no integrated GPU — and no phone — sustains at 60 Hz. It was the main reason the
     * game lagged on the hardware people actually use, and it is invisible in the picture because
     * the adaptive tuner then had to fight its way back down every time the player moved.
     *
     * The ceiling now matches what the shading actually costs: comfortably under 2 MP on a desktop,
     * scaled by `devicePixelRatio` only as far as that allows. Above 60 Hz on a still frame the
     * renderer is idle, so this costs nothing when nothing is happening; under motion it is the
     * difference between a smooth turn and a slideshow.
     */
    const maxPixels = this.software ? 210000 : 1900000
    // Steps of a tenth of a device pixel: the tuner's small corrections then cost nothing until
    // they add up to a whole step, instead of reallocating the target on every adjustment.
    const dpr = Math.max(
      0.6,
      Math.round(
        Math.min(window.devicePixelRatio, 1.65, Math.sqrt(maxPixels / Math.max(w * h, 1))) *
          this.game.settings.quality *
          this.auto *
          10,
      ) / 10,
    )
    const size = [w, h, dpr].join()
    if (this.size === size || w === 0 || h === 0) return
    this.size = size
    this.renderer.setDrawingBufferSize(w, h, dpr)
    this.refresh = true
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
  /**
   * Trade resolution for frame rate when the GPU cannot keep up, and recover it when it can.
   *
   * The old version multiplied its cap down with every cut, so a machine that dipped once was
   * pinned at 40% resolution for the rest of the session and the picture stayed soft: a permanent
   * downgrade from a temporary problem. The cap is now a time-limited pause, not a ratchet, and it
   * is raised again whenever the renderer proves it has headroom.
   */
  private tune(time: number, ms: number) {
    this.pace += (ms - this.pace) * 0.12
    // A single slow frame is a shader compile or a GC pause, not a verdict on the machine.
    if (time - this.scaled < 900) return
    if (this.pace > 26 && this.auto > 0.52) {
      this.auto = Math.max(0.52, this.auto * 0.8)
      // After a cut, refuse to climb back for a few seconds; then allow it again, always up to 1.
      this.cap = this.auto
      this.capUntil = time + 6000
      this.scaled = time
      this.pace = 17
    } else if (this.pace < 19 && time - this.scaled > 1800) {
      // Headroom: climb straight back towards full resolution instead of creeping by 8%.
      const limit = time > this.capUntil ? 1 : Math.max(this.cap, this.auto)
      if (this.auto < limit) {
        this.auto = Math.min(limit, this.auto + 0.12)
        this.scaled = time
      }
    }
    // Once the pause has expired the cap is lifted for good, so a passing dip cannot stick.
    if (time > this.capUntil) this.cap = 1
  }

  /**
   * Rebuild the merged static geometry for the whole workshop. Adding a single object should not
   * pay for this, so `sync` only calls it when something was removed and otherwise merges the new
   * pieces in place with `mergeOne`.
   */
  private merge() {
    this.slots.clear()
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

  /**
   * Merge a single newly built building into the static batch. This is the placement path: it costs
   * a merge of one object's meshes rather than of every building in the room.
   */
  private mergeOne(root: T.Object3D) {
    if (!this.merged) return this.merge()
    const sets = new Map<string, { mat: T.Material; cast: boolean; meshes: T.Mesh[] }>()
    root.updateWorldMatrix(true, false)
    root.traverse((o) => {
      if (!(o instanceof T.Mesh) || o.material.transparent || o.userData.decor) return
      const id = o.material.uuid + (o.castShadow ? 'c' : '')
      let set = sets.get(id)
      if (!set) sets.set(id, (set = { mat: o.material, cast: o.castShadow, meshes: [] }))
      set.meshes.push(o)
    })
    if (!sets.size) return
    // Each material has one slot in the batch. Adding to a slot rewrites only that slot's geometry
    // into a buffer with spare room, so repeated placement does not copy the whole room each time.
    for (const { mat, cast, meshes } of sets.values()) {
      const parts = meshes.map((m) => {
        const shape = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
        return shape.applyMatrix4(m.matrixWorld)
      })
      const addition = parts.length ? mergeGeometries(parts, false) : null
      for (const p of parts) p.dispose()
      if (!addition) continue
      for (const m of meshes) m.visible = false
      const slot = this.slots.get(mat) ?? this.slot(mat, cast)
      this.append(slot, addition)
      addition.dispose()
    }
  }

  /** One batch slot per material: a mesh, and a buffer with room for more geometry. */
  private slot(mat: T.Material, cast: boolean) {
    const mesh = new T.Mesh(new T.BufferGeometry(), mat)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    this.merged!.add(mesh)
    const slot = { mesh, capacity: 0, parts: [] as T.BufferGeometry[] }
    this.slots.set(mat, slot)
    return slot
  }
  private append(slot: { mesh: T.Mesh; capacity: number; parts: T.BufferGeometry[] }, addition: T.BufferGeometry) {
    slot.parts.push(addition)
    const need = slot.parts.reduce((n, g) => n + g.getAttribute('position').count, 0)
    // Grow geometrically so a room full of small parts only changes vertex count a few times.
    if (need > slot.capacity) slot.capacity = Math.max(1024, Math.ceil((need * 1.4) / 512) * 512)
    // Merge from the parts on each addition: at these sizes that is a few milliseconds, and it
    // keeps exact attribute layouts so nothing has to be interleaved or padded.
    const shape = mergeGeometries(slot.parts, false)
    if (!shape) return
    if (slot.mesh.geometry) slot.mesh.geometry.dispose()
    slot.mesh.geometry = shape
  }

  private sync() {
    const { w, revision } = this.game
    if (revision === this.lastRevision) return
    const active = new Set<string>()
    let rebuilt = false,
      removed = false
    // Buildings that were only added can be merged one at a time; a removal needs a full rebuild.
    const additions: T.Object3D[] = []
    // Only a change to solid geometry invalidates the sun's shadow map. Swapping a lamp or a tube
    // in the same place does not, and re-rendering that map is the single most expensive frame.
    let solids = false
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
      if (!link && isBuilding(s)) {
        this.stale = true
        solids = true
        additions.push(root)
      }
      this.rendered.set(o.id, { root, o, link, key, light, bounds })
    }
    for (const o of w.objects) ensure(o)
    for (const link of w.links) ensure({ ...part(link.sku), id: link.id }, link)
    this.movement.walls = []
    this.lights.lamps = []
    for (const [id, v] of this.rendered) {
      const o = v.o
      if (!active.has(id)) {
        if (!v.link && isBuilding(specs[o.sku])) {
          this.stale = true
          solids = true
          removed = true
        }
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
      // A full rebuild is only needed when something was removed from the room; otherwise each new
      // building folds into the existing batch, which keeps placement instant.
      if (removed) this.merge()
      else for (const root of additions) this.mergeOne(root)
      this.stale = false
    }
    if (rebuilt) {
      // Placing something does change the shadows under it, but rebuilding the whole map costs a
      // full second render of every caster in the room. Objects are placed rarely, so the map is
      // marked dirty and refreshed once on the next still frame rather than in the placement frame.
      if (solids) this.shadowDue = true
      this.updated++
    }
    this.lastRevision = revision
    this.scene.background = new T.Color(w.day ? '#b8d0e0' : '#121d31')
    this.scene.fog!.color.set(w.day ? '#c3d3e2' : '#182133')
    // Day and night drive the dome, the sun disc and the skyline's unlit windows together.
    this.sky.userData.sky.color.setScalar(w.day ? 1 : 0.055)
    this.sky.userData.sun.visible = w.day
    this.sky.userData.halo.visible = w.day
    this.sky.userData.shell.userData.day = w.day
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
    // Sticky for the frame: `lights.busy` is only recomputed inside `lights.update`, which the
    // throttle below can skip, so remembering it lets a running fade keep its frames.
    const flashing = this.lights.busy
    if (flashing) this.busyUntil = time + 120
    const quick = time < this.motionUntil || flashing || time < this.busyUntil
    if (game.ready && game.paused && game.panel !== 'controls') {
      game.ambience(silent, !game.w.day)
      return
    }
    this.resize()
    // Cap the frame rate of a still picture. The last *processed* frame is tracked separately from
    // the last drawn one, so an early return here can never starve the next frame: without that,
    // a still workshop on a software renderer would wait seconds for its next update.
    if (!this.refresh && !dirty && !quick) {
      const cap = this.lights.drift ? 33 : 61
      if (time - this.seen < cap) return
      // Software rasterisers only get the slow repaint for genuinely idle scenes; anything the
      // eye can notice (a switch, a lamp settling) arrives through `dirty` or `quick`.
      if (this.software && time - this.seen < (game.settings.speed > 1 ? 380 : 1200)) return
    }
    this.seen = time
    this.textureVersion = maps.version
    this.refresh = false
    const elapsed = Math.max(0, (time - this.last) / 1000),
      dt = Math.min(0.16, elapsed)
    // Frames that actually redrew the scene say something about GPU load; settling on a higher
    // resolution is measured too, so a machine that chokes on the crisper still frame backs off.
    const gap = elapsed * 1000
    const paintedBefore = this.painted
    this.last = time
    this.sync()
    // The shadow map is the most expensive single thing this renderer draws, so it is refreshed on
    // purpose rather than whenever the scene moves. `this.shadow` is the last value the switch
    // acted on: while the map is merely *due*, the flag stays as it was, or the frame would never
    // settle into an idle state.
    const wantShadow = game.settings.shadows
    if (this.shadow !== wantShadow) {
      this.shadow = wantShadow
      this.lights.sun.castShadow = wantShadow
      if (wantShadow) this.shadowDue = true
    }
    // One rebuild per settled frame, never mid-placement and never during a burst of frames.
    if (this.shadowDue && !quick) {
      this.shadowDue = false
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
    /*
     * Dust drifts on the frame clock, every frame.
     *
     * It used to be nudged a couple of times a second and the paint was forced on the same
     * schedule, so the whole cloud jumped as one rigid body — the eye reads that as a stutter, not
     * as air. The two motions are now separate: a slow whole-cloud drift, plus a per-mote sway
     * measured from each grain's resting point (set up in `dust`), so grain moves independently and
     * nothing ever snaps.
     */
    if (this.motes.visible) {
      this.motes.position.set(Math.sin(time * 0.000069) * 0.51, Math.cos(time * 0.00013) * 0.19, 0)
      // A slowly rotating cloud keeps the individual grains from settling into a fixed lattice.
      this.motes.rotation.y = Math.sin(time * 0.000021) * 0.06
      const drift = this.motes.geometry.getAttribute('drift') as T.BufferAttribute | undefined
      const rest = this.motes.geometry.getAttribute('rest') as T.BufferAttribute | undefined
      const pos = this.motes.geometry.getAttribute('position') as T.BufferAttribute
      if (drift && rest) {
        const t = time / 1000
        for (let i = 0; i < pos.count; i++) {
          const phase = drift.getX(i),
            rate = drift.getY(i)
          /*
           * Sway from the resting point, never from the previous frame. Accumulating a per-frame
           * offset looks fine for a second and then walks the whole cloud out of the room, which is
           * a bug this file has had before. Horizontal drift is a slow lissajous, vertical a little
           * bob, and the amplitude is sub-millimetre at room scale so no grain ever crosses a pixel
           * in one frame.
           */
          const sway = Math.sin(t * 0.11 * rate + phase)
          pos.setX(i, rest.getX(i) + sway * 0.00031)
          pos.setY(i, rest.getY(i) + Math.cos(t * 0.07 * rate + phase * 1.7) * 0.00042)
          pos.setZ(i, rest.getZ(i) + Math.cos(t * 0.09 * rate + phase * 0.6) * 0.00031)
        }
        pos.needsUpdate = true
      }
    }
    this.lights.update(time / 1000, this.camera, Math.min(5, elapsed), elapsed)
    this.renderer.toneMappingExposure = this.lights.exposure
    game.ambience(this.lights.sound, !game.w.day)
    this.lastVersion = game.version
    // Everything that can change the picture is folded into one key. While the key stays the same
    // the previous frame stays on screen, so a still workshop costs no GPU time at all.
    /*
     * Dust moves every frame, so the picture has to be refreshed while it is visible — but only at
     * the rate the motion can actually be seen at. Motes drift a few tenths of a millimetre a
     * second, so twelve refreshes a second is well past what the eye can resolve and a sixth of
     * what painting every frame would cost. Before, the cloud was only repainted twice a second and
     * *jumped*, which is what made it read as stutter rather than air.
     */
    const dustDue = this.motes.visible && time - this.dusted > 84
    if (dustDue) this.dusted = time
    const animated = flashing || time < this.busyUntil || !!this.preview || !!game.route || dustDue
    const key = [
      this.updated,
      game.w.day,
      this.size,
      this.textureVersion,
      this.shadow,
      this.camera.fov,
      this.lights.exposure.toFixed(2),
      // Bloom changes the picture without changing anything the scene reports, so it has to be
      // part of the key or toggling it on a still frame would not repaint.
      game.settings.bloom ? 'b' : '-',
      ...this.camera.matrixWorld.elements.map((n) => n.toFixed(5)),
      this.ghostKey,
      game.positioning ? JSON.stringify(game.transform) : '',
      /*
       * Lamps are tracked coarsely here on purpose.
       *
       * This key decides whether the previous frame can be kept on screen. At one decimal place a
       * lamp's 100 Hz ripple and its slow warm-up both crossed a boundary constantly, so a running
       * workshop repainted every frame even when nothing in the scene had moved. Two decimals of a
       * *relative* change is below what the tone curve and dither can show, while a strike, a fade
       * or a genuine change of brightness still crosses it.
       */
      ...this.lights.lamps.map((l) => Math.round(l.power * 20)),
    ].join()
    // Every frame goes through the finish pass, because that pass is where multisampling lives:
    // it draws into a 4x target and resolves it. Choosing it only on still frames meant the
    // jagged, un-antialiased picture was the one you saw whenever anything moved.
    // What varies is how much of the pass runs. Occlusion is per-pixel work for a machine that can
    // afford it, on a still, full-quality frame; motion and software rasterisers get the cheap
    // variant, which keeps the multisample resolve and tone curve. Bloom is separate again: it is
    // the player's choice in Settings, not a quality level.
    const cheap =
      this.software ||
      !game.ready ||
      quick ||
      this.auto < 0.85 ||
      game.settings.quality < 0.79
    const look = key + '|' + (cheap ? 'c' : 'f')
    if (!animated && look === this.lastDraw) {
      this.painted = false
      return
    }
    this.lastDraw = animated ? '' : look
    const started = performance.now()
    this.finish.draw(this.renderer, this.scene, this.camera, cheap, game.settings.bloom, this.lights.adaptGain)
    this.renderCost = performance.now() - started
    this.painted = true
    // Only back-to-back repaints say how fast this machine draws; gaps after an idle pause do not.
    // Software rasterisers are already handed a small buffer, so their scale stays where it is.
    if (!this.software && game.ready && paintedBefore && gap > 0 && gap < 1200)
      this.tune(time, Math.min(400, Math.max(gap, this.renderCost)))
    if (!game.ready) {
      // Build everything the first picture did not need while the boot screen still covers the
      // canvas: the full-quality pass and the settled shadow map. A machine that skipped this
      // paid for it in the first seconds of play, where a pause is felt.
      if (!this.compiled) {
        this.compiled = true
        this.finish.prepare(this.renderer, this.scene, this.camera)
        this.finish.draw(this.renderer, this.scene, this.camera, false, game.settings.bloom, this.lights.adaptGain)
      }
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
        // Browsers only allow audio after a gesture, so the sound bank opens here.
        game.listen()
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
    // `capture` so the boot screen can be skipped before a key reaches the movement code.
    window.addEventListener('keydown', this.keydown, { ...opts, capture: true })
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
    // Any key is a request to get on with it: the boot screen drops its countdown and hands over.
    // `skip` only fires before the first frame, so this does not swallow input in play.
    if (!g.ready && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) g.skipBoot()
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
