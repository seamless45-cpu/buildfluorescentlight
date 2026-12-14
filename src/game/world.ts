import { Euler, Quaternion, Vector3 } from 'three'
import {
  type Vec,
  type Quat,
  type Part,
  specs,
  uid,
  part,
  insert,
  bySlot,
  isBallast,
  gearFor,
  profiles,
  starterFor,
  usesStarter,
  type Tube,
  tubeFor,
  currentSku,
} from './catalog'

export interface Link {
  id: string
  sku: string
  a?: string
  b?: string
  ac: number
  bc: number
  points: Vec[]
  ties?: (string | null)[]
  fault?: boolean
}
export interface Player {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}
export interface World {
  id: string
  name: string
  template: string
  objects: Part[]
  stash: Part[]
  links: Link[]
  player: Player
  day: boolean
  held: Part | null
  updated: number
}

/**
 * Make a world read from storage safe to hand to the rest of the app.
 *
 * A save is untrusted input. It was written by whatever build was running at the time, by hand in
 * a text editor, or beside a half-finished write, and the catalogue underneath it changes: SKUs are
 * retired, renamed, and merged. Nothing downstream expects that — `solve()` and the model builder
 * both read `specs[sku].kind` directly, so a single unknown SKU throws
 * "Cannot read properties of undefined (reading 'kind')" during startup and the whole app fails to
 * open. That is the worst possible outcome for a stale save: the player cannot get in far enough to
 * pick a different world.
 *
 * So the world is filtered rather than trusted. Parts that no longer exist are renamed to their
 * current equivalent where there is one and dropped where there is not; links that would dangle
 * are dropped with them. Everything kept is coerced into the shape the types promise, because a
 * missing `channels` array is just as fatal as a bad SKU, only less obvious.
 *
 * This is deliberately forgiving: a damaged save should cost the player the damaged parts, not the
 * whole world.
 */
export function sanitizeWorld(world: World): { world: World; dropped: number } {
  let dropped = 0
  const keep = (p: Part): p is Part => {
    if (!p || typeof p.sku !== 'string') return false
    // A retired name migrates to its replacement; a name this build has never heard of has no
    // replacement, and keeping it would throw in `solve()`. Drop it.
    const sku = currentSku(p.sku)
    if (!sku || !specs[sku]) return false
    p.sku = sku
    p.p = Array.isArray(p.p) && p.p.length === 3 ? p.p : [0, 0, 0]
    p.q = Array.isArray(p.q) && p.q.length === 4 ? p.q : [0, 0, 0, 1]
    if (!Array.isArray(p.channels)) p.channels = []
    if (typeof p.level !== 'number') p.level = 0
    if (typeof p.age !== 'number') p.age = 0
    if (typeof p.id !== 'string' || !p.id) p.id = uid()
    // Children are fitted inside this part; drop the ones that no longer exist.
    const before = p.parts?.length ?? 0
    p.parts = Array.isArray(p.parts) ? p.parts.filter(keep) : []
    dropped += before - p.parts.length
    return true
  }

  const objects = Array.isArray(world.objects) ? world.objects.filter(keep) : []
  dropped += (world.objects?.length ?? 0) - objects.length
  const stash = Array.isArray(world.stash) ? world.stash.filter(keep) : []
  const ids = new Set(objects.map((o) => o.id))

  // A link needs both ends to still exist and a SKU the catalogue knows; a wire to a deleted
  // fixture would otherwise be solved against `undefined` too.
  const links = (Array.isArray(world.links) ? world.links : []).filter((l) => {
    const ok =
      !!l &&
      typeof l.sku === 'string' &&
      !!specs[l.sku] &&
      !!l.a &&
      !!l.b &&
      ids.has(l.a) &&
      ids.has(l.b) &&
      Array.isArray(l.points)
    if (!ok) dropped++
    return ok
  })

  return {
    world: {
      ...world,
      objects,
      stash,
      links,
      held: world.held && keep(world.held) ? world.held : null,
      player: world.player ?? { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
      updated: typeof world.updated === 'number' ? world.updated : Date.now(),
    },
    dropped,
  }
}

export const orientations = (x = 0, y = 0, z = 0): Quat =>
  new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ')).toArray()
export const apply = (p: Vec, q: Quat, center: Vec) =>
  new Vector3(...p)
    .applyQuaternion(new Quaternion(...q))
    .add(new Vector3(...center))
    .toArray() as Vec
export function port(e: Part): Vec {
  const s = specs[e.sku]
  return apply(s.kind === 'power' ? [0, 0.12, 0.04] : s.kind === 'fixture' ? [0, 0, 0.025] : [0, 0, 0.022], e.q, e.p)
}
export function route(w: World, l: Link) {
  const points = l.points.map((p, i) => {
    const tie = l.ties?.[i]
    if (!tie) return p
    const [id, index] = tie.split(':')
    if (index !== undefined) return w.links.find((c) => c.id === id)?.points[+index] || p
    const guide = w.objects.find((o) => o.id === tie)
    return guide ? guidePosition(guide) : p
  })
  const a = w.objects.find((o) => o.id === l.a),
    b = w.objects.find((o) => o.id === l.b)
  if (a) points.unshift(port(a))
  if (b) points.push(port(b))
  return points
}
export const isGuide = (o: Part) => ['clip', 'clamp', 'bend'].includes(o.sku)
export const guidePosition = (o: Part) => apply([0, 0, o.sku === 'clip' ? 0.009 : 0.018], o.q, o.p)
export function putPoint(l: Link, p: Vec, tie: string | null = null, i = l.points.length) {
  if (!l.ties) l.ties = l.points.map(() => null)
  l.points.splice(i, 0, p)
  l.ties.splice(i, 0, tie)
}
export function guideCable(w: World, line: Link, clip: Part) {
  const points = route(w, line),
    p = guidePosition(clip),
    a = new Vector3(...p)
  let idx = 0,
    min = Infinity
  for (let i = 0; i < points.length - 1; i++) {
    const start = new Vector3(...points[i]),
      v = new Vector3(...points[i + 1]).sub(start)
    const t = Math.max(0, Math.min(1, a.clone().sub(start).dot(v) / Math.max(v.lengthSq(), 1e-8)))
    const d = start.addScaledVector(v, t).distanceToSquared(a)
    if (d < min) {
      idx = i
      min = d
    }
  }
  putPoint(line, p, clip.id, idx + (line.a ? 0 : 1))
}
export const templates: Record<string, [string, number, number, number]> = {
  shop: ['Workshop', 12, 14.4, 4.6],
  garage: ['Garage', 7.8, 10.6, 3.5],
  home: ['Residential room', 6.6, 7.8, 3],
  warehouse: ['Warehouse', 18, 25, 6.2],
  factory: ['Factory', 16, 20, 5.3],
  school: ['School', 10, 12, 3.6],
  office: ['Office', 9, 11, 3.4],
  corridor: ['Corridor', 3.3, 23, 3],
  plant: ['Industrial hall', 14, 20, 5.6],
  canopy: ['Covered yard', 11, 14, 4.4],
  empty: ['Empty sandbox', 18, 18, 0],
}
export function spawn(template: string): Player {
  const [, w, d] = templates[template]
  return {
    x: 0,
    y: 0,
    z: template === 'shop' ? 4.14 : d * 0.26,
    yaw: template === 'shop' ? 0.082 : w > 5 ? 0.12 : 0,
    pitch: template === 'shop' ? 0.005 : 0.02,
  }
}
export function createWorld(template = 'shop', name?: string): World {
  const [label, w, d, h] = templates[template],
    x = w / 2,
    z = d / 2
  const shop = template === 'shop',
    outdoor = template === 'canopy'
  const industrial = ['shop', 'plant', 'factory', 'garage', 'warehouse'].includes(template)
  const world: World = {
    id: uid(),
    name: name || label + ' 01',
    template,
    objects: [],
    links: [],
    stash: [],
    player: spawn(template),
    day: true,
    held: part('line-philips-tl-dsuper80-t8-4-840'),
    updated: Date.now(),
  }
  const add = (sku: string, p: Vec, q: Quat = orientations(), size?: Vec, finish?: string) => {
    const e = part(sku)
    Object.assign(e, { p, q, size, finish })
    world.objects.push(e)
    return e
  }
  const wire = (a: Part, b: Part, points: Vec[] = [], sku = 'rubber') =>
    world.links.push({ id: uid(), sku, a: a.id, b: b.id, points, ac: 0, bc: 0 })
  const r = Math.PI / 2,
    down = orientations(r),
    up = orientations(-r),
    left = orientations(0, r),
    right = orientations(0, -r),
    back = orientations(0, Math.PI)
  const front = shop ? -5.6 : -z,
    rear = shop ? 8.8 : z
  add(
    'floor',
    [0, -0.14, (front + rear) / 2],
    up,
    [w, d, 0.14],
    shop ? 'workshop' : industrial ? 'aisle' : template === 'home' ? 'wood' : 'plain',
  )
  if (template === 'empty') return world
  const industrialRoof = industrial || outdoor
  add(
    industrialRoof ? 'roof' : 'ceiling',
    [0, h + 0.14, (front + rear) / 2],
    down,
    [w + 0.3, d + 0.3, 0.14],
    industrialRoof ? 'steel' : 'tile',
  )
  const wall = industrial ? 'blocks' : 'wall'
  if (!outdoor) {
    add(wall, [0, h / 2, front - 0.18], undefined, [w, h, 0.18], shop ? 'number' : industrial ? 'stripe' : template)
    add(wall, [0, h / 2, rear + 0.18], back, [w, h, 0.18], industrial ? 'stripe' : template)
    add(
      industrial ? 'brick' : 'wall',
      [x + 0.18, h / 2, (front + rear) / 2],
      right,
      [d, h, 0.18],
      industrial ? 'stripe' : template,
    )
    const bays = Math.max(2, Math.round(d / 3.6))
    for (let i = 0; i < bays; i++)
      add(
        'window',
        [-x - 0.2, h / 2, front + ((i + 0.5) * d) / bays],
        left,
        [d / bays, h, 0.2],
        industrial ? 'steel' : 'clean',
      )
    add('door', [Math.min(x - 0.88, 2.9), 1.1, rear + 0.04], back, [1.12, 2.2, 0.16], industrial ? 'blue' : 'wood')
    if (!industrial)
      add('door', [x - 0.8, 1.1, front - 0.04], undefined, [1.12, 2.2, 0.16], template === 'school' ? 'blue' : 'wood')
  }
  if (industrialRoof) {
    const count = Math.max(2, Math.round(d / 3.6))
    for (let i = 0; i <= count; i++) {
      const depth = front + (i * d) / count
      add('beam', [0, h - 0.22, depth - 0.1], undefined, [w, 0.34, 0.2], 'truss')
      for (const side of [-1, 1])
        add(
          'post',
          [(x - 0.17) * side, h / 2, depth - 0.13],
          undefined,
          [0.28, h, 0.26],
          i % 2 === 0 ? 'band' : 'metal',
        )
    }
    for (const side of [-1, 1]) {
      add(
        'services',
        [(x - 0.81) * side, h - 0.65, (front + rear) / 2],
        left,
        [d, 0.36, 0.21],
        side < 0 ? 'red' : 'vent',
      )
      add('beam', [side * w * 0.18, h - 0.12, (front + rear) / 2], left, [d, 0.19, 0.12])
    }
    add('services', [0, h - 0.93, front + 0.11], undefined, [w, 0.25, 0.17], 'copper')
    if (w > 13)
      for (let i = 1; i < count; i++)
        for (const side of [-1, 1])
          add('pillar', [side * w * 0.25, h / 2, front + (i * d) / count], undefined, [0.38, h, 0.38], 'band')
  }
  if (shop) {
    add('shutter', [2.98, 1.62, front - 0.02], undefined, [3.28, 3.24, 0.186])
    add('shelves', [-4.47, 0, front + 0.49], undefined, [2.24, 2.64, 0.68])
    add('locker', [-2.92, 0, front + 0.35], undefined, [0.84, 2.03, 0.54])
    add('bench', [-1.11, 0, front + 0.51])
    add('rack', [-1.16, 1.64, front + 0.01])
    add('shelf', [-1.16, 2.14, front + 0.23])
    add('stool', [-1.52, 0, front + 1.44])
    add('cabinet', [0.57, 0, front + 0.53])
    add('cartons', [-4.03, 0, front + 1.42], orientations(0, -0.17))
    add('ladder', [5.33, 0, -4.17], orientations(0, -0.46))
    add('shelves', [5.57, 0, -2.03], right)
    add('bench', [5.5, 0, 0.65], right)
    add('rack', [5.95, 1.55, 0.63], right)
    add('bench', [-5.44, 0, -2.96], left, undefined, 'lathe')
    add('cabinet', [-5.45, 0, -1.17], left, undefined, 'blue')
    add('cartons', [-4.88, 0, -0.24], orientations(0, 0.08))
    add('post', [3.53, 2.3, -0.63], undefined, [0.34, 4.6, 0.34], 'band')
    add('beam', [3.53, 4.05, 1.6], left, [14.4, 0.24, 0.21])
    add('pallet', [4.61, 0, -0.53], orientations(0, 0.1))
    add('cartons', [4.58, 0.17, -0.52], orientations(0, 0.07))
    add('reel', [4.78, 0, 1.02], orientations(0, -0.25))
    add('cartons', [-5.02, 0, 6.7])
    add('shelves', [4.66, 0, 8.29], back)
    add('door', [-4.67, 1.1, 8.77], back)
    add('locker', [5.57, 0, 6.3], right)
    add('table', [-2.01, 0, 7.87], back)
    add('shutter', [0.28, 1.59, 8.82], back, [3.48, 3.18, 0.16])
    for (const [i, sku] of [
      'twin',
      'gear-philips-bta-t8-4',
      'can-philips-s10',
      'can-philips-s10',
      'line-philips-tl-dsuper80-t8-4-840',
      'ctrl0',
      'ctrl10',
      'junction',
    ].entries()) {
      add(
        sku,
        [-2.12 + [0, 0.68, 0.89, 0.98, 0, -0.37, -0.49, -0.64][i], 0.782, i === 4 ? 8.08 : i === 0 ? 7.83 : 7.62],
        up,
      )
    }
  } else if (industrial || outdoor) {
    if (!outdoor) add('shutter', [0, 1.48, front - 0.02], undefined, [3.1, 2.96, 0.16])
    const store = template === 'warehouse'
    for (let i = 0; i < (store ? 5 : 2); i++) {
      add(i === 0 && !store ? 'bench' : 'shelves', [x - 0.51, 0, front + 2 + i * 2.5], right)
      if (template === 'factory' || store) add(store ? 'shelves' : 'table', [-x + 1.4, 0, front + 2 + i * 2.5], left)
    }
    add('ladder', [x - 0.83, 0, rear - 1], right)
    if (!outdoor) add('cabinet', [-x + 1.12, 0, front + 0.56])
    add('cartons', [-x + 1, 0, front + 2.5], left)
    if (template === 'plant') add('services', [0, 2.4, front + 0.5], undefined, [w, 0.67, 0.6], 'vent')
  } else if (template === 'corridor') {
    for (let i = 0; i < 5; i++) {
      add('door', [x, 1.1, front + 1.8 + i * 4.5], right)
      add('locker', [-x + 0.38, 0, front + 2.5 + i * 4.5], left)
    }
  } else {
    add('panel', [0, 1.66, front], undefined, [3.12, 1.21, 0.056], template === 'school' ? 'green' : 'wood')
    for (let i = 0; i < (template === 'home' ? 1 : 3); i++)
      for (const j of template === 'home' ? [0] : [-1, 1]) {
        const v = j * 2.15
        add('table', [v, 0, front + 1.83 + i * 2.46], template === 'office' ? left : undefined)
        add('stool', [v + 0.15, 0, front + 2.56 + i * 2.46])
      }
    add('locker', [x - 0.41, 0, 0.46], right, undefined, 'light')
    add('shelves', [0, 0, rear - 0.5], back)
  }

  // Loose equipment that makes each space look used.
  if (shop) {
    add('drum', [5.42, 0, 3.05])
    add('drum', [4.83, 0, 3.4], orientations(0, 0.6))
    add('compressor', [5.52, 0, 4.7], right)
    add('extinguisher', [3.96, 0, -0.46])
    add('press', [-5.5, 0, 1.25], left)
    add('truck', [-5.25, 0, 4.4], orientations(0, 1.2))
    add('sawhorse', [-3.4, 0, 6.1], orientations(0, 0.3))
    add('cone', [1.95, 0, 6.9])
    add('cone', [-1.35, 0, 6.9])
    add('bin', [5.56, 0, 7.4], right)
  } else if (template === 'office' || template === 'school' || template === 'home') {
    add('sofa', [-x + 0.52, 0, rear - 2.1], left)
    if (template !== 'home') {
      add('filing', [x - 0.34, 0, 2.3], right)
      add('filing', [x - 0.34, 0, 2.82], right)
      add('desk', [-2.6, 0, rear - 0.55], back)
      add('chair', [-2.6, 0, rear - 1.35])
    }
    add('extinguisher', [x - 0.16, 0, rear - 0.3])
  } else if (industrial) {
    add('drum', [-x + 0.5, 0, rear - 0.6])
    add('drum', [-x + 1.15, 0, rear - 0.55])
    add('cone', [1.4, 0, front + 1.2])
    add('truck', [x - 1.3, 0, front + 0.9], orientations(0, -0.5))
    add('extinguisher', [x - 0.3, 0, front + 0.5])
  }

  // A pre-existing demonstration circuit. New objects always arrive without links or lamps.
  const source = add(
    'distribution',
    [outdoor ? x - 0.18 : -x + 0.92, 1.51, outdoor ? front + 0.21 : rear - 0.02],
    outdoor ? undefined : back,
  )
  const toggle = add(
    'ctrl5',
    [shop ? 3.53 : x - 0.91, 1.39, shop ? -0.28 : outdoor ? front + 0.4 : rear - 0.02],
    shop || outdoor ? undefined : back,
  )
  const dial = add(
    'ctrl10',
    [shop ? 3.53 : x - 1.11, 1.19, shop ? -0.28 : outdoor ? front + 0.4 : rear - 0.02],
    shop || outdoor ? undefined : back,
  )
  const branch = add('junction', [0, h - 0.45, shop ? -0.45 : 0], down)
  wire(source, toggle, [
    [source.p[0], h - 0.44, source.p[2]],
    [toggle.p[0], h - 0.44, source.p[2]],
    [toggle.p[0], h - 0.44, toggle.p[2]],
  ])
  wire(toggle, dial, [], 'white')
  wire(dial, branch, [
    [dial.p[0] + 0.1, dial.p[1] - 0.05, dial.p[2]],
    [dial.p[0] + 0.1, h - 0.45, dial.p[2]],
  ])
  function lamp(sku: string, at: Vec, rot: Quat = down, temperature = 0) {
    // A housing name may carry a size suffix — `pendant:T88` is a pendant fitted for a T8, 8 ft —
    // which overrides the profile's own lamp.
    const [base, size] = sku.split(':'),
      f = size ? { ...specs[base], tube: size.slice(0, size.search(/\d/)) as Tube, ft: Number(size.slice(size.search(/\d/))) } : specs[base]
    const e = add(base, at, rot)
    if (at[1] < h - 0.36 && at[1] > 2.7) e.finish = 'suspended:' + String(h - at[1] - 0.08)
    // Real parts, chosen from the branded catalogue: a ballast built for this lamp size (dimmable
    // on the even lamps of a multi-lamp housing, as a template would be wired) and a matching tube.
    const lamps = f.lamps!
    for (let i = 0; i < lamps; i++) {
      const ballast = i % 2 === 0 && lamps > 1 ? gearFor(f.tube!, f.ft!, 'Programmed') : i === 0 ? gearFor(f.tube!, f.ft!) : undefined
      const tube = tubeFor(f.tube!, f.ft!, temperature)
      if (ballast) insert(e, part(ballast), i)
      // A preheat choke cannot start a lamp without its can, and a housing that ships one must ship
      // both. Every other starting method needs no can at all.
      const gearSpec = ballast ? specs[ballast] : undefined
      if (gearSpec && gearSpec.start === 'Preheat' && usesStarter(gearSpec))
        // Only a linear tube has a starter can. A compact has its ballast and no separate starter.
        if (!f.compact) insert(e, part(starterFor(profiles[f.tube!][f.ft!][1])!), i)
      if (tube) insert(e, part(tube), i)
    }
    wire(branch, e, [[at[0], h - 0.42, at[2]]])
    return e
  }
  if (shop) {
    for (const depth of [-3.49, -0.04, 4.86]) {
      lamp('pendant:T88', [-0.86, 3.24, depth])
      lamp('strip', [-4.25, 3.44, depth - 0.26], orientations(r, r))
      lamp('pendant:T88', [2.71, 3.49, depth - 0.55])
    }
    lamp('twin', [-1.16, 2.098, front + 0.28], down, 2)
    lamp('twin', [x - 0.06, 2.31, 0.73], right)
    lamp('exit', [-4.67, 2.62, 8.775], back)
    const bare = add('single', [-1.17, 1.06, front + 0.06])
    insert(bare, part('gear-philips-bta-t8-4'), 0)
    insert(bare, part('can-philips-s10'), 0)
    const independent = add('ctrl0', [-2.13, 1.12, front + 0.01])
    wire(
      source,
      independent,
      [
        [source.p[0], h - 0.51, rear - 0.12],
        [source.p[0], h - 0.51, front + 0.1],
        [-2.13, h - 0.51, front + 0.06],
      ],
      'white',
    )
    wire(independent, bare, [], 'white')
  } else if (!outdoor) {
    const n = Math.floor(d / 4.2)
    for (let i = 0; i < n; i++)
      for (const k of w >= 9 ? [-1, 1] : [0]) {
        lamp(
          industrial ? 'strip' : template === 'office' || template === 'school' ? 'surface' : 'opal',
          [k * x * 0.45, h - (industrial ? 0.83 : 0.035), front + (d / n) * (i + 0.5)],
          down,
          template === 'home' ? 1 : 0,
        )
      }
  }
  return world
}

export function detachPart(e: Part, sub: Part) {
  e.parts = e.parts.filter((p) => p.id !== sub.id)
  if (!isBallast(specs[sub.sku])) return
  for (let i = sub.slot || 0; i < (sub.slot || 0) + specs[sub.sku].lamps!; i++) {
    const socket = bySlot(e, 'base', i)
    if (socket && !e.parts.some((p) => p.slot === i && ['glow', 'starter', 'safety'].includes(specs[p.sku].kind)))
      e.parts = e.parts.filter((p) => p.id !== socket.id)
  }
}
