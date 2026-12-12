import * as T from 'three'
import { type Spec, type Part, specs, isStarter } from '../game/catalog'
import {
  alu,
  ball,
  basic,
  batch,
  box,
  brass,
  chrome,
  copper,
  curve,
  cyl,
  dark,
  glass,
  graphite,
  group,
  ink,
  pbr,
  plane,
  ring,
  screw,
  span,
  steel,
  sticker,
  text,
  white,
  type Paint,
} from './solids'

export type View = 'assembled' | 'open' | 'exploded'
const plastic = pbr('#f1f0e9', 0.31, 0.04),
  coil = pbr(copper, 0.29, 0.72),
  ochre = '#efb83a'
function plateLabel(s: Spec) {
  const electronic = s.kind === 'electronic'
  return sticker(s.sku + '-technical', 1024, 376, (c) => {
    c.fillStyle = '#f4f3e9'
    c.fillRect(0, 0, 1024, 376)
    c.fillStyle = ['#222932', '#235377', '#2c3234'][s.variant % 3]
    c.fillRect(16, 16, 992, 82)
    c.fillStyle = 'white'
    c.font = 'italic 900 62px Arial'
    c.fillText(s.make.toUpperCase(), 32, 80)
    c.font = 'bold 47px monospace'
    c.fillText(s.model, 586, 77, 395)
    c.fillStyle = '#15191e'
    c.font = 'bold 43px Arial'
    c.fillText(`${s.lamps} x ${s.tube}  ${s.watts} W   ${s.start?.toUpperCase()} START`, 34, 158, 923)
    c.font = '36px monospace'
    c.fillText('220-240 V ~  50/60 Hz', 34, 217)
    c.fillText(electronic ? 'HF CONTROL GEAR' : 'MAGNETIC BALLAST', 34, 265)
    c.font = 'bold 31px monospace'
    c.fillText('IN   1  2', 34, 345)
    c.fillText('OUT  A  B  C  D', 709, 345, 263)
    c.fillRect(32, 288, 950, 3)
    c.fillRect(566, 178, 3, 107)
    c.font = 'bold 38px Arial'
    c.fillText(s.dim ? 'DIM   1-100 %' : 'FIXED OUTPUT', 603, 214)
    for (let i = 0; i < 68; i++) c.fillRect(600 + i * 5, 232, i % 4 === 1 ? 1 : 3, 42)
    c.font = '26px monospace'
    c.fillText('Class I    tc 75 C', 311, 342)
  })
}
export function terminal(
  g: T.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  n = 3,
  col: Paint = plastic,
  detail = true,
) {
  const step = w / n
  box(g, col, x, y, z + 0.005, w, 0.012, 0.01, 0.0006)
  for (let i = 0; i < n; i++) {
    const k = x - w / 2 + step * (i + 0.5)
    cyl(g, ink, k, y, z + 0.0101, step * 0.29, 0.0002, 'z', 12)
    cyl(g, dark, k, y - 0.0061, z + 0.004, step * 0.28, 0.0002, 'y', 10)
    if (detail) {
      screw(g, k, y, z + 0.01012, step * 0.24)
      plane(g, text(String(i + 1), ink, '#e9dfb4', 1), k, y + 0.009, z + 0.01, step * 0.72, 0.0051)
    }
  }
}
function transformer(g: T.Group, x: number, y: number, z: number, width: number, wrap: Paint, turns: number) {
  const core = group(g, x, y, z),
    r = width / 2
  box(core, graphite, 0, 0, 0, width * 0.97, width * 0.86, width * 0.87)
  for (const i of [-1, 1]) {
    box(core, ink, r * i, 0, 0, 0.074 * width, width, width)
    box(core, wrap, 0, i * r * 0.77, 0, width * 0.94, width * 0.32, width * 0.53)
  }
  for (let i = 0; i < turns; i++)
    ring(core, coil, (i / (turns - 1) - 0.5) * width * 0.74, 0, 0, r * 0.88, (r * 0.86) / turns, 'x', 16)
}
function circuitBoard(g: T.Group, l: number, w: number, v: number) {
  const colour = ['#174d3c', '#226551', '#25614a', '#204858'][v % 4]
  box(g, colour, 0, 0, 0, l, w, 0.0014, 0.0004)
  const chip = group(g)
  chip.scale.set(l / 0.18, w / 0.036, Math.min(w / 0.036, l / 0.118))
  for (let i = 0; i < 19; i++) {
    const x = (i - 9) * 0.009,
      y = Math.sin(i * 1.7 + v) * 0.009
    box(chip, '#40916d', x, y, 0.00085, 0.00057, 0.015, 0.00016)
    box(chip, '#3a926a', x + 0.0045, y + 0.007, 0.00085, 0.009, 0.00058, 0.00017)
    for (const j of [0, 1]) cyl(chip, alu, x, y + j * 0.01 - 0.005, 0.00084, 0.00076, 0.0005)
    box(chip, ink, x, -0.014, 0.002, 0.0044, 0.002, 0.002)
    for (const j of [-1, 1]) box(chip, chrome, x + 0.0022 * j, -0.014, 0.002, 0.001, 0.002, 0.002)
  }
  const dir = v % 2 ? 1 : -1
  transformer(chip, -0.022 * dir, 0.001, 0.009, 0.017, ochre, 10)
  if (v % 3) transformer(chip, 0.039 * dir, 0.002, 0.008, 0.014, '#d7812b', 8)
  for (let i = 0; i < 3 + (v % 3); i++) {
    const x = (-0.08 + 0.011 * i) * dir,
      y = i % 2 ? 0.006 : -0.006
    cyl(chip, i % 2 === 0 ? ink : '#123766', x, y, 0.01, 0.0062, 0.018)
    cyl(chip, alu, x, y, 0.0191, 0.0054, 0.00034)
    for (const j of [0, 1]) box(chip, dark, x, y, 0.01938, 0.00052, 0.008, 0.00021).rotation.z = (j * Math.PI) / 2
  }
  for (let i = 0; i < 2; i++) {
    const x = (0.002 + i * 0.016) * dir
    box(chip, ink, x, 0, 0.0037, 0.011, 0.008, 0.005)
    box(chip, '#a93c26', x, 0.011, 0.006, 0.01, 0.005, 0.01)
    for (let j = -2; j <= 2; j++) box(chip, steel, x + j * 0.002, 0, 0.002, 0.00085, 0.013, 0.0013)
  }
  const c = group(chip, dir * 0.062, 0, 0.006)
  ring(c, ochre, 0, 0, 0, 0.0095, 0.0038)
  for (let i = 0; i < 19; i++) {
    const angle = (i / 19) * Math.PI * 2
    ring(c, coil, Math.cos(angle) * 0.0095, Math.sin(angle) * 0.0095, 0, 0.004, 0.00075, 'x', 10).rotation.set(
      0,
      Math.PI * 0.5,
      angle,
      'ZXY',
    )
  }
  for (let i = 0; i < 6; i++) box(chip, alu, dir * (0.079 + i * 0.0018), 0, 0.008, 0.0008, 0.024, 0.013)
  terminal(chip, -0.043 * dir, 0.011, 0.001, 0.013, 2, plastic, false)
}

export function ballast(g: T.Group, s: Spec, mode: View, detail: boolean) {
  const elec = s.kind === 'electronic',
    v = s.variant,
    open = mode !== 'assembled',
    explode = mode === 'exploded',
    bare = ['copper', 'iron'].includes(s.sku)
  const l =
    (elec
      ? [0.207, 0.232, 0.189, 0.14, 0.245, 0.254, 0.184, 0.21][v - 9]
      : [0.092, 0.103, 0.115, 0.075, 0.196, 0.218, 0.149, 0.113, 0.166][v]) *
    (1 + ((s.watts || 36) - 36) * 0.001)
  const w = elec ? 0.029 + 0.004 * (v % 4) : 0.036 + 0.003 * (v % 5),
    h = elec ? 0.023 + (v % 2) * 0.004 : 0.028 + 0.003 * (v % 4)
  const skin = elec
    ? [plastic, alu, pbr('#40546a'), pbr('#c5c1b1')][v % 4]
    : [alu, graphite, pbr('#8a918c'), pbr('#dbd6c4')][v % 4]
  box(g, steel, 0, 0, 0.0015, l + 0.045, w, 0.003, detail ? 0.0014 : 0)
  for (const i of [-1, 1]) {
    const x = i * (l / 2 + 0.016)
    box(g, alu, x, 0, 0.002, 0.017, w * 0.82, 0.003)
    cyl(g, ink, x, 0, 0.00372, 0.0033, 0.00031)
    if (detail) ring(g, chrome, x, 0, 0.0038, 0.0034, 0.00036)
    if (i === -1 || elec || s.lamps! > 1) {
      const t = group(g, i * (l / 2 + 0.0052), 0, h * 0.24)
      t.rotation.z = (i * Math.PI) / 2
      terminal(t, 0, 0, 0, w * 0.88, i === -1 ? 3 : 4, v % 3 === 0 ? '#e48239' : i === -1 ? plastic : blueGrey, detail)
    }
  }
  if (open || bare) {
    if (elec) {
      const pcb = group(g, 0, 0, explode ? h * 1.56 : 0.005)
      circuitBoard(pcb, l * 0.97, w * 0.91, v)
    } else {
      const core = group(g, 0, 0, explode ? h * 1.39 : h * 0.54)
      const cl = Math.min(l * 0.84, 0.124)
      box(core, graphite, 0, 0, 0, cl, w * 0.91, h * 0.77)
      if (detail || bare) {
        for (let i = 0; i < 18; i++) {
          box(core, i % 2 ? steel : graphite, 0, 0, (i - 8.5) * h * 0.044, cl + 0.0008, w * 0.93, h * 0.034)
        }
        for (const i of [-1, 1]) {
          box(core, '#efc780', i * cl * 0.24, 0, 0, 0.0027, w * 0.98, h * 0.89)
          box(core, graphite, i * cl * 0.42, 0, 0, 0.0042, w, h * 0.93)
        }
        const turns = group(core, 0, 0, explode ? 0.044 : 0)
        turns.scale.y = w / h
        for (let i = 0; i < 23; i++) ring(turns, coil, cl * (i - 11) * 0.018, 0, 0, h * 0.48, 0.00078, 'x', 20)
        if (v === 6 || v === 4) cyl(core, '#ceb99a', cl * 0.5 + 0.009, 0, 0, 0.008, w * 0.76, 'y')
      }
    }
  }
  if (!open || explode) {
    const shell = group(g, 0, 0, explode ? h * 4.1 : 0)
    if (!bare) box(shell, skin, 0, 0, h * 0.5 + 0.003, l, w, h, detail ? 0.0026 : 0)
    else for (const i of [-1, 1]) box(shell, skin, i * l * 0.36, 0, h * 0.54, l * 0.158, w + 0.002, h + 0.002)
    for (const i of [-1, 1]) {
      if (!bare) {
        box(shell, v % 2 === 0 ? dark : steel, i * (l * 0.5 - 0.002), 0, h * 0.5 + 0.003, 0.0044, w + 0.001, h + 0.0009)
        box(shell, alu, 0, i * w * 0.5, 0.007, l, 0.0007, 0.0014)
      }
      if (detail) for (const j of [-1, 1]) screw(shell, i * l * 0.424, j * (w * 0.35), h + 0.00325, 0.00172)
    }
    if (detail || !bare) {
      const thing = group(shell, bare ? l * 0.27 : 0, 0, h + 0.00345)
      if (bare) {
        thing.rotation.z = Math.PI * 0.5
        box(thing, alu, 0, 0, -0.001, w, 0.025, 0.001)
      }
      plane(thing, plateLabel(s), 0, 0, 0, bare ? w * 0.92 : Math.min(l * 0.77, w * 3.68), bare ? 0.023 : w * 0.899)
    }
  }
  batch(g)
}
const blueGrey = pbr('#4b6374', 0.51, 0.12)
export function starter(g: T.Group, s: Spec, mode: View, detail: boolean) {
  const v = s.variant,
    elec = s.kind === 'starter',
    r = [0.0107, 0.0101, 0.0108, 0.0115, 0.012, 0.0103, 0.011][v],
    h = [0.032, 0.029, 0.033, 0.035, 0.039, 0.029, 0.035][v]
  const skin = pbr(s.color!, elec ? 0.24 : 0.36, 0.04),
    open = mode !== 'assembled',
    exploded = mode === 'exploded'
  cyl(g, dark, 0, 0, 0.0017, r, 0.0034)
  for (const i of [-1, 1]) {
    cyl(g, chrome, i * 0.0054, 0, -0.002, 0.00135, 0.006)
    cyl(g, steel, i * 0.0054, 0, -0.0048, 0.00196, 0.0014)
    if (detail) cyl(g, brass, i * 0.0054, 0, 0.003, 0.0021, 0.001)
  }
  if (open) {
    if (elec) {
      const pcb = group(g, 0, 0, 0.017)
      pcb.rotation.y = Math.PI / 2
      pcb.scale.set(0.84, 1, 0.47)
      circuitBoard(pcb, 0.03, 0.016, v)
    } else {
      cyl(g, glass('#c0e3ed', 0.32), 0, 0, 0.017, 0.0057, 0.021, 'z', 36)
      ball(g, glass('#daeef8', 0.38), 0, 0, 0.0275, 0.00569, 0.00569, 0.0045)
      cyl(g, glass('#c7d8d9', 0.59), 0, 0, 0.007, 0.006, 0.003)
      for (const i of [-1, 1]) {
        span(g, brass, [i * 0.0054, 0, 0.003], [i * 0.0027, 0, 0.009], 0.00056)
        cyl(g, steel, i * 0.0027, 0, 0.0155, 0.00046, 0.015)
      }
      curve(
        g,
        chrome,
        [
          [-0.0027, 0, 0.022],
          [-0.0024, 0, 0.0255],
          [0.0005, 0, 0.025],
          [0.001, 0, 0.019],
        ],
        0.00064,
      )
      ball(g, alu, 0.0012, 0, 0.019, 0.00086)
      ball(g, alu, 0.00268, 0, 0.019, 0.00086)
      box(g, '#d38939', 0.0057, 0.0042, 0.013, 0.0054, 0.0038, 0.015, 0.0011)
      span(g, brass, [0.0054, 0, 0.003], [0.006, 0.004, 0.01], 0.00032)
      span(g, brass, [-0.0054, 0, 0.003], [0.004, 0.004, 0.01], 0.00032)
      if (s.kind === 'safety') {
        box(g, redLever, 0, 0.0065, 0.015, 0.011, 0.0025, 0.003)
        for (let i = 0; i < 6; i++) ring(g, steel, 0.004, 0.006, 0.018 + i * 0.001, 0.002, 0.00041)
        cyl(g, brass, 0.004, 0.006, 0.023, 0.00065, 0.013)
      }
    }
  }
  if (!open || exploded) {
    const shell = group(g, 0, 0, exploded ? 0.044 : 0)
    cyl(shell, skin, 0, 0, h * 0.52 + 0.002, r, h - 0.0015, 'z', 36)
    cyl(shell, skin, 0, 0, h + 0.002, r * 1.015, 0.003, 'z', 36, 0.93)
    cyl(shell, elec ? graphite : plastic, 0, 0, 0.005, r * 1.03, 0.003)
    ring(shell, steel, 0, 0, 0.003, r, 0.00036)
    if (detail) {
      const stamp = sticker(
        s.sku,
        512,
        221,
        (c) => {
          c.fillStyle = elec ? '#fff6dd' : '#163977'
          c.font = 'bold 52px Arial'
          c.textAlign = 'center'
          c.fillText(s.make.toUpperCase() + ' ' + s.model, 256, 59, 455)
          c.font = 'bold 48px monospace'
          c.fillText(`${s.minW}-${s.watts} W`, 256, 127)
          c.fillText('220-240 V', 256, 191)
        },
        true,
      )
      const mark = new T.Mesh(
        new T.CylinderGeometry(r + 0.00004, r + 0.00004, h * 0.41, 36, 1, true, -1.19, 2.38),
        stamp,
      )
      mark.rotation.x = Math.PI / 2
      mark.position.z = h * 0.61
      shell.add(mark)
      plane(shell, text(s.model, elec ? white : ink, undefined, 3), 0, 0, h + 0.00365, r * 1.54, 0.005)
      if (v === 0 || v === 2) cyl(shell, graphite, 0, r * 0.52, h + 0.00345, r * 0.142, 0.0005)
      if (s.kind === 'safety') cyl(shell, redLever, 0, r * 0.53, h + 0.00365, 0.0021, 0.002)
      for (let i = 0; i < (elec ? 12 : 26); i++) {
        const a = (i / (elec ? 12 : 26)) * Math.PI * 2
        cyl(shell, skin, r * Math.cos(a), r * Math.sin(a), 0.0075, 0.00047, elec ? 0.006 : 0.004, 'z', 7)
      }
    }
  }
  batch(g)
}
const redLever = '#d64524'
function hazard() {
  return sticker(
    'warning',
    256,
    226,
    (c) => {
      c.fillStyle = '#f7c933'
      c.strokeStyle = '#202225'
      c.lineWidth = 10
      c.beginPath()
      c.moveTo(128, 9)
      c.lineTo(247, 216)
      c.lineTo(9, 216)
      c.closePath()
      c.fill()
      c.stroke()
      c.fillStyle = '#16191c'
      c.beginPath()
      c.moveTo(135, 55)
      c.lineTo(91, 135)
      c.lineTo(122, 135)
      c.lineTo(107, 191)
      c.lineTo(164, 105)
      c.lineTo(132, 105)
      c.lineTo(150, 55)
      c.fill()
    },
    true,
  )
}
export function controls(g: T.Group, e: Part, mode: View) {
  const s = specs[e.sku],
    v = s.variant,
    on = e.channels[0] > 0,
    small = [8, 14].includes(v),
    industrial = v === 5
  const n = s.channels!,
    w = (small ? 0.053 : industrial ? 0.107 : 0.087) + Math.max(n - 2, 0) * 0.029,
    h = small ? 0.06 : industrial ? 0.146 : 0.09,
    d = [5, 6, 8, 14].includes(v) ? 0.047 : v === 7 ? 0.008 : 0.021
  const face = group(g, 0, 0, mode === 'exploded' ? 0.105 : 0),
    body = industrial ? graphite : small ? dark : plastic
  box(g, steel, 0, 0, 0.002, w * 0.964, h * 0.96, 0.005, 0.004)
  if (mode !== 'assembled') {
    terminal(g, 0, 0.02, 0.004, w * 0.65, 4)
    for (let i = 0; i < n; i++) {
      const x = w * 0.64 * ((i + 0.5) / n - 0.5)
      box(g, ink, x, -0.004, 0.01, 0.021, 0.031, 0.01)
      box(g, brass, x, 0, 0.017, 0.006, 0.042, 0.002).rotation.x = e.channels[i] ? 0.3 : -0.3
    }
    if (mode === 'open') return
  }
  box(face, body, 0, 0, d * 0.5 + 0.004, w, h, d, 0.005)
  box(face, industrial ? '#e2aa41' : dark, 0, 0, d + 0.005, w * 0.76, h * 0.76, 0.003, 0.006)
  for (const i of [-1, 1]) screw(face, i * w * 0.437, 0, d + 0.00454)
  for (let i = 0; i < n; i++) {
    const x = w * 0.727 * ((i + 0.5) / n - 0.5),
      width = (w * 0.716) / n
    const key = group(face, x, 0, d + 0.006)
    const active = e.channels[i],
      level = n === 1 ? e.level : e.channels[i]
    if (s.kind === 'switch') {
      if (v === 3 || industrial) {
        cyl(key, chrome, 0, 0, 0, width * 0.312, 0.008)
        cyl(key, graphite, 0, 0, 0.005, width * 0.28, 0.011)
        const z = group(key, 0, 0, 0.008)
        z.rotation.x = active ? -0.51 : 0.51
        cyl(z, industrial ? redLever : chrome, 0, 0, 0.014, industrial ? 0.009 : 0.005, 0.032)
        ball(z, industrial ? redLever : ink, 0, 0, 0.03, industrial ? 0.011 : 0.006)
      } else {
        const z = group(key)
        z.rotation.x = (active ? 1 : -1) * (v === 2 ? 0.019 : 0.133)
        box(z, v === 4 || v === 8 ? graphite : plastic, 0, 0, 0.002, width, h * 0.697, 0.011, 0.00224)
        box(z, active ? basic('#9dff97') : graphite, 0, h * 0.224, 0.0078, Math.min(0.011, width * 0.5), 0.003, 0.00081)
      }
    } else {
      box(key, plastic, 0, 0, 0, width, h * 0.742, 0.004, 0.002)
      if (v === 11 || n > 1) {
        box(key, graphite, 0, 0, 0.003, 0.005, h * 0.58, 0.002)
        box(key, alu, 0, (level - 0.5) * h * 0.51, 0.008, width * 0.67, 0.011, 0.011, 0.001)
      } else if (v === 12 || v === 13) {
        box(key, ink, 0, 0, 0.004, width * 0.82, h * 0.52, 0.004, 0.002)
        plane(
          key,
          text(Math.round(level * 100) + '%', on ? '#96ffb5' : '#70847c', undefined, 2),
          0,
          0.005,
          0.0065,
          0.037,
          0.02,
        )
        for (const a of [-1, 1]) box(key, steel, a * 0.013, -0.013, 0.007, 0.018, 0.005, 0.004)
      } else {
        const r = width * 0.354
        cyl(key, steel, 0, 0, 0.004, r + 0.001, 0.006)
        cyl(key, plastic, 0, 0, 0.012, r, 0.016, 'z', 36, 0.96)
        const angle = (level - 0.5) * 4.32
        box(
          key,
          ink,
          Math.sin(angle) * r * 0.76,
          Math.cos(angle) * r * 0.76,
          0.02018,
          0.002,
          0.006,
          0.0003,
        ).rotation.z = -angle
      }
    }
    key.traverse((o) => {
      o.userData.channel = i
    })
  }
  if (industrial) plane(face, text(on ? 'ON' : 'OFF', white, dark, 2), 0, -h * 0.322, d + 0.007, 0.037, 0.013)
}

export function supply(g: T.Group, e: Part, mode: View) {
  const s = specs[e.sku],
    power = s.kind === 'power',
    w =
      e.sku === 'distribution'
        ? 0.405
        : power
          ? 0.198
          : e.sku === 'enclosure'
            ? 0.174
            : e.sku === 'connector'
              ? 0.067
              : 0.111,
    h = w * (power ? 1.36 : 1),
    d = w * 0.42
  box(g, power ? pbr('#788383') : '#959c9d', 0, 0, d * 0.432, w, h, 0.84 * d, 0.009)
  if (mode === 'assembled') {
    box(g, dark, 0, 0, d * 0.84, w * 0.98, h * 0.983, 0.05 * d)
    box(g, power ? alu : plastic, 0, 0, d * 0.93, w, h, d * 0.135, 0.006)
    for (const i of [-1, 1]) for (const j of [-1, 1]) screw(g, i * w * 0.417, j * h * 0.415, d, w * 0.025)
    if (power) {
      plane(g, hazard(), 0, h * 0.16, d + 0.001, w * 0.338, w * 0.302)
      plane(g, text('POWER', white, dark, 4), 0, -h * 0.039, d + 0.001, w * 0.467, w * 0.119)
      box(g, dark, 0, -h * 0.266, d + 0.008, w * 0.381, h * 0.13, 0.016)
      box(
        g,
        e.channels[0] ? basic('#aaf574') : redLever,
        -w * 0.084,
        -h * 0.266,
        d + 0.018,
        w * 0.084,
        h * 0.066,
        0.009,
      )
      box(g, graphite, w * 0.059, -h * 0.262, d + 0.022, w * 0.116, h * 0.124, 0.021).rotation.x = e.channels[0]
        ? 0.22
        : -0.22
    } else
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          cyl(g, alu, i * w * 0.197, j * h * 0.21, d, w * 0.112, 0.004)
          cyl(g, steel, i * w * 0.197, j * h * 0.21, d + 0.003, w * 0.078, 0.003)
        }
  } else terminal(g, 0, 0, d * 0.85, w * 0.82, 6)
  for (const i of [-1, 1]) cyl(g, graphite, i * w * 0.25, h / 2, d * 0.44, w * 0.064, 0.034, 'y')
  batch(g)
}
export function electrical(g: T.Group, e: Part, mode: View, detail: boolean) {
  const s = specs[e.sku]
  if (isStarter(s)) starter(g, s, mode, detail)
  else if (s.kind === 'switch' || s.kind === 'dimmer') controls(g, e, mode)
  else if (s.kind === 'power' || s.kind === 'junction') supply(g, e, mode)
  else ballast(g, s, mode, detail)
}
