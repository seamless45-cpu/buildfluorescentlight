import * as T from 'three'
import { isBuilding, specs, type Part, type Vec, type Quat } from './catalog'
import { apply, type Link } from './world'

export interface Hit {
  p: Vec
  n: Vec
  object?: Part
  piece?: Part
  link?: Link
  channel: number
  distance: number
}
export interface Positioning {
  spin: Vec
  offset: Vec
  snap: boolean
  free: boolean
  distance: number
  fine: boolean
}
export const newPose = (): Positioning => ({
  spin: [0, 0, 0],
  offset: [0, 0, 0],
  snap: false,
  free: false,
  distance: 2.25,
  fine: false,
})
const normal = new T.Vector3(),
  across = new T.Vector3(),
  up = new T.Vector3(),
  front = new T.Vector3()
export function pose(tool: Positioning, e: Part, hit: Hit, start: T.Vector3, ray: T.Vector3, yaw: number) {
  const s = specs[e.sku],
    p = new T.Vector3(...hit.p)
  normal.set(...hit.n).normalize()
  if (tool.snap) {
    p.set(Math.round(p.x * 20) * 0.05, Math.round(p.y * 20) * 0.05, Math.round(p.z * 20) * 0.05)
    p.addScaledVector(normal, new T.Vector3(...hit.p).sub(p).dot(normal))
  }
  const wall = Math.abs(normal.y) < 0.86
  if (tool.free) {
    p.copy(start).addScaledVector(ray, tool.distance)
    normal.set(Math.sin(yaw), 0, Math.cos(yaw))
  }
  const upright = isBuilding(s) && !['floor', 'ceiling', 'platform', 'roof', 'rack', 'shelf'].includes(e.sku)
  const [, , depth] = e.size || s.size || [0, 0, 0]
  if (tool.free || wall) {
    across.crossVectors(new T.Vector3(0, 1, 0), normal).normalize()
    front.copy(normal)
    if (s.kind === 'furniture' && e.sku !== 'rack' && !tool.free) p.addScaledVector(normal, depth / 2)
  } else if (upright) {
    const h = (e.size || s.size!)[1]
    across.set(1, 0, 0)
    front.set(0, 0, 1)
    if (s.kind === 'structure') p.y += Math.sign(normal.y) * h * 0.5
    else if (normal.y < 0) p.y -= h
  } else {
    across.set(1, 0, 0)
    across.addScaledVector(normal, -normal.x).normalize()
    front.copy(normal)
  }
  up.crossVectors(front, across).normalize()
  const base = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(across, up, front))
  p.addScaledVector(across, tool.offset[0])
    .addScaledVector(up, tool.offset[1])
    .addScaledVector(normal, tool.offset[2] + 0.002)
  const spins = new T.Euler(...(tool.spin.map((x) => (x * Math.PI) / 180) as Vec), 'ZXY')
  base.multiply(new T.Quaternion().setFromEuler(spins))
  if (s.kind === 'tube') p.addScaledVector(normal, s.tube === 'T5' ? 0.009 : s.tube === 'T8' ? 0.013 : 0.019)
  if (s.kind === 'furniture' && (s.style === 'shelf' || s.style === 'rack') && !wall && !tool.free)
    p.addScaledVector(normal, depth / 2)
  return { p: p.toArray() as Vec, q: base.toArray() as Quat }
}

export function anchor(hit: Hit, radius: number) {
  return new T.Vector3(...hit.p).addScaledVector(new T.Vector3(...hit.n), radius + 0.003).toArray() as Vec
}
export function closestLane(o: Part, p: Vec) {
  const s = specs[o.sku]
  if (!s.width) return 0
  const across = new T.Vector3(...apply([0, 1, 0], o.q, [0, 0, 0]))
  const v = new T.Vector3(...p).sub(new T.Vector3(...o.p)).dot(across)
  return Math.max(0, Math.min((s.lamps || 1) - 1, Math.floor((v / s.width + 0.5) * (s.lamps || 1))))
}
