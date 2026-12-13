import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vec } from '../game/catalog'

export type Paint = T.Material | string
export const metal = '#989d9e',
  dark = '#252b30',
  white = '#e1e5e2',
  ink = '#14191e',
  brass = '#c39651',
  copper = '#b7612c'
const materials = new Map<string, T.Material>(),
  textures = new Map<string, T.Texture>(),
  geo = new Map<string, T.BufferGeometry>()
const cache = new Set<T.BufferGeometry>()
export function paint(name: string, make: () => T.Material) {
  if (!materials.has(name)) materials.set(name, make())
  return materials.get(name)!
}
export function pbr(color: string, roughness = 0.54, metalness = 0.12) {
  return paint(
    [color, roughness, metalness].join(),
    () => new T.MeshStandardMaterial({ color, roughness, metalness }),
  ) as T.MeshStandardMaterial
}
export function basic(color: string) {
  return paint('unlit' + color, () => new T.MeshBasicMaterial({ color }))
}
export const enamel = pbr('#e4e8eb', 0.32, 0.26),
  rubber = pbr('#15191b', 0.82, 0),
  steel = pbr('#989fa5', 0.33, 0.76),
  chrome = pbr('#e2e3df', 0.19, 0.91),
  graphite = pbr('#3a4145', 0.45, 0.61),
  alu = pbr('#cad2d5', 0.32, 0.65)
export function glass(color: string, opacity: number, roughness = 0.17) {
  return paint(
    'glass' + color + opacity + roughness,
    () =>
      new T.MeshStandardMaterial({
        color,
        opacity,
        roughness,
        transparent: true,
        depthWrite: false,
        metalness: 0.2,
        side: T.DoubleSide,
      }),
  )
}
const files = new Map<string, T.Texture>()
export const maps = { pending: 0, version: 0 }
/**
 * Filtering strength for the surface maps, raised by the renderer once it exists.
 *
 * The floor and the wall blocks are viewed at a grazing angle for most of the time, and at four
 * samples per pixel the texture read along them is what shimmered and crawled while the camera
 * moved. That reads as aliasing even when every geometric edge is cleanly multisampled, so the
 * anisotropic level is set from the device's own limit instead of a fixed guess.
 */
export const filtering = { anisotropy: 4 }
export function setAnisotropy(level: number) {
  filtering.anisotropy = Math.max(1, Math.min(level, 16))
  for (const tex of textures.values()) tex.anisotropy = filtering.anisotropy
  for (const tex of files.values()) tex.anisotropy = filtering.anisotropy
}
export function texture(name: string, rx = 1, ry = 1) {
  const key = `${name} ${rx},${ry}`
  if (!textures.has(key)) {
    if (!files.has(name)) {
      maps.pending++
      const complete = () => {
        maps.pending--
        maps.version++
      }
      files.set(
        name,
        new T.TextureLoader().load(
          `./maps/${name}.webp`,
          (base) => {
            for (const view of textures.values()) if (view.source === base.source) view.needsUpdate = true
            complete()
          },
          undefined,
          complete,
        ),
      )
    }
    const map = new T.Texture()
    map.source = files.get(name)!.source
    if (map.image) map.needsUpdate = true
    if (!name.endsWith('nor_gl') && !name.endsWith('rough')) map.colorSpace = T.SRGBColorSpace
    map.wrapT = map.wrapS = T.RepeatWrapping
    map.repeat.set(rx, ry)
    map.anisotropy = filtering.anisotropy
    textures.set(key, map)
  }
  return textures.get(key)!
}
export function surface(name: string, rx = 1, ry = 1, color = '#ffffff', roughness = 0.78, metalness = 0.03, bump = 0) {
  return paint([name, rx, ry, color, roughness, metalness, bump].join(), () => {
    const m = new T.MeshStandardMaterial({ map: texture(name, rx, ry), color, roughness, metalness })
    if (bump) {
      m.normalMap = texture(name + 'nor_gl', rx, ry)
      m.normalScale.setScalar(bump)
    }
    if (name === 'floor') m.roughnessMap = texture('floorrough', rx, ry)
    return m
  }) as T.MeshStandardMaterial
}
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const tex = new T.CanvasTexture(cv)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = filtering.anisotropy
  return tex
}
export function sticker(
  key: string,
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
  clear = false,
  unlit = false,
) {
  return paint('label-' + key, () => {
    const opts = {
      map: canvasTexture(w, h, draw),
      transparent: clear,
      depthWrite: !clear,
      polygonOffset: true,
      polygonOffsetUnits: -2,
      polygonOffsetFactor: -1,
    }
    return unlit ? new T.MeshBasicMaterial(opts) : new T.MeshStandardMaterial({ ...opts, roughness: 0.58 })
  })
}
export function text(value: string, fg = '#10171b', bg?: string, ratio = 3) {
  const w = Math.round(128 * ratio)
  return sticker(
    [value, fg, bg, ratio].join(),
    w,
    128,
    (c) => {
      if (bg) {
        c.fillStyle = bg
        c.fillRect(0, 0, w, 128)
      }
      c.fillStyle = fg
      c.font = 'bold 95px Arial, sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(value, w / 2, 69, w * 0.92)
    },
    !bg,
  )
}
export function group(parent?: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent?.add(g)
  return g
}
function geometry(key: string, build: () => T.BufferGeometry) {
  if (!geo.has(key)) {
    const g = build()
    geo.set(key, g)
    cache.add(g)
  }
  return geo.get(key)!
}
export function mesh(parent: T.Object3D, shape: T.BufferGeometry, color: Paint, x = 0, y = 0, z = 0) {
  const mat = typeof color === 'string' ? pbr(color) : color
  const m = new T.Mesh(shape, mat)
  m.position.set(x, y, z)
  m.castShadow = !mat.transparent
  m.receiveShadow = true
  parent.add(m)
  return m
}
export function box(
  parent: T.Object3D,
  color: Paint,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  const shape = r
    ? geometry(`r${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 1, r))
    : geometry('box', () => new T.BoxGeometry())
  const m = mesh(parent, shape, color, x, y, z)
  if (!r) m.scale.set(w, h, d)
  return m
}
export function plane(parent: T.Object3D, color: Paint, x: number, y: number, z: number, w: number, h: number) {
  const m = mesh(
    parent,
    geometry('plane', () => new T.PlaneGeometry()),
    color,
    x,
    y,
    z,
  )
  m.castShadow = false
  m.scale.set(w, h, 1)
  return m
}
export function cyl(
  parent: T.Object3D,
  color: Paint,
  x: number,
  y: number,
  z: number,
  r: number,
  len: number,
  axis: 'x' | 'y' | 'z' = 'z',
  n = 20,
  top = 1,
) {
  const shape = geometry(`c${n},${top}`, () => new T.CylinderGeometry(top, 1, 1, n))
  const m = mesh(parent, shape, color, x, y, z)
  m.scale.set(r, len, r)
  if (axis === 'x') m.rotation.z = -Math.PI / 2
  if (axis === 'z') m.rotation.x = Math.PI / 2
  return m
}
export function ball(parent: T.Object3D, color: Paint, x: number, y: number, z: number, w: number, h = w, d = w) {
  const m = mesh(
    parent,
    geometry('ball', () => new T.SphereGeometry(1, 16, 12)),
    color,
    x,
    y,
    z,
  )
  m.scale.set(w, h, d)
  return m
}
export function ring(
  parent: T.Object3D,
  color: Paint,
  x: number,
  y: number,
  z: number,
  r: number,
  t: number,
  axis: 'x' | 'y' | 'z' = 'z',
  n = 28,
) {
  const m = mesh(
    parent,
    geometry(`ring${r},${t},${n}`, () => new T.TorusGeometry(r, t, 7, n)),
    color,
    x,
    y,
    z,
  )
  if (axis === 'x') m.rotation.y = Math.PI / 2
  if (axis === 'y') m.rotation.x = Math.PI / 2
  return m
}
export function span(parent: T.Object3D, color: Paint, a: Vec, b: Vec, w: number, d?: number) {
  const v = new T.Vector3(...a),
    u = new T.Vector3(...b),
    p = v.clone().lerp(u, 0.5),
    len = v.distanceTo(u)
  const m = d ? box(parent, color, p.x, p.y, p.z, w, len, d) : cyl(parent, color, p.x, p.y, p.z, w, len, 'y', 10)
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), u.sub(v).normalize())
  return m
}
export function curve(parent: T.Object3D, color: Paint, points: Vec[], width: number, steps = 18) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  return mesh(parent, new T.TubeGeometry(path, steps, width, 8, false), color)
}
export function screw(g: T.Group, x: number, y: number, z: number, r = 0.002) {
  cyl(g, steel, x, y, z, r, 0.55 * r)
  for (const axis of [0, 1])
    box(g, dark, x, y, z + 0.282 * r, r * 1.36, r * 0.22, r * 0.045).rotation.z = 0.28 + (axis * Math.PI) / 2
}
export function shadow(
  g: T.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  opacity = 0.55,
  horizontal = false,
) {
  const m = paint(
    'contact' + opacity,
    () =>
      new T.MeshBasicMaterial({
        map: canvasTexture(128, 128, (c) => {
          const a = c.createImageData(128, 128)
          for (let i = 0; i < 128 * 128; i++) {
            const f = Math.pow(
              Math.pow(Math.abs((i % 128) - 64) / 64, 4) + Math.pow(Math.abs((i >> 7) - 64) / 64, 4),
              0.25,
            )
            a.data[4 * i + 3] = 255 * Math.pow(Math.max(0, 1 - f * f), 2)
          }
          c.putImageData(a, 0, 0)
        }),
        transparent: true,
        depthWrite: false,
        opacity,
      }),
  )
  const s = plane(g, m, x, y, z, w, h)
  if (horizontal) s.rotation.x = -Math.PI / 2
  s.userData.decor = true
  return s
}

// Batch static detailing locally, retaining one interactive root per replaceable component.
export function batch(root: T.Group) {
  const sets = new Map<T.Material, T.Mesh[]>()
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert()
  root.traverse((o) => {
    if (
      !(o instanceof T.Mesh) ||
      o.material.transparent ||
      o.userData.dynamic ||
      o.userData.decor ||
      o.userData.channel !== undefined
    )
      return
    if (!sets.has(o.material)) sets.set(o.material, [])
    sets.get(o.material)!.push(o)
  })
  for (const [mat, objects] of sets) {
    if (objects.length < 2) continue
    const allIndexed = objects.every((m) => m.geometry.index)
    const shapes = objects.map((m) => {
      const geom = m.geometry.index && !allIndexed ? m.geometry.toNonIndexed() : m.geometry.clone()
      geom.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld))
      m.removeFromParent()
      return geom
    })
    const merged = mergeGeometries(shapes, false)
    mesh(root, merged, mat).castShadow = objects.some((o) => o.castShadow)
  }
}
export function disposeModel(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) {
      if (!cache.has(o.geometry)) o.geometry.dispose()
      if (o.material.userData.temporary) o.material.dispose()
    }
  })
  root.removeFromParent()
}

export function envMap(renderer: T.WebGLRenderer) {
  // Softboxes and window strips for polished reflectors and brushed metal.
  const env = canvasTexture(256, 128, (c) => {
    c.scale(0.5, 0.5)
    c.fillStyle = '#70767f'
    c.fillRect(0, 0, 512, 256)
    c.fillStyle = '#34302c'
    c.fillRect(0, 138, 512, 118)
    c.fillStyle = 'white'
    c.fillRect(20, 68, 100, 53)
    c.fillRect(246, 46, 115, 30)
    c.fillRect(423, 84, 70, 40)
    c.fillStyle = '#abb6c6'
    c.fillRect(0, 125, 512, 2)
    c.fillRect(0, 172, 512, 10)
  })
  env.mapping = T.EquirectangularReflectionMapping
  const gen = new T.PMREMGenerator(renderer),
    rt = gen.fromEquirectangular(env)
  env.dispose()
  gen.dispose()
  return rt
}

/** Register a module-level geometry so disposing a model leaves it alone. */
export function keep<G extends T.BufferGeometry>(shape: G) {
  cache.add(shape)
  return shape
}
