import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  type Part,
  type Spec,
  type Vec,
  bySlot,
  isBuilding,
  isRoute,
  isStarter,
  CFL_DIAM,
  compacts,
  length,
  specs,
  tubeDiam,
} from '../game/catalog'
import type { Link } from '../game/world'
import {
  alu,
  basic,
  batch,
  box,
  brass,
  canvasTexture,
  chrome,
  curve,
  cyl,
  dark,
  enamel,
  glass,
  graphite,
  group,
  ink,
  keep,
  mesh,
  pbr,
  plane,
  ring,
  rubber,
  screw,
  span,
  steel,
  text,
  white,
  type Paint,
} from './solids'
import { building } from './buildings'
import { electrical, terminal, type View } from './electrics'
import { decorate, special } from './extras'
import { tubeMaterial } from './shading'

export interface LampRig {
  index: number
  lamp: T.MeshStandardMaterial
  arc: { value: T.Vector4 }
  end: { value: T.Vector4 }
  glow: { value: T.Vector2 }
  /** Per-channel phosphor modulation; see `phosphorSpectrum`. */
  spectrum: { value: T.Vector3 }
  /** The additive plane that stands in for the glow in the air. Absent on folded lamps. */
  halo?: T.MeshBasicMaterial
  starter?: T.MeshBasicMaterial
}
function temporary<M extends T.Material>(m: M) {
  m.userData.temporary = true
  return m
}
let bloom: T.CanvasTexture
// Two crossed quads carry the soft glow around a lit tube in a single draw.
const cross = keep(mergeGeometries([new T.PlaneGeometry(), new T.PlaneGeometry().rotateX(Math.PI / 2)]))

function tube(g: T.Group, e: Part, mode: View, detail: boolean, lights?: LampRig[]) {
  const s = specs[e.sku],
    l = length(s),
    r = tubeDiam[s.tube!] / 2,
    cap = Math.max(r, 0.014),
    len = l - 2 * cap
  const tinted = s.phosphor === 'Specialty'
  const whiteGlass = pbr(tinted ? s.color! : s.phosphor === 'Halophosphate' ? '#eee9da' : '#e7eaee', 0.22, 0.08)
  const open = mode !== 'assembled',
    exp = mode === 'exploded'
  if (lights) {
    // Installed lamp: one cylinder whose discharge, cathode glow and end blackening are drawn in the shader.
    const lit = tubeMaterial(whiteGlass)
    cyl(g, lit.material, 0, 0, 0, r, len, 'x', detail ? 32 : 14)
    if (!bloom)
      bloom = canvasTexture(512, 128, (c) => {
        const image = c.createImageData(512, 128)
        for (let i = 0; i < 128 * 512; i++) {
          const dx = Math.max(0, Math.abs((i % 512) - 256) - 198) / 58,
            dy = Math.abs((i >> 9) - 64) / 64
          const v = Math.sqrt(dx * dx + dy * dy)
          image.data[4 * i] = image.data[4 * i + 1] = image.data[4 * i + 2] = 255
          image.data[4 * i + 3] = 255 * Math.max(0, Math.exp(-3.87 * v) - 0.022)
        }
        c.putImageData(image, 0, 0)
      })
    const halo = temporary(
      new T.MeshBasicMaterial({
        map: bloom,
        color: s.color,
        blending: T.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    halo.forceSinglePass = true
    const shine = mesh(g, cross, halo, 0, 0, 0.012)
    shine.scale.set(l * 1.26, 0.45, 0.45)
    shine.userData.decor = true
    shine.renderOrder = 3
    lights.push({ index: e.slot || 0, lamp: lit.material, arc: lit.arc, end: lit.end, glow: lit.glow, spectrum: lit.spectrum, halo })
  } else {
    const ends = e.age > 0.1 ? temporary(whiteGlass.clone()) : whiteGlass
    if (e.age > 0.1) ends.color.multiplyScalar(1 - Math.pow(e.age, 2) * 0.94)
    const wall = open ? glass('#c8dfed', 0.24) : whiteGlass
    const band = r * 2.1
    cyl(g, wall, 0, 0, 0, r, len - 2 * band, 'x', detail ? 42 : 16)
    for (const i of [-1, 1])
      cyl(g, open ? wall : ends, i * (len * 0.5 - band * 0.5), 0, 0, r, band, 'x', detail ? 42 : 16)
  }
  for (const i of [-1, 1]) {
    const p = group(g, i * (len * 0.5 + cap * 0.5 + (exp ? 0.098 : 0)))
    p.rotation.y = i === 1 ? 0 : Math.PI
    cyl(p, alu, 0, 0, 0, r * 1.04, cap, 'x', detail ? 40 : 12)
    if (detail || open) {
      for (const x of [-1, 1]) ring(p, chrome, x * cap * 0.352, 0, 0, r * 1.026, 0.00051, 'x')
      cyl(p, graphite, cap * 0.51, 0, 0, r * 0.74, 0.00069, 'x')
      for (const y of [-1, 1])
        cyl(p, brass, cap * 0.5 + 0.0038, (s.tube === 'T5' ? 0.0025 : 0.00635) * y, 0, 0.00115, 0.0076, 'x')
      if (open) {
        cyl(p, glass('#aacadb', 0.47), -cap * 0.5 - 0.004, 0, 0, r * 0.73, 0.008, 'x')
        for (const y of [-1, 1]) cyl(p, steel, -cap * 0.5 - 0.012, y * r * 0.48, 0, 0.00041, 0.025, 'x')
        for (let n = -6; n <= 6; n++) ring(p, dark, -cap * 0.5 - 0.024, n * r * 0.074, 0, r * 0.088, 0.00037, 'y', 9)
      }
    }
  }
  if (detail) {
    const title = `${s.make.toUpperCase()}   ${s.model}   ${s.tint}`
    plane(g, text(title, '#292e34', undefined, 11), -len * 0.5 + 0.087, 0, r + 0.00005, 0.112, 0.009)
    if (!open) cyl(g, glass('#dde5f0', 0.096), 0, 0, 0, r + 0.00041, len, 'x', 44)
  }
}

export function suspension(s: Spec) {
  return ['pendant', 'office', 'warehouse', 'highbay', 'shoplight', 'gymbay'].includes(s.style)
}
/** How strongly the housing throws light forward rather than all around. */
export function beam(s: Spec) {
  return ['reflector', 'heavy', 'highbay', 'louver', 'parabolic', 'shoplight', 'gymbay', 'cove'].includes(s.style)
    ? 0.85
    : s.cover
      ? 0.43
      : 0.12
}
/** Share of the lamp output that leaves the cover. Guards and clear sleeves lose very little. */
export function transmission(s: Spec) {
  if (!s.cover) return 1
  if (['caged', 'gymbay', 'exproof', 'handlamp'].includes(s.style)) return 0.93
  return s.style === 'exit' ? 0.45 : 0.76
}

function hardware(g: T.Group, s: Spec, detail: boolean) {
  /*
   * A compact holder has no tube gauge and no linear footprint, so the figures `hardware` lays
   * itself out with have to come from somewhere sensible rather than from a T8's defaults. A G24d
   * socket is about 46 mm across and its own height, and the 12 mm glass gauge is what its pin
   * wells are cut for.
   */
  const l = s.style === 'cfl' ? 0.046 : length(s),
    w = s.style === 'cfl' ? 0.034 : s.width!,
    d = s.style === 'cfl' ? CFL_DIAM : tubeDiam[s.tube!],
    style = s.style
  const slim = ['slim', 'under', 'cove', 'retail', 'handlamp'].includes(style)
  const enclosed = ['vapor', 'sealed', 'weather', 'utility', 'cleanroom'].includes(style),
    pitch = w / s.lamps!
  // Keyed on the part's *style*, not its catalogue SKU.
  //
  // These used to be `switch (p.sku)` with cases like 'socket' and 'block'. That worked only while
  // every hardware SKU was literally the style name. The branded holders (BJB 26.431, Vossloh-
  // Schwabe 156, …) carry their own SKUs with `style: 'socket'`, so they matched no case, the
  // function returned an empty group, and those parts drew nothing at all in the inventory — a
  // blank tile with a real name on it. `s.style` is the field that was meant to be asked.
  switch (s.style) {
    case 'bracket': {
      box(g, steel, 0, 0, 0.003, 0.064, w * 0.79, 0.006)
      box(g, graphite, 0, 0, 0.008, 0.039, w * 0.6, 0.004)
      if (detail)
        for (const i of [-1, 1]) {
          cyl(g, ink, i * 0.022, 0, 0.0063, 0.0036, 0.0007)
          ring(g, chrome, i * 0.022, 0, 0.0065, 0.0035, 0.00056)
        }
      break
    }
    case 'cfl': {
      /*
       * A push-in compact holder: a shallow cup the lamp's base sits in, with the two pin slots in
       * its floor and the terminal wells behind. It is one holder, not a pair, because a compact
       * has both electrodes at the same end — which is the whole point of its shape.
       */
      const cup = 0.026
      box(g, enamel, 0, 0, cup * 0.5, 0.046, 0.034, cup, 0.004)
      cyl(g, enamel, 0, 0, cup, 0.019, 0.005, 'x', 22)
      for (const i of [-1, 1]) box(g, dark, 0, i * 0.0045, cup + 0.0026, 0.0075, 0.0022, 0.006)
      if (detail) {
        for (const i of [-1, 1]) cyl(g, brass, i * 0.016, 0, cup + 0.002, 0.0022, 0.004, 'x')
        box(g, graphite, 0, 0, cup * 0.34, 0.03, 0.002, 0.016)
      }
      break
    }
    case 'socket': {
      const h = 0.031 + d / 2
      box(g, enamel, 0, 0, h * 0.5, 0.016, d + 0.012, h, 0.003)
      cyl(g, enamel, 0, 0, h, d / 2 + 0.006, 0.016, 'x')
      if (detail)
        for (const dir of [-1, 1]) {
          cyl(g, dark, dir * 0.0082, 0, h, d * 0.46, 0.0007, 'x')
          box(g, brass, dir * 0.00852, 0, h, 0.0003, 0.002, d * 0.81)
        }
      break
    }
    case 'base': {
      cyl(g, enamel, 0, 0, 0.005, 0.014, 0.01)
      for (const i of [-1, 1]) cyl(g, graphite, i * 0.0054, 0, 0.0101, 0.002, 0.0004)
      break
    }
    case 'block':
      terminal(g, 0, 0, 0, 0.034, 4, '#ddb898', detail)
      break
    case 'reflect': {
      const broad = [
        'highbay',
        'factory',
        'warehouse',
        'reflector',
        'heavy',
        'channel',
        'shoplight',
        'gymbay',
      ].includes(style)
      box(g, broad ? alu : enamel, 0, 0, 0, l + 0.021, w * 0.944, 0.005)
      for (const i of [-1, 1]) {
        if (!slim) {
          const angle = broad ? 0.84 : 0.23
          const wing = broad ? (style === 'shoplight' ? enamel : chrome) : alu
          box(g, wing, 0, i * w * 0.45, 0.015, l, 0.004, broad ? 0.094 : 0.033).rotation.x = -i * angle
        }
        if (detail) screw(g, i * l * 0.379, 0, 0.003, 0.003)
      }
      // A cove channel throws its light sideways off one tall polished wing.
      if (style === 'cove') box(g, chrome, 0, w * 0.5, 0.03, l, 0.004, 0.075).rotation.x = -0.5
      for (let i = 1; i < s.lamps!; i++) {
        const y = -w / 2 + pitch * i
        box(g, slim ? steel : enamel, 0, y, broad ? 0.023 : 0.01, l - 0.042, 0.012, broad ? 0.042 : 0.017)
        if (broad)
          for (const j of [-1, 1]) box(g, alu, 0, y + j * 0.013, 0.024, l - 0.066, 0.003, 0.051).rotation.x = j * 0.43
      }
      break
    }
    case 'cover': {
      const size = l + 0.085,
        axis = d / 2 - 0.045 // lamp centre line relative to the cover
      const guard = ['caged', 'gymbay', 'exproof', 'handlamp'].includes(style)
      if (['louver', 'parabolic', 'office'].includes(style)) {
        const n = style === 'parabolic' ? 13 : 22
        for (let i = 0; i < n; i++) box(g, alu, l * (i / (n - 1) - 0.5), 0, 0, 0.006, w, 0.047)
        for (let i = 0; i <= s.lamps!; i++) box(g, chrome, 0, w * (i / s.lamps! - 0.5), 0, l, 0.005, 0.049)
      } else if (style === 'caged' || style === 'gymbay') {
        // Welded wire guard: hoops across the lamps tied by long rods.
        const hoops = Math.max(4, Math.round(l / 0.12))
        for (let i = 0; i <= hoops; i++) {
          const x = l * (i / hoops - 0.5)
          box(g, steel, x, 0, 0.016, 0.0035, w + 0.024, 0.0035)
          for (const j of [-1, 1]) box(g, steel, x, j * (w * 0.5 + 0.012), -0.028, 0.0035, 0.0035, 0.09)
        }
        for (let j = -2; j <= 2; j++) cyl(g, steel, 0, j * (w + 0.02) * 0.25, 0.016, 0.0018, l + 0.02, 'x', 6)
      } else if (style === 'exproof') {
        // Each lamp sits in its own heavy glass sleeve between cast end housings.
        for (let i = 0; i < s.lamps!; i++)
          cyl(g, glass('#d6e8f0', 0.2, 0.06), 0, pitch * (i + 0.5) - w / 2, axis, d / 2 + 0.016, l - 0.02, 'x', 20)
        for (let j = -1; j <= 1; j++) box(g, steel, j * l * 0.3, 0, axis, 0.012, w + 0.03, d + 0.05, 0.004)
      } else if (style === 'handlamp') {
        cyl(g, glass('#e6f1f4', 0.22, 0.08), 0, 0, axis, d / 2 + 0.012, l + 0.02, 'x', 18)
        for (const i of [-1, 1]) cyl(g, rubber, i * (l * 0.5 + 0.018), 0, axis, d / 2 + 0.015, 0.02, 'x', 18)
        for (let j = -1; j <= 1; j++) ring(g, steel, j * l * 0.3, 0, axis, d / 2 + 0.013, 0.0016, 'x')
      } else if (style === 'exit') {
        box(g, glass('#eafff1', 0.82, 0.6), 0, 0, -0.027, size, w + 0.008, 0.078, 0.008)
        plane(g, text('EXIT', '#f3fff7', '#1b8a4c', 2.4), 0, 0, 0.0125, l * 0.82, w * 0.8)
      } else {
        const rib = ['prism', 'wrap', 'sealed'].includes(style)
        const skin = glass(enclosed ? '#dce9f2' : '#f4f6f7', enclosed ? 0.31 : rib ? 0.49 : 0.76, rib ? 0.33 : 0.55)
        box(g, skin, 0, 0, -0.027, size, w + 0.008, 0.078, style === 'wrap' || enclosed ? 0.034 : 0.011)
        if (rib)
          for (let i = -18; i <= 18; i++) box(g, glass(white, 0.39), (l * i) / 37, 0, 0.011, 0.002, w - 0.015, 0.004)
        if (style === 'sconce' || style === 'vanity')
          for (const i of [-1, 1]) box(g, style === 'vanity' ? chrome : brass, i * l * 0.46, 0, 0, 0.024, w, 0.035)
        if (style === 'utility') for (let i = -3; i <= 3; i++) cyl(g, steel, (i * l) / 7, 0, 0.017, 0.0025, w, 'y')
      }
      if (!guard)
        for (const i of [-1, 1])
          box(g, enclosed ? graphite : enamel, 0, i * (w * 0.5 + 0.004), -0.028, size, 0.009, 0.056)
      break
    }
    default: {
      // Never return nothing. A style this switch does not know about is a catalogue addition that
      // was not given a model; a small neutral part is a visible prompt to add one, where an empty
      // group is an invisible bug.
      box(g, graphite, 0, 0, 0, 0.028, 0.018, 0.012)
      box(g, brass, 0, 0, 0.009, 0.02, 0.007, 0.003)
      break
    }
  }
}

/**
 * A compact-lamp housing: a recessed can, a bulkhead or a pendant.
 *
 * These cannot go through `fixture()`. That function lays out a row of linear tubes along the
 * fitting's length, and a compact has neither a length nor a row — it is one lamp in a can, with
 * both electrodes in its base. Everything here is keyed off the *lamp*, not the housing's nominal
 * size: the can is cut to the lamp's envelope, and the lamp sits down inside it with the holder at
 * the bottom, which is the whole point of a recessed downlight.
 */
function compactHousing(root: T.Group, e: Part, mode: View, detail: boolean, lights?: LampRig[]) {
  const s = specs[e.sku],
    c = s.compact ? compacts[s.compact] : undefined,
    lamp = c?.size ?? 0.15
  const exploded = mode === 'exploded'
  const style = s.style
  const bulkhead = style === 'cflbulk' || style === 'circlinebath'
  const pendant = style === 'cfllamp'
  const isRing = c?.shape === 'circline'
  // The can is a little larger than the lamp, and deeper than it is wide.
  const radius = Math.max(lamp * 0.62, 0.075),
    depth = lamp * (isRing ? 0.5 : 1.05)
  const body = pbr('#e6e4dd', 0.42, 0.06)
  const shell = bulkhead ? pbr('#8d9799', 0.5, 0.24) : style === 'cfldeep' ? pbr('#b8bfc0', 0.55, 0.18) : body
  const g = group(root, 0, 0, pendant ? -0.16 : 0)
  if (pendant) {
    // A spiral on a cord: the lamp hangs free with a shade above it.
    cyl(g, pbr('#1f2224', 0.6), 0, 0, -0.28, 0.0016, 0.55)
    cyl(g, chrome, 0, 0, 0.012, 0.052, 0.016, 'z', 26)
    // A shallow shade over the lamp, open at the bottom.
    cyl(g, pbr('#2d3134', 0.55, 0.3), 0, 0, 0.07, radius * 1.24, 0.07, 'z', 34)
  } else {
    // The can: an open cylinder with a lip, flat against the ceiling plane.
    // The can itself: a barrel opening downward, with a lip at the ceiling line.
    cyl(g, shell, 0, 0, -depth * 0.5, radius, depth, 'z', 34)
    ring(g, bulkhead ? steel : alu, 0, 0, 0.002, radius * 1.03, radius * 0.055, 'z', 34)
    if (detail) for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      cyl(g, steel, Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.86, 0.0035, 0.0022, 0.007)
    }
    if (s.cover) {
      // Diffuser across the mouth. This is what makes the fitting "closed" to the thermal model.
      const glassy = glass('#f2f5f6', bulkhead ? 0.42 : 0.6, bulkhead ? 0.35 : 0.16)
      cyl(g, glassy, 0, 0, -0.004, radius * 0.99, 0.008, 'z', 34)
    }
  }
  // The parts, laid out inside the can: holder at the bottom, ballast beside it, lamp above.
  const glows = new Map<number, T.MeshBasicMaterial>()
  for (const p of e.parts) {
    const sub = specs[p.sku]
    const q = group(g)
    q.userData.piece = p.id
    if (sub.kind === 'hardware' && sub.style === 'cfl') {
      q.position.set(0, 0, depth * 0.55 + (exploded ? -0.06 : 0))
      hardware(q, sub, detail)
    } else if (sub.kind === 'tube') {
      /*
       * The lamp sits down inside the can, base toward the holder, with its light-facing end
       * nearest the opening. On a recessed fitting that means the lamp points *down*, so the arc is
       * seen through the diffuser rather than from above.
       */
      q.position.set(0, 0, depth * 0.55 - 0.024 - (exploded ? 0.05 : 0))
      q.rotation.x = isRing ? 0 : Math.PI / 2
      compact(q, p, 'assembled', detail, lights)
    } else if (sub.kind === 'electronic' || sub.kind === 'magnetic') {
      q.position.set(radius * 0.52, 0, depth * 0.24)
      q.rotation.z = Math.PI / 2
      electrical(q, p, 'assembled', detail)
      decorate(q, p, 'assembled')
    } else if (p.sku === 'block') {
      q.position.set(-radius * 0.5, 0, depth * 0.22)
      terminal(q, 0, 0, 0, 0.03, 4, '#ddb898', detail)
    } else if (p.sku === 'reflect') {
      q.position.set(0, 0, depth * 0.7)
      // A shallow reflector cone above the lamp, throwing light down through the aperture.
      cyl(q, alu, 0, 0, 0, radius * 0.96, depth * 0.42, 'z', 30, 0.42)
    }
  }
  batch(g)
  root.userData.glows = glows
}

function fixture(root: T.Group, e: Part, mode: View, detail: boolean, lights?: LampRig[]) {
  const s = specs[e.sku],
    l = length(s),
    w = s.width!,
    n = s.lamps!,
    pitch = w / n,
    extra = tubeDiam[s.tube!] / 2
  const exploded = mode === 'exploded',
    open = mode !== 'assembled',
    style = s.style
  const thin = ['slim', 'under', 'single', 'cove', 'retail', 'handlamp'].includes(style)
  const deep = ['troffer', 'surface', 'parabolic', 'modular', 'highbay', 'warehouse', 'heavy', 'gymbay'].includes(style)
  const sealed = ['weather', 'vapor', 'sealed', 'exproof', 'cleanroom'].includes(style),
    h = deep ? 0.073 : thin ? 0.034 : 0.05
  const hang = suspension(s) && !e.finish?.startsWith('suspended') ? 0.46 : 0
  const suspensionLen = hang || Number(e.finish?.split(':')[1] || 0)
  const g = group(root, 0, 0, hang),
    frame = group(g),
    len = l + 0.071
  const body =
    style === 'exproof'
      ? pbr('#6c7678', 0.62, 0.45)
      : style === 'handlamp'
        ? pbr('#e2b21f', 0.5, 0.04)
        : sealed
          ? pbr('#77848b')
          : style === 'office' || style === 'strip'
            ? alu
            : style === 'heavy'
              ? graphite
              : enamel
  if (suspensionLen) {
    for (const i of [-1, 1]) {
      const x = i * l * 0.333
      cyl(frame, graphite, x, 0, -suspensionLen * 0.5, 0.0043, suspensionLen)
      for (const j of [0, 1]) cyl(frame, alu, x, 0, -j * suspensionLen, 0.016, 0.056)
      cyl(frame, graphite, x, 0, -suspensionLen, 0.038, 0.021)
      if (w > 0.22) for (const j of [-1, 1]) span(frame, steel, [x, 0, -0.189], [x, j * w * 0.4, 0], 0.0025)
    }
  }
  box(frame, body, 0, 0, 0.012, len, w, 0.009, 0.003)
  for (const i of [-1, 1]) {
    const side = i * w * 0.5
    box(frame, body, 0, side, 0.009 + h / 2, len + 0.002, 0.007, h, 0.002)
    box(frame, alu, 0, side, 0.013 + h, len + 0.002, 0.009, 0.006)
    box(frame, deep ? steel : body, i * (len * 0.5 - 0.004), 0, 0.012 + h * 0.51, 0.011, w + 0.009, h + 0.014, 0.002)
    if (deep) box(frame, body, 0, side, 0.014 + h, len + 0.054, 0.034, 0.008)
    if (sealed) {
      for (let j = -2; j < 3; j++) box(frame, chrome, j * l * 0.21, side, 0.015 + h, 0.034, 0.017, 0.063)
      cyl(frame, rubber, i * (len * 0.5 + 0.008), 0, 0.037, 0.015, 0.022, 'x')
    }
    for (let j = -3; j <= 3; j++)
      box(frame, graphite, l * 0.293 + j * 0.018, side + i * 0.0038, 0.01 + h * 0.49, 0.009, 0.0009, h * 0.48)
    const tag = plane(
      frame,
      text(`LUMEN    ${s.model}`, ink, '#e4e6df', 8),
      -l * 0.333,
      side + i * 0.004,
      0.012 + h * 0.49,
      Math.min(l * 0.18, 0.199),
      h * 0.59,
    )
    tag.rotation.x = (-i * Math.PI) / 2
  }
  if (style === 'emergency') {
    box(frame, graphite, 0, 0, 0.073, 0.195, 0.073, 0.063)
    cyl(frame, basic('#9bee5f'), 0.055, 0, 0.108, 0.005, 0.008)
  }
  if (style === 'channel') box(frame, graphite, 0, 0, h + 0.018, len, 0.043, 0.042)
  if (style === 'shoplight') {
    // Pull chain with its bell-shaped end.
    cyl(frame, chrome, l * 0.42, w * 0.5 + 0.012, 0.11, 0.0012, 0.2)
    cyl(frame, enamel, l * 0.42, w * 0.5 + 0.012, 0.216, 0.006, 0.014, 'z', 12, 0.5)
  }
  if (style === 'handlamp') {
    // Rubber grip, collar and hanging hook.
    cyl(frame, rubber, -len * 0.5 - 0.075, 0, h * 0.9, 0.021, 0.15, 'x', 14)
    cyl(frame, body, -len * 0.5 - 0.006, 0, h * 0.9, 0.027, 0.02, 'x', 14)
    ring(frame, steel, len * 0.5 + 0.03, 0, h * 0.9, 0.022, 0.003, 'y')
  }
  if (style === 'vanity')
    for (const i of [-1, 1]) box(frame, chrome, i * (len * 0.5 + 0.012), 0, 0.05, 0.024, w + 0.012, 0.1, 0.006)
  if (style === 'exproof')
    for (const i of [-1, 1]) {
      box(frame, body, i * (len * 0.5 + 0.03), 0, 0.06, 0.075, w + 0.04, 0.13, 0.012)
      cyl(frame, steel, i * (len * 0.5 + 0.075), 0, 0.06, 0.016, 0.03, 'x', 8)
    }
  if (detail && open) {
    for (let i = 0; i < n; i++) {
      const y = pitch * (i + 0.5) - w * 0.5
      for (const j of [-1, 1]) {
        const x = (l * 0.5 - 0.026) * j
        curve(
          frame,
          j === 1 ? '#cc583c' : '#486ca3',
          [
            [x, y, 0.039],
            [x * 0.96, y + 0.013, 0.026],
            [x * 0.6, y + 0.014, 0.021],
            [x * 0.17, y, 0.032],
          ],
          0.0017,
        )
      }
    }
  }
  batch(frame)
  const reflector = bySlot(e, 'reflect'),
    glows = new Map<number, T.MeshBasicMaterial>()
  for (const p of e.parts) {
    const sub = specs[p.sku],
      slot = p.slot || 0
    const interior = ['electronic', 'magnetic'].includes(sub.kind) || p.sku === 'block'
    if (!open && ((interior && reflector) || (p.sku === 'bracket' && !detail))) continue
    const q = group(g)
    q.userData.piece = p.id
    const lane = p.sku === 'socket' ? Math.floor(slot / 2) : slot,
      y = (pitch * (lane + 0.5) - w / 2) * (style === 'pendant' ? 1.27 : 1)
    const lift = exploded ? 0.145 : 0
    if (p.sku === 'bracket') q.position.set(slot === 0 ? -l * 0.333 : l * 0.333, 0, -lift)
    else if (p.sku === 'reflect') {
      q.position.set(0, open && !exploded ? -w * 0.67 : 0, h + 0.012 + lift * 1.67)
      if (open && !exploded) q.rotation.x = 1.24
    } else if (p.sku === 'cover') {
      q.position.set(0, open && !exploded ? -w * 0.95 : 0, h + 0.093 + lift * 4.6)
      if (open && !exploded) q.rotation.x = 1.33
    } else if (p.sku === 'socket')
      q.position.set((slot % 2 === 0 ? -1 : 1) * (l * 0.5 + 0.011), y, h + 0.017 + lift * 2.34)
    else if (p.sku === 'block') q.position.set(l * 0.26, 0, 0.017 + lift)
    else if (p.sku === 'base' || isStarter(sub)) {
      q.position.set(
        -l * 0.308,
        y + pitch * 0.3,
        h + (p.sku === 'base' ? 0.01 : 0.016) + lift * (p.sku === 'base' ? 2 : 2.9),
      )
      if (isStarter(sub)) {
        electrical(q, p, 'assembled', detail)
        decorate(q, p, 'assembled')
        if (lights) {
          // Neon-argon glow discharge seen through the starter can.
          const glow = temporary(
            new T.MeshBasicMaterial({
              color: '#c97bff',
              transparent: true,
              opacity: 0,
              blending: T.AdditiveBlending,
              depthWrite: false,
            }),
          )
          cyl(q, glow, 0, 0, 0.021, 0.0125, 0.031)
          glows.set(slot, glow)
        }
      }
    } else if (sub.kind === 'tube') {
      q.position.set(0, y, h + 0.048 + extra + lift * 3.35)
      tube(q, p, 'assembled', detail, lights)
    } else {
      q.position.set(0, y + pitch * (sub.lamps! - 1) * 0.5, 0.017 + lift * 0.81)
      electrical(q, p, 'assembled', detail)
      decorate(q, p, 'assembled')
    }
    if (sub.kind === 'hardware') hardware(q, s, detail)
    if (detail) batch(q)
  }
  if (lights) for (const rig of lights) rig.starter = glows.get(rig.index)
  // A closed fixture in the world collapses to a handful of draws. Lamps keep their own material.
  if (!detail) batch(root)
}

function accessory(g: T.Group, s: Spec) {
  if (s.kind === 'wire') {
    for (let i = 0; i < 7; i++) ring(g, s.color!, 0, 0, 0.01 + i * s.width!, 0.117, s.width! * 0.5)
    for (const i of [-1, 1])
      box(g, rubber, i * 0.116, 0, 0.011 + s.width! * 3, 0.026, 0.024, 0.014 + s.width! * 6, 0.006)
    curve(
      g,
      s.color!,
      [
        [0, 0.117, 0.01],
        [-0.101, 0.074, 0.01],
        [-0.18, -0.016, 0.03],
      ],
      s.width! * 0.5,
    )
  } else if (s.kind === 'conduit') {
    if (s.style === 'bend')
      curve(
        g,
        alu,
        [
          [-0.085, 0, 0.016],
          [0, 0, 0.016],
          [0.061, 0.022, 0.016],
          [0.075, 0.093, 0.016],
        ],
        0.016,
      )
    else if (s.style === 'trunk') box(g, white, 0, 0, 0.025, 0.42, 0.054, 0.048, 0.004)
    else if (s.style === 'tray') {
      box(g, alu, 0, 0, 0.004, 0.46, 0.11, 0.004)
      for (const i of [-1, 1]) box(g, alu, 0, i * 0.055, 0.017, 0.46, 0.003, 0.03)
      for (let i = -4; i <= 4; i++) box(g, graphite, i * 0.05, 0, 0.0065, 0.022, 0.07, 0.001)
    } else {
      cyl(g, s.color!, 0, 0, 0.019, s.width! * 0.5, 0.45, 'x')
      if (s.style === 'flex')
        for (let i = -10; i <= 10; i++) ring(g, graphite, i * 0.021, 0, 0.019, s.width! * 0.5, 0.0016, 'x', 14)
      for (const i of [-1, 1]) cyl(g, steel, i * 0.223, 0, 0.019, s.width! * 0.61, 0.016, 'x')
    }
  } else if (['clip', 'clamp'].includes(s.sku)) {
    const r = s.sku === 'clip' ? 0.009 : 0.018
    box(g, alu, 0, 0, 0.001, r * 4, 0.012, 0.002)
    ring(g, s.sku === 'clip' ? white : steel, 0, 0, r * 0.99, r, 0.0024, 'y')
    for (const i of [-1, 1]) screw(g, i * r * 1.54, 0, 0.002)
  } else {
    box(g, steel, 0, 0, 0.002, 0.118, 0.061, 0.004)
    for (const i of [-1, 1]) {
      cyl(g, ink, 0.046 * i, 0, 0.0041, 0.004, 0.001)
      if (s.sku === 'hanger') {
        cyl(g, steel, i * 0.026, 0, 0.179, 0.003, 0.35)
        cyl(g, chrome, i * 0.026, 0, 0.36, 0.011, 0.023)
      }
    }
  }
  batch(g)
}

export function model(e: Part, mode: View = 'assembled', detail = true, lights?: LampRig[]) {
  const s = specs[e.sku]
  if (isBuilding(s)) return building(e)
  const g = group()
  if (special(g, e, mode)) return g
  if (s.kind === 'fixture') {
    if (s.compact) compactHousing(g, e, mode, detail, lights)
    else fixture(g, e, mode, detail, lights)
  }
  else if (s.kind === 'tube') {
    if (s.compact) compact(g, e, mode, detail, lights)
    else tube(g, e, mode, detail, lights)
  }
  else if (s.kind === 'hardware') hardware(g, specs.twin, detail)
  else if (s.kind === 'mount' || isRoute(s) || s.sku === 'bend') accessory(g, s)
  else {
    electrical(g, e, mode, detail)
    decorate(g, e, mode)
  }
  return g
}

export function cable(s: Spec, points: Vec[], preview = false, line?: Link) {
  const g = group(),
    r = s.width! * 0.5,
    rigid = s.kind === 'conduit' && s.style !== 'flex',
    flat = s.style === 'trunk' || s.style === 'tray'
  const color: Paint = preview
    ? basic('#b7ff78')
    : pbr(s.color!, rigid ? 0.37 : 0.56, s.sku === 'pipe' || s.sku === 'tray' ? 0.68 : 0.13)
  const nodes = points.map((p) => new T.Vector3(...p))
  const route = new T.CurvePath<T.Vector3>()
  let end = nodes[0]
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1],
      b = nodes[i],
      c = nodes[i + 1],
      length = a.distanceTo(b)
    const tie = line?.ties?.[i - Number(!!line?.a)]
    const inPipe = tie?.includes(':') && line?.ties?.[i - 1 - Number(!!line?.a)]?.split(':')[0] === tie.split(':')[0]
    if (length < 0.001) continue
    const radius = c ? Math.min(rigid ? 0.058 : 0.123, b.distanceTo(c) * 0.35, length * 0.35) : 0
    const arc = b.clone().lerp(a, radius / length)
    if (flat) span(g, color, a.toArray(), b.toArray(), r * 2, s.style === 'tray' ? 0.024 : r * 1.24)
    else if (!rigid && !inPipe && length > 0.32 && Math.min(a.y, b.y) > 0.34 && Math.abs(a.y - b.y) < length * 0.74) {
      const middle = end.clone().lerp(arc, 0.5)
      middle.y -= Math.min(0.17, length * 0.048)
      route.add(new T.QuadraticBezierCurve3(end, middle, arc))
    } else route.add(new T.LineCurve3(end, arc))
    if (c && c.distanceTo(b) > 0.001) {
      end = b.clone().lerp(c, radius / b.distanceTo(c))
      route.add(new T.QuadraticBezierCurve3(arc, b, end))
      if (!preview) cyl(g, steel, b.x, b.y, b.z, r * 1.4, r * 2.27, 'z', 10)
    } else end = b
  }
  if (!flat && route.curves.length && route.getLength() > 0.003) {
    const smooth = Math.min(420, Math.max(nodes.length * 9, Math.ceil(route.getLength() * 13)))
    mesh(g, new T.TubeGeometry(route, smooth, r, rigid ? 12 : 7), color)
  }
  return g
}

/**
 * A compact fluorescent or circline, drawn as the discharge path rather than as a cylinder.
 *
 * `tubeMaterial` shades the arc along the geometry's `uv.y`, so the same material that lights a
 * straight TL-D lights a folded one as long as the mesh is a tube swept along the gas path. That is
 * exactly what these are: a `TubeGeometry` following the centre-line of the glass, so the arc grows
 * from the cap end through the folds, the striations run *around the bends*, and the cathode glow
 * sits on the electrodes where they really are — at the two ends of one continuous tube, which on a
 * PLC are both at the base.
 *
 * The forms are the real ones:
 *  - PLC: four parallel limbs joined by three returns at the crown, both ends in the plug-in cap.
 *  - Spiral: a helix whose pitch is about one glass diameter, so adjacent turns nearly touch.
 *  - Circline: a plain ring with a small gap where the two ends enter the one cap.
 *
 * Nothing here is decorative: the developed path length is what sets the arc voltage, which is why
 * a 26 W PLC is only slightly larger than an 18 W but has half as much glass again.
 */
function compact(g: T.Group, e: Part, _mode: View, detail: boolean, lights?: LampRig[]) {
  const s = specs[e.sku],
    c = compacts[s.compact!],
    r = CFL_DIAM / 2
  const whiteGlass = pbr(s.phosphor === 'Halophosphate' ? '#eee9da' : '#e7eaee', 0.22, 0.08)
  const isRing = c.shape === 'circline'
  const lit = lights ? tubeMaterial(whiteGlass) : null
  const wall = lit ? lit.material : whiteGlass
  /** The path the arc takes, as points the tube is swept along. */
  const path: T.Vector3[] = []
  let crown = 0
  if (isRing) {
    // A ring of `size` diameter, with a gap at the cap. The gap is where the ends come out.
    const outer = c.size / 2,
      radius = outer - r,
      gap = 0.19
    for (let i = 0; i <= 96; i++) {
      const a = gap + (i / 96) * (Math.PI * 2 - gap * 2)
      path.push(new T.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0))
    }
    crown = outer
  } else if (s.compact!.startsWith('spiral')) {
    // A helix: radius grows slightly with each turn, which is how a spiral is actually wound.
    const turns = 3.6,
      radius = c.size * 0.3,
      height = c.size * 0.62
    for (let i = 0; i <= 150; i++) {
      const t = i / 150,
        a = t * Math.PI * 2 * turns
      const rr = radius * (0.68 + 0.32 * t)
      path.push(new T.Vector3(Math.cos(a) * rr, height * (0.5 - t), Math.sin(a) * rr))
    }
    crown = height / 2
  } else {
    // Four limbs in a row, joined at the crown: out along one, back along the next, and so on.
    const limbs = 4,
      width = c.size * 0.72,
      height = c.size * 0.78
    const xs: number[] = []
    for (let i = 0; i < limbs; i++) xs.push(-width / 2 + (width * i) / (limbs - 1))
    for (let i = 0; i < limbs; i++) {
      const x = xs[i],
        up = i % 2 === 0
      // Down the limb, then round the crown to the next one.
      for (let j = 0; j <= 16; j++) {
        const t = j / 16
        path.push(new T.Vector3(x, up ? -height / 2 + height * t : height / 2 - height * t, 0))
      }
      if (i < limbs - 1) {
        const nx = xs[i + 1]
        for (let j = 1; j <= 10; j++) {
          const t = j / 10,
            a = Math.PI * (up ? 1 - t : t)
          path.push(new T.Vector3((x + nx) / 2 + ((nx - x) / 2) * Math.cos(a), (height / 2) * Math.sin(a), 0))
        }
      }
    }
    crown = height / 2
  }
  const flat = path.map((p) => [p.x, p.y, p.z] as Vec)
  const outer = curve(g, wall, flat, r, detail ? Math.max(40, path.length) : 24)
  if (lights) {
    outer.userData.decor = true
    lights.push({
      index: e.slot || 0,
      lamp: wall,
      arc: lit!.arc,
      end: lit!.end,
      glow: lit!.glow,
      spectrum: lit!.spectrum,
    })
  }
  // The cap: a plug-in base, a screw base, or the flat two-pin of a circline.
  const base = s.compact!.startsWith('spiral') ? 'screw' : isRing ? 'gr8' : 'plug'
  if (base === 'screw') {
    cyl(g, alu, 0, -crown - 0.019, 0, 0.0135, 0.03)
    cyl(g, pbr('#1a1c1e', 0.5, 0.2), 0, -crown - 0.041, 0, 0.0128, 0.016)
    if (detail) ring(g, brass, 0, -crown - 0.032, 0, 0.0129, 0.0012, 'y')
  } else if (base === 'gr8') {
    box(g, enamel, 0, -crown * 0.98, 0, 0.052, 0.016, 0.028, 0.003)
    for (const i of [-1, 1]) cyl(g, steel, i * 0.008, -crown * 0.98 - 0.011, 0, 0.0011, 0.012)
  } else {
    box(g, enamel, 0, -crown - 0.012, 0, 0.036, 0.022, 0.03, 0.003)
    for (const i of [-1, 1]) cyl(g, steel, i * 0.0075, -crown - 0.026, 0, 0.0011, 0.009)
    if (detail) box(g, pbr('#dcd6c8', 0.7), 0, -crown - 0.012, 0.0155, 0.03, 0.018, 0.002)
  }
  if (detail) {
    const title = `${s.make.toUpperCase()}   ${s.model}`
    plane(
      g,
      text(title, '#292e34', undefined, 11),
      isRing ? crown * 0.62 : -c.size * 0.3,
      isRing ? crown * 0.62 : 0,
      r + 0.00005,
      0.075,
      0.007,
    )
  }
}
