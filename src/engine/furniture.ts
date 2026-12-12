import { type Group } from 'three'
import type { Part } from '../game/catalog'
import {
  alu,
  box,
  chrome,
  cyl,
  dark,
  graphite,
  group,
  ink,
  metal,
  pbr,
  plane,
  ring,
  rubber,
  shadow,
  span,
  steel,
  surface,
  text,
  white,
} from './solids'

const red = pbr('#b53719', 0.38, 0.37),
  blue = pbr('#324456', 0.45, 0.35),
  orange = pbr('#da6420', 0.43, 0.33),
  wood = surface('wood', 1, 1, '#ffdbb4')

function parcel(g: Group, x: number, y: number, z: number, w: number, h: number, d: number, seed = 0) {
  const c = group(g, x, y, z)
  c.rotation.y = ((seed % 6) - 3) * 0.035
  const color = ['#ad7c50', '#b7966b', '#97724f', '#ddbb8c', '#ba875a'][seed % 5]
  box(c, color, 0, h / 2, 0, w, h, d)
  box(c, '#af915e', 0, h / 2, 0.001, w * 0.167, h + 0.002, d + 0.004)
  box(c, '#897055', 0, h * 0.992, 0, 0.008, 0.008, d)
  box(c, '#87674c', 0, 0.006, d / 2, w, 0.012, 0.005)
  plane(
    c,
    text(seed % 2 ? '||| || | ||' : '| || | |||', '#413c32', '#ebe4ca', 3),
    -w * 0.22,
    h * 0.58,
    d * 0.5 + 0.002,
    w * 0.25,
    h * 0.23,
  )
  plane(c, text('II', '#45392d', undefined, 1), w * 0.32, h * 0.26, d * 0.5 + 0.003, w * 0.15, h * 0.21)
}
function toolcase(g: Group, x: number, y: number, z: number, w: number, h: number, d: number) {
  box(g, ink, x, y + h / 2, z, w, h, d, 0.015)
  box(g, orange, x, y + h * 0.71, z, w + 0.005, h * 0.25, d + 0.006)
  box(g, dark, x, y + h, z, w * 0.33, h * 0.31, d * 0.23)
  for (const i of [-1, 1]) box(g, steel, x + i * w * 0.35, y + h * 0.67, z + d * 0.5, 0.037, 0.074, 0.015)
}
function cans(g: Group, x: number, y: number, z: number, n: number) {
  for (let i = 0; i < n; i++) {
    const u = x + i * 0.093,
      h = 0.165 + (i % 3) * 0.037
    cyl(g, alu, u, y + h / 2, z, 0.036, h, 'y', 12)
    cyl(g, i % 2 === 0 ? blue : red, u, y + h * 0.58, z, 0.037, h * 0.59, 'y', 12)
    cyl(g, i % 3 === 0 ? ink : white, u, y + h, z, 0.034, 0.038, 'y', 12)
  }
}
function drawers(
  g: Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  count: number,
  finish = red,
) {
  box(g, finish, x, y + h / 2, z, w, h, d, 0.012)
  box(g, ink, x, y + h / 2, z + d / 2, w - 0.048, h - 0.043, 0.009)
  const step = (h - 0.055) / count
  for (let i = 0; i < count; i++) {
    const yy = y + 0.03 + (i + 0.5) * step
    box(g, finish, x, yy, z + d * 0.5 + 0.012, w - 0.063, step - 0.009, 0.02)
    box(g, graphite, x, yy + step * 0.25, z + d * 0.5 + 0.032, w * 0.83, 0.026, 0.03)
    box(g, alu, x, yy + step * 0.33, z + d * 0.5 + 0.038, w * 0.83, 0.015, 0.028)
  }
}
export function furnish(g: Group, e: Part, w: number, h: number, d: number) {
  const a = w / 2,
    b = d / 2,
    f = e.finish
  if (!['rack', 'shelf'].includes(e.sku)) {
    shadow(g, 0, 0.006, 0, w + 0.88, d + 1.04, 0.78, true)
    shadow(g, 0, 0.005, 0, w * 1.65, d * 1.55, 0.77, true)
  }
  switch (e.sku) {
    case 'bench':
    case 'table': {
      const bench = e.sku === 'bench'
      box(g, wood, 0, h - 0.036, 0, w, 0.072, d, 0.009)
      box(g, blue, 0, h - 0.119, 0, w - 0.042, 0.091, d - 0.055)
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          const x = i * (a - 0.08),
            z = j * (b - 0.067)
          box(g, blue, x, h * 0.47, z, 0.082, h * 0.94, 0.082)
          box(g, rubber, x, 0.025, z, 0.088, 0.05, 0.089)
          shadow(g, x, 0.008, z, 0.4, 0.4, 0.72, true)
        }
      if (bench) {
        box(g, graphite, 0, 0.195, 0, w - 0.14, 0.06, d - 0.13)
        drawers(g, -a * 0.606, 0.224, 0.014, w * 0.334, h - 0.38, d - 0.11, 4, blue)
        drawers(g, a * 0.606, 0.224, 0.014, w * 0.334, h - 0.38, d - 0.11, 4, blue)
        parcel(g, 0, 0.23, 0.01, w * 0.187, 0.268, d * 0.71, 5)
        if (f === 'lathe') {
          box(g, blue, -0.27, h + 0.124, 0.01, 0.83, 0.24, 0.44)
          box(g, blue, -0.47, h + 0.34, 0, 0.411, 0.45, 0.35)
          cyl(g, chrome, -0.163, h + 0.41, 0, 0.14, 0.24, 'x')
          cyl(g, graphite, 0.123, h + 0.411, 0, 0.072, 0.48, 'x')
          ring(g, steel, -0.42, h + 0.23, 0.274, 0.119, 0.014)
        } else toolcase(g, -a * 0.7, h, -0.041, 0.49, 0.217, 0.296)
        cans(g, a * 0.58, h, -0.125, 5)
        box(g, ink, 0.03, h + 0.011, 0.132, 0.62, 0.02, 0.302)
        box(g, metal, -0.09, h + 0.025, 0.132, 0.34, 0.011, 0.128)
        for (const i of [-1, 1]) box(g, graphite, 0.38 + i * 0.014, h + 0.076, 0.286, 0.023, 0.15, 0.13)
      }
      break
    }
    case 'cabinet': {
      const paint = f === 'blue' ? blue : red
      drawers(g, 0, 0.136, 0, w, h - 0.208, d, 6, paint)
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          cyl(g, graphite, i * a * 0.79, 0.078, j * b * 0.78, 0.075, 0.052, 'z')
          cyl(g, alu, i * a * 0.79, 0.078, j * b * 0.78, 0.033, 0.056, 'z')
        }
      box(g, rubber, 0, h - 0.037, 0, w + 0.035, 0.074, d + 0.03, 0.023)
      toolcase(g, -a * 0.33, h, -b * 0.16, w * 0.54, 0.165, d * 0.53)
      cans(g, w * 0.24, h, -b * 0.25, 2)
      plane(g, text('LUMEN', '#f3ebd8', '#282d31', 4), -0.19, h - 0.161, b + 0.064, 0.141, 0.039)
      break
    }
    case 'shelves': {
      for (const i of [-1, 1]) {
        for (const j of [-1, 1]) {
          box(g, blue, i * a, h / 2, j * b, 0.059, h, 0.066)
          for (let k = 0; k < 13; k++) box(g, ink, i * a, k * 0.075 * h + 0.04, j * b + 0.033, 0.02, 0.047, 0.004)
        }
        span(g, steel, [-a * i, 0.09, -b], [a * i, h - 0.16, -b], 0.026, 0.024)
      }
      for (let k = 0; k <= 4; k++) {
        const y = 0.166 + (k * (h - 0.376)) / 4
        box(g, metal, 0, y, 0, w, 0.07, d)
        for (const i of [-1, 1]) box(g, orange, 0, y, i * b, w + 0.009, 0.088, 0.052)
        if (k % 3 === 0) {
          parcel(g, -w * 0.29, y + 0.039, 0, w * 0.37, 0.353, d * 0.9, k + 3)
          parcel(g, 0.016, y + 0.039, 0.036, w * 0.194, 0.31, d * 0.78, k + 1)
          if (k === 3) toolcase(g, w * 0.31, y + 0.039, 0.024, w * 0.27, 0.27, d * 0.81)
          else parcel(g, w * 0.32, y + 0.039, 0.036, w * 0.31, 0.36, d * 0.79, k + 3)
        } else if (k === 2) {
          for (let j = 0; j < 4; j++) {
            const x = w * (j - 1.5) * 0.24
            box(g, j % 2 ? blue : graphite, x, y + 0.184, 0, w * 0.22, 0.31, d * 0.87)
            box(g, j % 2 ? graphite : blue, x, y + 0.328, 0, w * 0.23, 0.043, d * 0.914)
            box(g, '#e3dac1', x, y + 0.218, d * 0.444, 0.13, 0.06, 0.006)
          }
        } else if (k === 1) {
          cans(g, -w * 0.44, y + 0.054, 0.041, 6)
          toolcase(g, -0.082, y + 0.04, 0, w * 0.271, 0.286, d * 0.82)
          for (const i of [-1, 0, 1]) ring(g, i === 0 ? orange : ink, w * 0.33, y + 0.224, i * 0.071, 0.164, 0.036)
        } else {
          parcel(g, -w * 0.13, y + 0.041, 0.016, w * 0.31, 0.27, d * 0.69, 3)
          parcel(g, w * 0.26, y + 0.041, -0.026, w * 0.29, 0.38, d * 0.79, 6)
        }
        box(g, white, -w * 0.32, y, b + 0.029, 0.13, 0.054, 0.009)
      }
      break
    }
    case 'locker': {
      const shade = f === 'light' ? pbr('#c1c5c4') : pbr('#52626b')
      box(g, graphite, 0, h * 0.5, 0, w, h, d)
      for (const i of [-1, 1]) {
        const x = i * w * 0.25
        box(g, shade, x, h * 0.51, b, w * 0.49, h * 0.956, 0.034)
        box(g, ink, x - w * 0.149, h * 0.51, b + 0.03, 0.038, 0.206, 0.037)
        box(g, white, x, h * 0.926, b + 0.019, 0.119, 0.05, 0.005)
        for (const pos of [0.08, 0.81])
          for (let k = 0; k < 4; k++) box(g, dark, x, h * pos + k * 0.036, b + 0.025, w * 0.306, 0.011, 0.024)
      }
      break
    }
    case 'rack': {
      box(g, graphite, 0, 0, d * 0.5, w + 0.061, h + 0.042, d, 0.018)
      plane(g, surface('tools', 1, 1, '#ffffff', 0.47, 0.32), 0, 0, d + 0.002, w, h)
      break
    }
    case 'shelf': {
      box(g, metal, 0, 0, 0, w, h, d)
      for (const j of [-1, 1]) span(g, steel, [a * 0.86 * j, -0.32, -b], [a * 0.86 * j, 0, b * 0.82], 0.022, 0.026)
      parcel(g, -a * 0.62, h / 2, 0, 0.44, 0.221, d * 0.78, 4)
      cans(g, 0.01, h / 2, 0, 5)
      break
    }
    case 'cartons': {
      parcel(g, 0, 0, 0, w, h * 0.577, d, 3)
      parcel(g, 0.022, h * 0.582, 0, w * 0.75, h * 0.416, d * 0.79, 6)
      break
    }
    case 'stool': {
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          span(g, steel, [i * a * 0.84, 0, j * b * 0.84], [i * a * 0.48, h - 0.015, j * b * 0.48], 0.018)
      ring(g, steel, 0, h * 0.34, 0, a * 0.89, 0.012, 'y')
      cyl(g, graphite, 0, h - 0.051, 0, a, 0.073, 'y', 32)
      cyl(g, rubber, 0, h - 0.013, 0, a, 0.043, 'y', 32)
      break
    }
    case 'ladder': {
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          span(g, i === 1 ? orange : alu, [a * i, 0, b * j], [a * i, h, 0.032 * j], 0.068, 0.081)
          box(g, rubber, a * i, 0.048, b * j, 0.08, 0.096, 0.083)
        }
      for (let i = 1; i < 7; i++) box(g, steel, 0, (h * i) / 7, b * (1 - i / 7), w, 0.05, 0.126)
      box(g, ink, 0, h, 0, w + 0.024, 0.091, 0.22)
      break
    }
    case 'pallet': {
      for (let i = -1; i <= 1; i++) box(g, wood, a * 0.9 * i, h / 2, 0, 0.112, h * 0.76, d)
      for (let j = 0; j < 6; j++) box(g, wood, 0, h * 0.888, (d * (j - 2.5)) / 6, w, h * 0.209, d / 7)
      break
    }
    case 'drum': {
      cyl(g, blue, 0, h / 2, 0, a, h, 'y', 28)
      for (const y of [0.03, 0.34, 0.66, 0.97]) ring(g, blue, 0, h * y, 0, a * 1.005, 0.012, 'y')
      cyl(g, graphite, 0, h + 0.001, 0, a * 0.95, 0.004, 'y', 28)
      cyl(g, steel, a * 0.5, h + 0.007, 0, 0.03, 0.012, 'y', 12)
      plane(g, text('OIL', '#f2efe6', undefined, 2), 0, h * 0.5, a + 0.002, a * 0.9, a * 0.42)
      break
    }
    case 'cone': {
      box(g, rubber, 0, 0.02, 0, w, 0.04, d, 0.01)
      cyl(g, orange, 0, h * 0.5 + 0.02, 0, a * 0.72, h - 0.04, 'y', 20, 0.14)
      cyl(g, white, 0, h * 0.58, 0, a * 0.447, h * 0.2, 'y', 20, 0.715)
      break
    }
    case 'extinguisher': {
      cyl(g, red, 0, h * 0.42, 0, a * 0.8, h * 0.8, 'y', 20)
      cyl(g, red, 0, h * 0.855, 0, a * 0.8, h * 0.07, 'y', 20, 0.45)
      cyl(g, ink, 0, h * 0.92, 0, a * 0.3, h * 0.07, 'y', 12)
      box(g, ink, a * 0.25, h * 0.975, 0, a * 1.1, 0.02, 0.03)
      span(g, rubber, [-a * 0.3, h * 0.9, 0], [-a * 0.86, h * 0.5, 0], 0.012)
      cyl(g, ink, 0, 0.012, 0, a * 0.82, 0.024, 'y', 20)
      plane(g, text('FIRE', '#fff6ee', undefined, 2), 0, h * 0.5, a * 0.81, a * 0.9, a * 0.42)
      break
    }
    case 'desk': {
      box(g, surface('wood', 1, 1, '#e9dcc6', 0.5), 0, h - 0.018, 0, w, 0.036, d, 0.006)
      for (const i of [-1, 1]) box(g, graphite, i * (a - 0.03), h * 0.48, 0, 0.04, h * 0.93, d * 0.86)
      box(g, graphite, 0, h * 0.6, -b * 0.8, w - 0.08, h * 0.5, 0.018)
      drawers(g, a * 0.62, 0.1, 0.02, w * 0.26, h - 0.17, d * 0.8, 3, pbr('#c9cdd0', 0.5, 0.3))
      box(g, ink, -a * 0.2, h + 0.25, -b * 0.35, 0.52, 0.31, 0.02, 0.006)
      box(g, pbr('#1c2733', 0.2, 0.3), -a * 0.2, h + 0.25, -b * 0.35 + 0.011, 0.49, 0.28, 0.002)
      box(g, graphite, -a * 0.2, h + 0.05, -b * 0.37, 0.05, 0.1, 0.03)
      box(g, graphite, -a * 0.2, h + 0.008, -b * 0.32, 0.2, 0.012, 0.15)
      box(g, ink, -a * 0.2, h + 0.012, b * 0.25, 0.42, 0.016, 0.13, 0.004)
      break
    }
    case 'chair': {
      const fabric = pbr('#2b3a4a', 0.9, 0)
      for (let i = 0; i < 5; i++) {
        const t = (i / 5) * Math.PI * 2,
          x = Math.cos(t) * a * 0.9,
          z = Math.sin(t) * a * 0.9
        span(g, graphite, [0, 0.07, 0], [x, 0.045, z], 0.016)
        cyl(g, ink, x, 0.025, z, 0.025, 0.03, 'x', 10)
      }
      cyl(g, chrome, 0, h * 0.25, 0, 0.022, h * 0.38, 'y', 10)
      box(g, fabric, 0, h * 0.47, 0, w * 0.8, 0.07, d * 0.78, 0.03)
      box(g, fabric, 0, h * 0.78, -b * 0.7, w * 0.74, h * 0.4, 0.06, 0.028)
      span(g, graphite, [0, h * 0.46, -b * 0.5], [0, h * 0.62, -b * 0.72], 0.02)
      break
    }
    case 'filing': {
      drawers(g, 0, 0, 0, w, h, d, 4, pbr('#9aa3a6', 0.45, 0.5))
      break
    }
    case 'press': {
      box(g, graphite, 0, 0.03, 0, w * 0.9, 0.06, d * 0.8, 0.01)
      cyl(g, steel, 0, h * 0.5, -b * 0.45, 0.04, h * 0.95, 'y', 14)
      box(g, blue, 0, h * 0.9, -b * 0.05, w * 0.5, h * 0.14, d * 0.85, 0.02)
      cyl(g, graphite, 0, h * 0.9, -b * 0.85, 0.09, h * 0.13, 'y', 16)
      cyl(g, chrome, 0, h * 0.77, b * 0.3, 0.02, h * 0.12, 'y', 10)
      cyl(g, steel, 0, h * 0.7, b * 0.3, 0.006, h * 0.08, 'y', 8)
      box(g, graphite, 0, h * 0.55, b * 0.2, w * 0.56, 0.03, d * 0.5)
      for (const i of [0, 1, 2]) {
        const t = i * 2.09
        span(
          g,
          steel,
          [a * 0.52, h * 0.88, b * 0.1],
          [a * 0.52, h * 0.88 + Math.cos(t) * 0.13, b * 0.1 + Math.sin(t) * 0.13],
          0.006,
        )
      }
      break
    }
    case 'compressor': {
      cyl(g, red, 0, h * 0.36, 0, d * 0.42, w * 0.86, 'x', 22)
      for (const i of [-1, 1]) {
        cyl(g, red, i * w * 0.45, h * 0.36, 0, d * 0.36, 0.06, 'x', 22)
        box(g, graphite, i * a * 0.6, 0.06, 0, 0.05, 0.12, d * 0.9)
        cyl(g, rubber, i * a * 0.6, 0.07, b * 0.9, 0.07, 0.04, 'z', 14)
      }
      box(g, graphite, -a * 0.25, h * 0.74, 0, w * 0.3, h * 0.28, d * 0.6, 0.01)
      cyl(g, steel, a * 0.3, h * 0.78, 0, d * 0.3, 0.05, 'z', 18)
      box(g, ink, a * 0.3, h * 0.72, 0, 0.16, h * 0.3, 0.2, 0.01)
      span(g, ink, [-a * 0.9, h * 0.6, 0], [-a * 0.9, h * 0.95, 0], 0.012)
      box(g, ink, -a * 0.9, h * 0.97, 0, 0.03, 0.03, d * 0.7)
      break
    }
    case 'sawhorse': {
      box(g, wood, 0, h - 0.045, 0, w, 0.09, 0.09)
      for (const i of [-1, 1]) {
        for (const j of [-1, 1]) span(g, wood, [i * a * 0.8, h - 0.09, j * 0.02], [i * a * 0.86, 0, j * b], 0.05, 0.04)
        box(g, wood, i * a * 0.83, h * 0.35, 0, 0.03, 0.07, d * 0.6)
      }
      break
    }
    case 'bin': {
      const green = pbr('#2f6b45', 0.6, 0.05)
      box(g, green, 0, h * 0.5 + 0.03, 0, w * 0.92, h * 0.86, d * 0.82, 0.03)
      box(g, pbr('#27583a', 0.6, 0.05), 0, h * 0.96, 0, w, 0.05, d * 0.95, 0.02)
      for (const i of [-1, 1]) cyl(g, rubber, i * a * 0.86, 0.1, -b * 0.72, 0.1, 0.05, 'x', 16)
      cyl(g, steel, 0, 0.1, -b * 0.72, 0.012, w * 0.8, 'x', 8)
      cyl(g, green, 0, h * 0.93, -b * 0.96, 0.018, w * 0.8, 'x', 10)
      break
    }
    case 'sofa': {
      const fabric = pbr('#59626e', 0.95, 0),
        cushion = pbr('#646e7b', 0.95, 0)
      box(g, fabric, 0, h * 0.3, b * 0.08, w, h * 0.34, d * 0.84, 0.05)
      box(g, fabric, 0, h * 0.68, -b * 0.72, w, h * 0.62, d * 0.26, 0.06)
      for (const i of [-1, 1]) box(g, fabric, i * (a - 0.09), h * 0.48, 0, 0.18, h * 0.5, d, 0.06)
      for (const i of [-1, 0, 1]) box(g, cushion, i * w * 0.28, h * 0.52, b * 0.12, w * 0.27, h * 0.14, d * 0.66, 0.04)
      for (const i of [-1, 1]) for (const j of [-1, 1]) box(g, ink, i * a * 0.85, 0.03, j * b * 0.8, 0.05, 0.06, 0.05)
      break
    }
    case 'truck': {
      for (const i of [-1, 1]) {
        span(g, red, [i * a * 0.7, 0.12, -b * 0.3], [i * a * 0.7, h, -b * 0.75], 0.016)
        cyl(g, rubber, i * a * 0.92, 0.12, -b * 0.3, 0.12, 0.06, 'x', 18)
        cyl(g, steel, i * a * 0.92, 0.12, -b * 0.3, 0.05, 0.064, 'x', 10)
      }
      for (const y of [0.3, 0.55, 0.8, 1])
        cyl(g, red, 0, 0.12 + (h - 0.12) * y, -b * 0.3 - b * 0.45 * y, 0.014, w * 0.7, 'x', 8)
      box(g, steel, 0, 0.012, b * 0.25, w * 0.86, 0.012, d * 0.6)
      cyl(g, steel, 0, 0.12, -b * 0.3, 0.012, w * 0.9, 'x', 8)
      break
    }
    case 'reel': {
      for (const i of [-1, 1]) cyl(g, wood, i * a, h / 2, 0, h / 2, 0.056, 'x', 32)
      cyl(g, graphite, 0, h / 2, 0, 0.296, w, 'x')
      for (let i = 1; i <= 14; i++) ring(g, orange, (w * i) / 15 - a, h * 0.5, 0, 0.297, 0.019, 'x')
      break
    }
  }
}
