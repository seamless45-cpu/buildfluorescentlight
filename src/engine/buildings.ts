import * as T from 'three'
import { specs, type Part } from '../game/catalog'
import {
  alu,
  batch,
  box,
  canvasTexture,
  cyl,
  dark,
  glass,
  graphite,
  group,
  ink,
  metal,
  paint,
  pbr,
  plane,
  shadow,
  span,
  steel,
  sticker,
  surface,
  text,
} from './solids'
import { furnish } from './furniture'

const quarter = Math.PI / 2,
  orange = '#d77828',
  blue = '#435465'
function worn(color: string, mode = 'line') {
  return sticker(
    'worn' + color + mode,
    512,
    256,
    (c) => {
      c.fillStyle = color
      if (mode === 'line') c.fillRect(0, 0, 512, 256)
      else if (mode === 'band') {
        c.fillStyle = '#181816'
        c.fillRect(0, 0, 512, 256)
        c.fillStyle = color
        c.transform(1, 0, -0.63, 1, 0, 0)
        for (let i = 0; i < 768; i += 128) c.fillRect(i, 0, 64, 256)
      } else {
        c.font = '900 260px Arial, sans-serif'
        c.textAlign = 'center'
        c.fillText('01', 256, 222, 345)
        c.globalCompositeOperation = 'destination-out'
        c.fillRect(154, 0, 7, 256)
        c.fillRect(330, 0, 5, 256)
      }
      c.globalCompositeOperation = 'destination-out'
      for (let i = 0; i < 10000; i++) {
        c.globalAlpha = Math.random() * 0.82
        c.fillRect(Math.random() * 512, Math.random() * 256, Math.random() * 3, Math.random() * 4)
      }
    },
    true,
  )
}
function edge(g: T.Group, x: number, y: number, z: number, w: number, h: number, dir: number, amount = 0.68) {
  const m = paint('ao' + amount, () => {
    const mat = sticker(
      'edge' + amount,
      16,
      256,
      (c) => {
        const grad = c.createLinearGradient(0, 0, 0, 256)
        grad.addColorStop(0, 'rgba(7,11,16,0)')
        grad.addColorStop(0.55, 'rgba(7,11,16,.16)')
        grad.addColorStop(0.91, 'rgba(7,11,16,.6)')
        grad.addColorStop(1, 'rgba(7,11,16,.98)')
        c.fillStyle = grad
        c.fillRect(0, 0, 16, 256)
      },
      true,
      true,
    )
    mat.opacity = amount
    return mat
  })
  const p = plane(g, m, x, y, z, w, h)
  p.rotation.z = dir
  p.userData.decor = true
}
function wallPanel(g: T.Group, w: number, h: number, d: number, kind: string, finish?: string) {
  const industrial = finish === 'number' || finish === 'stripe',
    block = kind === 'blocks',
    brick = kind === 'brick'
  const name = brick ? 'brick' : block ? 'blocks' : 'cement',
    rx = w / (brick ? 3.4 : block ? 2.45 : 4),
    ry = h / (brick ? 3.4 : block ? 2.45 : 4)
  const wall = surface(name, rx, ry, industrial ? '#e1e0d8' : '#fff9f2', 0.86, 0.04, brick ? 0.5 : 0.78)
  box(g, wall, 0, 0, d / 2, w, h, d)
  const bottom = -h / 2
  if (industrial) {
    const b = Math.min(h * 0.4, 1.52)
    plane(g, surface(name, rx, b / 2.45, '#586875', 0.66, 0.07, 0.74), 0, bottom + b / 2, d + 0.002, w, b)
    plane(g, worn('#d79837'), 0, bottom + b + 0.045, d + 0.004, w, 0.09)
    box(g, graphite, 0, bottom + 0.11, d + 0.017, w, 0.22, 0.041)
    for (const y of [2.86, 2.949, 3.03])
      if (y < h - 0.07) cyl(g, y > 3 ? steel : graphite, 0, bottom + y, d + 0.038, 0.023, w, 'x', 12)
    for (let i = -w / 2 + 0.31; i < w / 2; i += 1.68) {
      box(g, steel, i, bottom + 2.938, d + 0.06, 0.043, 0.278, 0.037)
    }
    if (finish === 'number') {
      plane(g, worn('#32383a', 'number'), 0.635, bottom + 2.19, d + 0.005, 1.57, 1.22)
      for (const x of [-2.51, 4.98]) {
        cyl(g, graphite, x, bottom + 1.89, d + 0.04, 0.024, 2.08, 'y')
        cyl(g, steel, x + 0.085, bottom + 1.89, d + 0.04, 0.021, 2.08, 'y')
        for (const y of [1.21, 2.6]) box(g, steel, x + 0.04, bottom + y, d + 0.059, 0.179, 0.04, 0.025)
        box(g, '#686b67', x + 0.04, bottom + 1.29, d + 0.075, 0.24, 0.26, 0.1)
      }
    }
  } else box(g, dark, 0, bottom + 0.066, d + 0.008, w, 0.132, 0.02)
  edge(g, 0, bottom + 0.43, d + 0.006, w, 0.86, 0)
  edge(g, 0, h / 2 - 0.52, d + 0.007, w, 1.04, Math.PI, 0.84)
  for (const i of [-1, 1]) edge(g, i * (w / 2 - 0.39), 0, d + 0.005, h, 0.78, i * quarter)
}
function windowBay(g: T.Group, w: number, h: number, d: number, work: boolean) {
  const sill = Math.min(1.05, h / 3.2),
    base = -h / 2,
    hh = h - sill - 0.55,
    ww = w - 0.32,
    y = base + sill + hh / 2
  const wall = surface(
    work ? 'blocks' : 'cement',
    1.3,
    0.44,
    work ? '#687785' : '#d6d5ca',
    0.81,
    0.06,
    work ? 0.78 : 0.31,
  )
  const frame = work ? pbr('#414746', 0.48, 0.56) : alu
  box(g, wall, 0, base + sill / 2, d / 2, w, sill, d)
  box(g, wall, 0, h / 2 - 0.275, d / 2, w, 0.55, d)
  for (const a of [-1, 1]) {
    box(g, wall, (a * (w - 0.16)) / 2, y, d / 2, 0.16, hh, d)
    box(g, frame, (a * ww) / 2, y, d * 0.75, 0.112, hh + 0.1, 0.105)
    box(g, frame, 0, y + (a * hh) / 2, d * 0.75, ww, 0.077, 0.105)
  }
  box(g, steel, 0, sill + base, d * 0.87, w - 0.14, 0.084, 0.316)
  plane(g, glass('#c7dbeb', 0.147), 0, y, d * 0.4, ww, hh)
  const cols = work ? 6 : 3,
    rows = work ? 4 : 2
  for (let i = 1; i < cols; i++) box(g, frame, (i / cols - 0.5) * ww, y, d * 0.61, i === 3 ? 0.071 : 0.033, hh, 0.077)
  for (let i = 1; i < rows; i++) box(g, frame, 0, y + (i / rows - 0.5) * hh, d * 0.6, ww, 0.038, 0.076)
  if (work) {
    for (const yy of [0.32, 0.55]) cyl(g, graphite, 0, base + yy, d + 0.078, 0.054, w, 'x')
    for (const i of [-1, 1]) box(g, steel, i * w * 0.35, base + 0.45, d + 0.116, 0.08, 0.51, 0.056)
    box(g, graphite, 0, base + 0.063, d, w, 0.13, 0.084)
  }
  edge(g, 0, base + 0.35, d + 0.003, w, 0.7, 0)
}
function floor(g: T.Group, w: number, h: number, d: number, finish?: string) {
  const shop = finish === 'workshop',
    mark = shop || finish === 'aisle'
  const floor =
    finish === 'wood'
      ? surface('wood', w / 3, h / 3, '#e8c69b', 0.43)
      : surface('floor', w / 4.8, h / 4.8, mark ? '#b4b4b4' : '#d6d8d7', 0.43, 0.23, 0.38)
  box(g, graphite, 0, 0, d / 2, w, h, d)
  plane(g, floor, 0, 0, d + 0.0005, w, h)
  if (finish !== 'wood') {
    const space = mark ? 2.8 : 1.25
    for (let i = -w / 2 + space; i < w / 2; i += space) plane(g, '#4a4d50', i, 0, d + 0.001, 0.011, h)
    for (let i = -h / 2 + space; i < h / 2; i += space) plane(g, '#414346', 0, i, d + 0.001, w, 0.011)
  }
  if (mark) {
    const tape = worn('#e7ac3d')
    for (const i of [-1, 1]) {
      const n = shop ? i * 3.47 : i * w * 0.28
      plane(g, tape, n, 0, d + 0.003, 0.08, h - 0.86)
      for (let k = -h / 2 + 0.6; k < h / 2; k += 2.1) plane(g, tape, n + i * 0.209, k, d + 0.0028, 0.354, 0.076)
    }
    for (const y of [-h / 2 + 0.53, h / 2 - 1.81]) plane(g, tape, 0, y, d + 0.003, w - 0.6, 0.082)
    if (shop) {
      for (let i = 0; i < 5; i++)
        plane(g, worn('#dfaa42', 'band'), 1.65 + i * 0.65, h / 2 - 1.45, d + 0.003, 0.65, 0.28)
      for (const i of [-1, 1]) plane(g, tape, i * 1.98, h / 2 - 2.34, d + 0.003, 0.69, 0.071)
      plane(g, tape, 2.98, h / 2 - 3.72, d + 0.003, 0.081, 2.16)
    }
  }
  for (const side of [-1, 1]) {
    edge(g, 0, side * (h / 2 - 0.71), d + 0.0032, w, 1.42, side === -1 ? 0 : Math.PI, 0.69)
    edge(g, side * (w / 2 - 0.71), 0, d + 0.0032, h, 1.42, side * quarter, 0.69)
  }
}
function structure(g: T.Group, e: Part, w: number, h: number, d: number) {
  const f = e.finish,
    style = e.sku,
    b = -h / 2,
    metalSkin = surface('grime', 0.66, 1.3, '#505861', 0.48, 0.47)
  switch (style) {
    case 'floor':
      floor(g, w, h, d, f)
      break
    case 'blocks':
    case 'brick':
    case 'wall':
      wallPanel(g, w, h, d, style, f)
      break
    case 'window':
      windowBay(g, w, h, d, f === 'steel')
      break
    case 'roof': {
      box(g, surface('steel', w / 2.2, h / 4, '#9aa1a7', 0.56, 0.54, 0.88), 0, 0, d * 0.5, w, h, d)
      for (let i = -w / 2; i < w / 2; i += 0.32) box(g, graphite, i, 0, d + 0.017, 0.04, h, 0.034)
      for (let i = -h / 2; i < h / 2; i += 0.91) box(g, metalSkin, 0, i, d + 0.05, w, 0.054, 0.067)
      break
    }
    case 'ceiling': {
      box(g, surface('cement', w / 2, h / 2), 0, 0, d * 0.5, w, h, d)
      if (f === 'tile') {
        for (let i = -w / 2; i < w / 2; i += 0.6) box(g, metal, i, 0, d, 0.015, h, 0.008)
        for (let i = -h / 2; i < h / 2; i += 0.6) box(g, metal, 0, i, d, w, 0.014, 0.008)
      }
      break
    }
    case 'shutter': {
      box(g, ink, 0, 0, d * 0.38, w, h, 0.09)
      plane(g, surface('door', 1, 1.52, '#9da5a9', 0.57, 0.5), 0, 0, d * 0.78, w, h)
      for (let i = b; i < h / 2; i += 0.136) box(g, '#444a4d', 0, i, d * 0.77, w, 0.0095, 0.01)
      edge(g, 0, h / 2 - 0.96, d * 0.81, w, 1.92, Math.PI, 1)
      edge(g, 0, b + 0.31, d * 0.8, w, 0.62, 0)
      box(g, rubberPaint(), 0, b + 0.05, d * 0.86, w, 0.12, 0.028)
      box(g, metalSkin, 0, h / 2, d * 1.08, w + 0.36, 0.32, 0.38)
      for (const i of [-1, 1]) {
        box(g, graphite, (i * w) / 2, 0, d * 0.64, 0.158, h, d)
        box(g, '#cac6b8', i * (w * 0.5 - 0.057), 0, d * 1.18, 0.025, h, 0.029)
        cyl(g, graphite, i * (w / 2 + 0.115), b + 0.48, d + 0.28, 0.086, 0.96, 'y')
        for (const yy of [0.27, 0.56, 0.85]) cyl(g, orange, i * (w / 2 + 0.115), b + yy, d + 0.28, 0.089, 0.148, 'y')
        cyl(g, ink, i * (w / 2 + 0.115), b + 0.031, d + 0.28, 0.149, 0.06, 'y')
        edge(g, i * (w * 0.5 - 0.26), 0, d * 0.8, h, 0.5, i * quarter)
      }
      plane(g, text('CAUTION', '#151920', '#e2b649', 5), 0, h / 2, d * 1.08 + 0.194, 0.55, 0.116)
      break
    }
    case 'door':
    case 'doorframe':
    case 'frame': {
      const t = style === 'frame' ? 0.093 : 0.059
      for (const i of [-1, 1]) box(g, metalSkin, i * (w - t) * 0.5, 0, d * 0.5, t, h, d)
      box(g, metalSkin, 0, h * 0.5 - t * 0.5, d * 0.5, w, t, d)
      if (style === 'door') {
        box(g, f === 'wood' ? surface('wood') : blue, 0, -0.018, d * 0.6, w - 2 * t, h - t, 0.06)
        box(g, graphite, 0, 0.467, d * 0.6 + 0.038, 0.51, 0.59, 0.026)
        box(g, '#92a7b3', 0, 0.467, d * 0.6 + 0.054, 0.43, 0.51, 0.015)
        cyl(g, alu, -w * 0.32, -0.098, d + 0.025, 0.03, 0.094)
        cyl(g, alu, -w * 0.27, -0.098, d + 0.063, 0.016, 0.16, 'x')
        plane(g, text('EXIT', '#f6fffc', '#207354'), 0, h * 0.5 + 0.17, d, 0.42, 0.15)
      }
      break
    }
    case 'post':
    case 'pillar': {
      const pillar = style === 'pillar',
        material = pillar ? surface('cement', 0.21, 1.2, '#a7a69a', 0.8, 0.02, 1) : metalSkin
      box(g, material, 0, 0, d * 0.5, pillar ? w : w * 0.33, h, d * 0.94)
      if (!pillar) {
        for (const i of [0, 1]) box(g, material, 0, 0, i * d, w, h, 0.034)
        for (const i of [-1, 1]) box(g, graphite, i * w * 0.41, 0, d / 2, 0.023, h, d * 0.944)
        for (const i of [-1, 1])
          for (const y of [h * 0.43, h * 0.39, b + 0.12])
            cyl(g, steel, i * w * 0.32, y, d + 0.025, 0.025, 0.031, 'z', 6)
      }
      if (f === 'band') {
        const yellow = surface('grime', 0.3, 0.75, '#ffb332', 0.68, 0.2)
        box(g, yellow, 0, b + 0.48, d * 0.5, w + 0.039, 0.96, d + 0.052)
        for (const yy of [0.22, 0.44, 0.66]) box(g, dark, 0, b + yy, d * 0.5, w + 0.049, 0.102, d + 0.061)
        box(g, graphite, 0, b + 0.986, d * 0.5, w + 0.08, 0.065, d + 0.087)
      }
      box(g, metalSkin, 0, b + 0.065, d * 0.5, w + 0.12, 0.13, d + 0.145)
      shadow(g, 0, b + 0.006, d * 0.5, w * 4, d * 4, 0.82, true)
      break
    }
    case 'beam': {
      for (const i of [-1, 1]) box(g, metalSkin, 0, i * h * 0.44, d * 0.5, w, h * 0.12, d)
      box(g, metalSkin, 0, 0, d * 0.5, w, h * 0.81, d * 0.18)
      if (f === 'truss') {
        for (let i = -w / 2; i < w / 2; i += 1.22) box(g, graphite, i, 0, d * 0.5, 0.038, h, d * 0.81)
        for (const a of [-1, 1]) {
          span(g, metalSkin, [a * (w / 2 - 0.15), -0.99, d / 2], [a * (w / 2 - 1.53), -0.13, d / 2], 0.091, 0.14)
          box(g, steel, a * (w / 2 - 0.71), 0, d / 2, 0.34, h, 0.12)
          for (const j of [-1, 1]) cyl(g, ink, a * (w / 2 - 0.71) + j * 0.11, 0, d / 2 + 0.066, 0.025, 0.027)
        }
      }
      break
    }
    case 'services': {
      if (f === 'vent') {
        cyl(g, steel, 0, 0, d * 0.6, h * 0.5, w, 'x', 30)
        for (let x = -w / 2; x < w / 2; x += 0.34)
          cyl(g, x % 1 < 0.4 ? graphite : alu, x, 0, d * 0.6, h * 0.515, 0.027, 'x')
      } else {
        for (let i = 0; i < 3; i++) {
          const r = [0.047, 0.028, 0.022][i],
            pipe = i === 0 ? (f === 'red' ? '#ae4831' : steel) : i === 1 ? graphite : alu
          const yy = (1 - i) * h * 0.4
          cyl(g, pipe, 0, yy, d * 0.7, r, w, 'x')
          for (let j = -w / 2 + 0.5; j < w / 2; j += 2.38) cyl(g, steel, j, yy, d * 0.7, r + 0.016, 0.078, 'x')
        }
        for (let j = -w / 2 + 0.47; j < w / 2; j += 2.38) box(g, graphite, j, 0, d * 0.7, 0.04, h + 0.1, d * 0.82)
      }
      break
    }
    case 'railing': {
      const yellow = pbr('#e0a526', 0.5, 0.4)
      cyl(g, yellow, 0, h / 2 - 0.025, d / 2, 0.025, w, 'x', 10)
      cyl(g, yellow, 0, 0, d / 2, 0.02, w, 'x', 10)
      const posts = Math.max(2, Math.round(w) + 1)
      for (let i = 0; i < posts; i++) {
        const x = (i / (posts - 1) - 0.5) * (w - 0.05)
        cyl(g, yellow, x, -0.012, d / 2, 0.025, h - 0.024, 'y', 10)
        box(g, graphite, x, b + 0.006, d / 2, 0.12, 0.012, 0.12)
      }
      box(g, graphite, 0, b + 0.05, d / 2, w, 0.1, 0.008)
      break
    }
    case 'mesh': {
      for (const i of [-1, 1]) {
        box(g, graphite, i * (w / 2 - 0.02), 0, d / 2, 0.04, h, d)
        box(g, graphite, 0, i * (h / 2 - 0.02), d / 2, w, 0.04, d)
      }
      const wires = sticker(
        'wire-mesh',
        256,
        256,
        (c) => {
          c.strokeStyle = '#7b8487'
          c.lineWidth = 3
          for (let i = 0; i <= 256; i += 16) {
            c.beginPath()
            c.moveTo(i, 0)
            c.lineTo(i, 256)
            c.moveTo(0, i)
            c.lineTo(256, i)
            c.stroke()
          }
        },
        true,
      )
      plane(g, wires, 0, 0, d / 2 + 0.001, w - 0.08, h - 0.08)
      plane(g, wires, 0, 0, d / 2 - 0.001, w - 0.08, h - 0.08).rotation.y = Math.PI
      break
    }
    case 'glasswall': {
      for (const i of [-1, 1]) {
        box(g, alu, i * (w / 2 - 0.02), 0, d / 2, 0.04, h, d)
        box(g, alu, 0, i * (h / 2 - 0.02), d / 2, w, 0.04, d)
      }
      box(g, alu, 0, -h * 0.12, d / 2, w - 0.06, 0.03, d * 0.7)
      plane(g, glass('#cfe3ee', 0.16), 0, 0, d / 2, w - 0.08, h - 0.08)
      break
    }
    default:
      box(
        g,
        f === 'green' ? '#34554a' : style === 'platform' ? steel : surface('wood', 1, 1, '#ffdaac'),
        0,
        0,
        d * 0.5,
        w,
        h,
        d,
        0.006,
      )
  }
}
function rubberPaint() {
  return pbr('#212324', 0.86, 0.04)
}
export function building(e: Part) {
  const s = specs[e.sku],
    g = group(),
    [w, h, d] = e.size || s.size!
  if (s.kind === 'furniture') {
    const [width, height, depth] = s.size!
    const shape = group(g)
    furnish(shape, e, width, height, depth)
    shape.scale.set(w / width, h / height, d / depth)
  } else structure(g, e, w, h, d)
  batch(g)
  return g
}
/**
 * The yard beyond the workshop. It used to be a photograph of a warehouse pasted on a cylinder,
 * which never matched the building's own walls or the sun. This is geometry: a sky dome with a real
 * gradient, a low industrial skyline around the horizon and a ground plane that meets the walls.
 * `day` moves the sun and the dome's colours between a bright afternoon and a dark yard.
 */
export function outside() {
  const g = group()
  // Sky dome: a vertex gradient rather than a bitmap, so it responds to the sun and the exposure.
  const sky = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false })
  const dome = new T.SphereGeometry(70, 32, 20)
  const position = dome.getAttribute('position')
  const colors = new Float32Array(position.count * 3)
  const zenith = new T.Color('#4d80ae'),
    horizon = new T.Color('#dbe6ea')
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 70
    const k = Math.max(0, Math.min(1, (y + 0.05) / 0.75))
    const c = horizon.clone().lerp(zenith, Math.pow(k, 0.75))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  dome.setAttribute('color', new T.BufferAttribute(colors, 3))
  const shell = new T.Mesh(dome, sky)
  shell.userData.skyShade = true
  g.add(shell)
  // Sun disc and glow, placed where the directional light comes from.
  const sun = new T.Mesh(
    new T.CircleGeometry(2.6, 32),
    new T.MeshBasicMaterial({ color: '#fff4d8', transparent: true, opacity: 0.9, fog: false, depthWrite: false }),
  )
  sun.position.set(-47, 22, -25).multiplyScalar(1.18)
  sun.lookAt(0, 0, 0)
  sun.userData.sun = true
  g.add(sun)
  const halo = new T.Mesh(
    new T.CircleGeometry(9, 32),
    new T.MeshBasicMaterial({ color: '#ffe6b0', transparent: true, opacity: 0.18, fog: false, depthWrite: false }),
  )
  halo.position.copy(sun.position)
  halo.lookAt(0, 0, 0)
  halo.userData.sun = true
  g.add(halo)
  // A low ring of industrial buildings, silos and trees beyond the yard fence.
  const far = group(g)
  // Distant, so they read as haze-lit blocks. Lit materials, so the yard goes dark at night while
  // their windows are what you actually see from inside.
  const haze = (color: string) => new T.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.18 })
  const tone = [haze('#c9c7bb'), haze('#b7ac9f'), haze('#c2c8c6'), haze('#a9b0ae')]
  // Lit windows in the distance: they stay readable in the dark.
  const windows = new T.MeshBasicMaterial({ color: '#8fb4c9', transparent: true, opacity: 0.62, fog: false })
  let a = 0.15
  const lid = haze('#d7d5c8')
  while (a < Math.PI * 1.9) {
    const radius = 46 + ((a * 7.3) % 7)
    const w = 10 + ((a * 13) % 13)
    const h = 4 + ((a * 5.1) % 7)
    const d = 5 + ((a * 3.7) % 6)
    const unit = group(far)
    unit.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius)
    unit.rotation.y = -a + Math.PI / 2
    box(unit, tone[Math.floor(a * 3) % 3], 0, h / 2, 0, w, h, d)
    box(unit, lid, 0, h + 0.06, 0, w + 0.5, 0.12, d + 0.5)
    // Rooftop plant and windows give the silhouettes some scale.
    if ((a * 10) % 3 < 1.4) box(unit, lid, w * 0.22, h + 0.9, 0, 1.6, 1.2, 1.8)
    const shade = windows
    for (let i = 0; i < Math.floor(w / 2.4); i++)
      plane(unit, shade, -w / 2 + 1.4 + i * 2.4, h * 0.62, d / 2 + 0.01, 1.2, 0.7)
    a += 0.14 + (a % 4) * 0.02
  }
  // A few trees and a bulk silo to break the roofline.
  for (const [x, z, s2] of [[-38, 22, 3.2], [-33, 30, 2.6], [30, 26, 3.6], [41, -8, 2.8], [-12, 42, 3]]) {
    const trunk = group(far)
    trunk.position.set(x, 0, z)
    cyl(trunk, haze('#6b5b48'), 0, s2 * 0.55, 0, 0.22, s2 * 1.1, 'y', 7)
    cyl(trunk, haze('#6f8060'), 0, s2 * 1.5, 0, s2 * 0.75, s2 * 1.3, 'y', 9)
  }
  for (const [x, z, h, r] of [[36, 34, 13, 2.4], [-42, -30, 10, 2.1]]) {
    const silo = group(far)
    silo.position.set(x, 0, z)
    cyl(silo, haze('#cfccbe'), 0, h / 2, 0, r, h, 'y', 18)
    cyl(silo, haze('#b8b5a6'), 0, h + 0.4, 0, r * 1.02, 0.8, 'y', 18)
  }
  // Ground that continues past the walls to meet the skyline.
  const ground = plane(g, surface('cement', 18, 18, '#9f9e93'), 0, -0.18, 0, 120, 120)
  ground.rotation.x = -quarter
  // The dome and the distant yard sit outside the sun's shadow frustum: keeping them out of the
  // shadow pass saves work on every frame where the shadow map is rebuilt.
  g.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = false
  })
  g.userData.sky = sky
  g.userData.ground = ground
  g.userData.sun = sun
  g.userData.halo = halo
  g.userData.shell = shell
  return g
}
/**
 * Dust in the air.
 *
 * Two things made this read as dirt on the lens rather than as motes in a room.
 *
 * The first was that it was *square*. `PointsMaterial` without a map draws an axis-aligned quad, so
 * every mote was a hard-edged little box, and at this size that is a single pixel of pure white —
 * indistinguishable from a dead pixel or a bit of dirt, and the most obvious speckle on screen. A
 * soft round sprite that fades to nothing at its edge reads as a lit particle instead.
 *
 * The second was that it was only repositioned a couple of times a second. The whole cloud jumped,
 * all at once, which looks like exactly what it was: a still image being shuffled. Dust hangs in
 * the air and drifts; here it now drifts continuously on the frame clock, slowly enough that no
 * single frame-to-frame step is visible.
 */
let moteMap: T.Texture | null = null
function moteSprite() {
  if (moteMap) return moteMap
  moteMap = canvasTexture(32, 32, (c) => {
    const image = c.createImageData(32, 32)
    for (let i = 0; i < 32 * 32; i++) {
      const x = (i % 32) - 15.5,
        y = (i >> 5) - 15.5,
        d = Math.sqrt(x * x + y * y) / 15.5
      // A gaussian falloff, clamped to zero well before the edge so the quad never shows.
      image.data[4 * i] = image.data[4 * i + 1] = image.data[4 * i + 2] = 255
      image.data[4 * i + 3] = 255 * Math.max(0, Math.exp(-3.4 * d * d) - 0.032)
    }
    c.putImageData(image, 0, 0)
  })
  return moteMap
}

export function dust() {
  const geo = new T.BufferGeometry(),
    points = []
  for (let i = 0; i < 425; i++) points.push(Math.random() * 11 - 6, Math.random() * 4, Math.random() * 12 - 5)
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  // A per-mote phase and rate, so the drift is not one rigid translation of the whole cloud.
  const drift = new Float32Array(425 * 2)
  for (let i = 0; i < 425; i++) {
    drift[i * 2] = Math.random() * Math.PI * 2
    drift[i * 2 + 1] = 0.55 + Math.random() * 0.9
  }
  geo.setAttribute('drift', new T.BufferAttribute(drift, 2))
  // The resting position of each mote. Sway is always measured from here and never accumulated, so
  // a long session cannot walk the cloud out of the room.
  geo.setAttribute('rest', new T.BufferAttribute(new Float32Array(points), 3))
  const p = new T.Points(
    geo,
    new T.PointsMaterial({
      map: moteSprite(),
      color: '#fff3d9',
      size: 0.011,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      // Additive would make overlapping motes pile into white blobs; normal blending keeps each
      // one a soft smudge, which is what a dust grain in a light beam looks like.
      sizeAttenuation: true,
    }),
  )
  p.frustumCulled = false
  return p
}
