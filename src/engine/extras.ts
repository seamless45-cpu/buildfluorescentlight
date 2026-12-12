import * as T from 'three'
import { specs, type Part } from '../game/catalog'
import {
  alu,
  basic,
  batch,
  box,
  brass,
  chrome,
  cyl,
  dark,
  graphite,
  group,
  ink,
  pbr,
  plane,
  ring,
  rubber,
  screw,
  steel,
  text,
  white,
} from './solids'
import { terminal, type View } from './electrics'

const red = pbr('#c8321f', 0.4, 0.1),
  yellow = pbr('#e7b622', 0.5, 0.08),
  plastic = pbr('#f1f0e9', 0.31, 0.04)

/** Controls and sources with their own construction. Returns false for everything else. */
export function special(g: T.Group, e: Part, mode: View) {
  const s = specs[e.sku],
    on = e.channels[0] > 0
  switch (s.style) {
    case 'ctrl16': {
      // Ceiling pull-cord switch: the cord hangs away from the mounting surface.
      cyl(g, plastic, 0, 0, 0.014, 0.036, 0.028, 'z', 28)
      cyl(g, plastic, 0, 0, 0.033, 0.03, 0.01, 'z', 28, 0.8)
      const drop = on ? 0.014 : 0
      cyl(g, white, 0, 0, 0.125 + drop, 0.0012, 0.18)
      cyl(g, red, 0, 0, 0.226 + drop, 0.007, 0.024, 'z', 12, 0.6)
      if (mode !== 'assembled') terminal(g, 0, 0.055, 0.002, 0.05, 3)
      break
    }
    case 'ctrl17': {
      // Key-operated switch with a removable brass key.
      box(g, steel, 0, 0, 0.004, 0.07, 0.07, 0.008, 0.004)
      box(g, graphite, 0, 0, 0.02, 0.06, 0.06, 0.026, 0.005)
      cyl(g, chrome, 0, 0, 0.037, 0.014, 0.012, 'z', 20)
      const key = group(g, 0, 0, 0.045)
      key.rotation.z = on ? 0 : -1.1
      box(key, brass, 0, 0, 0.008, 0.004, 0.012, 0.016)
      cyl(key, brass, 0, 0, 0.024, 0.011, 0.003, 'x', 14)
      plane(g, text(on ? 'ON' : 'OFF', white, dark, 2), 0, -0.022, 0.0335, 0.022, 0.009)
      for (const i of [-1, 1]) screw(g, i * 0.026, 0.026, 0.0331, 0.0022)
      if (mode !== 'assembled') terminal(g, 0, 0.05, 0.002, 0.05, 3)
      break
    }
    case 'ctrl18': {
      // Emergency stop: the mushroom head latches down when the circuit is broken.
      box(g, yellow, 0, 0, 0.03, 0.082, 0.082, 0.06, 0.006)
      cyl(g, ink, 0, 0, 0.064, 0.02, 0.008, 'z', 20)
      cyl(g, red, 0, 0, on ? 0.085 : 0.074, 0.027, 0.018, 'z', 24, 0.82)
      plane(g, text('EMERGENCY STOP', ink, '#e7b622', 7), 0, -0.031, 0.0605, 0.07, 0.01)
      for (const i of [-1, 1]) for (const j of [-1, 1]) screw(g, i * 0.034, j * 0.034, 0.0602, 0.0025)
      if (mode !== 'assembled') terminal(g, 0, 0.06, 0.002, 0.06, 4)
      break
    }
    case 'ctrl19': {
      // Rotary isolator with a padlockable handle.
      box(g, pbr('#aeb4b5', 0.5, 0.3), 0, 0, 0.035, 0.1, 0.14, 0.07, 0.006)
      cyl(g, yellow, 0, 0, 0.073, 0.034, 0.006, 'z', 28)
      const handle = group(g, 0, 0, 0.078)
      handle.rotation.z = on ? 0 : Math.PI / 2
      box(handle, red, 0, 0, 0.012, 0.018, 0.07, 0.024, 0.006)
      plane(g, text('I', ink, undefined, 1), 0, 0.048, 0.0705, 0.012, 0.014)
      plane(g, text('O', ink, undefined, 1), 0.04, 0, 0.0705, 0.012, 0.014)
      for (const i of [-1, 1]) cyl(g, graphite, i * 0.03, -0.075, 0.035, 0.008, 0.02, 'y', 10)
      if (mode !== 'assembled') terminal(g, 0, 0.09, 0.002, 0.08, 6)
      break
    }
    case 'ctrl20': {
      // Glass touch dimmer with a level bar.
      box(g, steel, 0, 0, 0.003, 0.084, 0.084, 0.006, 0.004)
      box(g, pbr('#0f1418', 0.08, 0.5), 0, 0, 0.011, 0.086, 0.086, 0.01, 0.004)
      const lit = Math.round(e.level * 7)
      for (let i = 0; i < 7; i++)
        box(g, on && i < lit ? basic('#9dff97') : graphite, 0, (i - 3) * 0.008, 0.0164, 0.022, 0.004, 0.0006)
      ring(g, steel, 0, 0, 0.0162, 0.031, 0.0008)
      if (mode !== 'assembled') terminal(g, 0, 0.056, 0.002, 0.05, 3)
      break
    }
    case 'outlet': {
      box(g, steel, 0, 0, 0.003, 0.084, 0.084, 0.006, 0.004)
      box(g, plastic, 0, 0, 0.011, 0.086, 0.086, 0.012, 0.005)
      for (const [x, y, w, h] of [
        [-0.011, -0.01, 0.007, 0.004],
        [0.011, -0.01, 0.007, 0.004],
        [0, 0.01, 0.004, 0.008],
      ])
        box(g, ink, x, y, 0.0172, w, h, 0.0006)
      box(g, on ? basic('#ff6a48') : red, 0.027, 0.028, 0.0185, 0.014, 0.011, 0.003, 0.001)
      if (mode !== 'assembled') terminal(g, 0, 0.056, 0.002, 0.05, 3)
      break
    }
    case 'generator': {
      // Portable generator in a tube frame. Height runs along the mounting normal.
      const w = 0.6,
        d = 0.44,
        h = 0.5
      for (const i of [-1, 1])
        for (const j of [-1, 1]) cyl(g, graphite, i * w * 0.5, j * d * 0.5, h * 0.5, 0.012, h, 'z', 8)
      for (const z of [0.02, h]) {
        for (const j of [-1, 1]) cyl(g, graphite, 0, j * d * 0.5, z, 0.012, w, 'x', 8)
        for (const i of [-1, 1]) cyl(g, graphite, i * w * 0.5, 0, z, 0.012, d, 'y', 8)
      }
      box(g, red, -0.08, 0, 0.37, 0.34, 0.34, 0.15, 0.03)
      cyl(g, ink, -0.08, 0, 0.452, 0.03, 0.014, 'z', 12)
      box(g, graphite, -0.1, 0, 0.165, 0.3, 0.3, 0.23, 0.02)
      for (let i = -3; i <= 3; i++) box(g, steel, -0.1 + i * 0.035, 0.152, 0.17, 0.006, 0.01, 0.2)
      cyl(g, steel, 0.12, 0, 0.17, 0.1, 0.16, 'x', 20)
      box(g, ink, 0.27, 0, 0.26, 0.03, 0.3, 0.22, 0.006)
      for (const j of [-1, 1]) box(g, plastic, 0.2865, j * 0.075, 0.29, 0.004, 0.05, 0.05)
      box(g, on ? basic('#aaf574') : red, 0.2865, 0, 0.2, 0.004, 0.034, 0.016)
      cyl(g, chrome, -0.27, 0.12, 0.2, 0.017, 0.2, 'x', 10)
      for (const i of [-1, 1])
        for (const j of [-1, 1]) cyl(g, rubber, i * w * 0.42, j * d * 0.5, 0.004, 0.03, 0.03, 'z', 10)
      plane(g, text('2200 W', white, '#c8321f', 4), -0.08, -0.171, 0.37, 0.16, 0.04).rotation.x = Math.PI / 2
      break
    }
    default:
      return false
  }
  batch(g)
  return true
}

// Stripe colour and add-on for each new ballast series: 1 cooling fins, 2 capacitor can.
const series: Record<string, [string, number]> = {
  potted: ['#111214', 0],
  leadlag: ['#d7d9da', 2],
  trigger: ['#e7b622', 0],
  coldrs: ['#3d7fd1', 1],
  estep: ['#e0762a', 0],
  ecomp: ['#3aa56b', 0],
  ewide: ['#3d7fd1', 0],
  eqp: ['#8a5bd1', 1],
  e6: ['#c8321f', 1],
}

/** Extra hardware on top of the shared ballast and starter constructions. */
export function decorate(g: T.Group, e: Part, mode: View) {
  const s = specs[e.sku],
    v = s.variant
  if (mode === 'open') return
  const lifted = mode === 'exploded'
  const mark = series[s.style]
  if (mark) {
    const elec = s.kind === 'electronic',
      scale = 1 + ((s.watts || 36) - 36) * 0.001
    const l =
      (elec
        ? [0.207, 0.232, 0.189, 0.14, 0.245, 0.254, 0.184, 0.21][(v - 9) % 8]
        : [0.092, 0.103, 0.115, 0.075, 0.196, 0.218, 0.149, 0.113, 0.166][v % 9]) * scale
    const w = elec ? 0.029 + 0.004 * (v % 4) : 0.036 + 0.003 * (v % 5),
      h = elec ? 0.023 + (v % 2) * 0.004 : 0.028 + 0.003 * (v % 4)
    const a = group(g, 0, 0, lifted ? h * 4.1 : 0),
      top = h + 0.003
    box(a, mark[0], -l * 0.445, 0, top + 0.0004, l * 0.05, w + 0.0012, 0.0012)
    for (const i of [-1, 1]) box(a, mark[0], -l * 0.445, i * (w * 0.5 + 0.0003), top - h * 0.5, l * 0.05, 0.0008, h)
    if (mark[1] === 1)
      for (let i = -5; i <= 5; i++)
        for (const j of [-1, 1])
          box(a, graphite, i * l * 0.07, j * (w * 0.5 + 0.003), top - h * 0.5, 0.004, 0.006, h * 0.84)
    if (mark[1] === 2) {
      // Power-factor capacitor strapped alongside the lagging winding.
      cyl(a, alu, l * 0.08, w * 0.5 + 0.019, 0.019, 0.016, l * 0.5, 'x', 18)
      for (const i of [-1, 1]) box(a, steel, l * 0.08 + i * l * 0.18, w * 0.5 + 0.019, 0.003, 0.012, 0.046, 0.004)
      cyl(a, ink, l * 0.33 + 0.004, w * 0.5 + 0.019, 0.019, 0.011, 0.008, 'x', 12)
    }
    return
  }
  if (!['st7', 'st8', 'st9', 'st10'].includes(s.style)) return
  const r = [0.0107, 0.0101, 0.0108, 0.0115, 0.012, 0.0103, 0.011][v % 7],
    h = [0.032, 0.029, 0.033, 0.035, 0.039, 0.029, 0.035][v % 7],
    z = lifted ? 0.044 : 0
  // Thermal starters have a four-pin base for the separate heater.
  if (s.style === 'st7') for (const i of [-1, 1]) cyl(g, chrome, 0, i * 0.0054, -0.002, 0.00135, 0.006)
  if (s.style === 'st8') for (const k of [0.55, 0.7]) ring(g, white, 0, 0, h * k + z, r + 0.0002, 0.0005)
  if (s.style === 'st9') cyl(g, red, 0, -r * 0.45, h + 0.0045 + z, 0.0032, 0.004, 'z', 12)
  if (s.style === 'st10') g.scale.setScalar(1.28)
}
