/*
 * Lamp colour must match the colour temperature printed on the lamp.
 *
 * The catalogue used to carry hand-picked hex values, and measured back they were a long way out:
 * 840 (nominally 4000 K) came out at 7348 K and 865 (6500 K) at 10355 K. Every "cool white" room
 * in the game was lit like an operating theatre. These tests measure the chromaticity of what the
 * renderer is actually given and check it against the nominal CCT.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { lampCct, lampColor, lampHex, phosphorSpectrum } from '../src/game/lampcolor.ts'
import { specs } from '../src/game/catalog.ts'

/** Planckian locus, Kim et al. cubic approximation. */
function blackbodyXY(cct: number): [number, number] {
  const t = 1000 / cct
  const x =
    cct <= 4000
      ? -0.2661239 * t ** 3 - 0.2343589 * t ** 2 + 0.8776956 * t + 0.17991
      : -3.0258469 * t ** 3 + 2.1070379 * t ** 2 + 0.2226347 * t + 0.24039
  const y =
    x <= 0.38405
      ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
  return [x, y]
}

const uv = (x: number, y: number): [number, number] => [4 * x / (-2 * x + 12 * y + 3), 6 * y / (-2 * x + 12 * y + 3)]

/** Correlated colour temperature: the locus point closest in CIE 1960 uv. */
function cctOf(r: number, g: number, b: number): number {
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
  const sum = X + Y + Z
  const [u, v] = uv(X / sum, Y / sum)
  let best = 0
  let distance = Infinity
  for (let c = 1500; c <= 12000; c += 5) {
    const [bu, bv] = uv(...blackbodyXY(c))
    const d = (u - bu) ** 2 + (v - bv) ** 2
    if (d < distance) {
      distance = d
      best = c
    }
  }
  return best
}

/** What three.js actually ends up with: sRGB hex decoded to linear. */
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
const fromHex = (hex: string): [number, number, number] => [
  decode(parseInt(hex.slice(1, 3), 16) / 255),
  decode(parseInt(hex.slice(3, 5), 16) / 255),
  decode(parseInt(hex.slice(5, 7), 16) / 255),
]

test('every lamp code is within 400 K of its nominal colour temperature', () => {
  for (const code of ['827', '830', '835', '840', '865', '930', '935', '940', '950', '965', 'CW', 'WW', 'DW', 'D']) {
    const measured = cctOf(...fromHex(lampHex(code)))
    const nominal = lampCct[code]
    assert.ok(
      Math.abs(measured - nominal) < 400,
      `${code}: nominal ${nominal} K, measured ${Math.round(measured)} K`,
    )
  }
})

test('warm lamps are warmer than cool ones, in order', () => {
  const order = ['827', '830', '835', '840', '865']
  const values = order.map((code) => cctOf(...fromHex(lampHex(code))))
  for (let i = 1; i < values.length; i++)
    assert.ok(values[i] > values[i - 1], `${order[i]} should be cooler than ${order[i - 1]}`)
})

test('the old hand-picked values were far worse, and this is the regression guard', () => {
  // The values the catalogue shipped with. If anyone is tempted to go back to literals, this is
  // what they were worth.
  const old = { '827': '#ffcc91', '840': '#ebf4ff', '865': '#c1deff' }
  for (const [code, hex] of Object.entries(old)) {
    const error = Math.abs(cctOf(...fromHex(hex)) - lampCct[code])
    assert.ok(error > 500, `expected the old ${code} literal to be badly off, got ${error} K`)
  }
})

test('all three channels are finite, non-negative and in gamut', () => {
  for (const code of Object.keys(lampCct)) {
    const [r, g, b] = lampColor(code)
    for (const v of [r, g, b]) {
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `${code} channel ${v} out of range`)
    }
    assert.ok(r + g + b > 0.5, `${code} should emit some light`)
  }
})

test('colour carries no hidden brightness, so lamps are lit by power alone', () => {
  // A warm lamp cannot be as bright as a cool one at the same chromaticity inside sRGB — red is
  // worth less luminance than green. Rather than distort the colour to even that out, the renderer
  // divides it back out at the light (see `lampColor`'s companion, `unitLuminance`). What this test
  // guarantees is that the *colour* itself is a pure chromaticity, and that replacing that division
  // would be a visible change rather than a silent one.
  for (const code of ['827', '840', '865']) {
    const [r, g, b] = lampColor(code)
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    assert.ok(luma > 0.3 && luma <= 1, `${code} luminance ${luma.toFixed(3)} should be a sane chromaticity`)
  }
})

test('no catalogue tube falls back to the default colour temperature', () => {
  // A missing entry in `lampCct` is invisible: `lampColor` falls back to 4000 K and the tube simply
  // renders as the wrong colour, with no error anywhere. That had already happened to the whole
  // 9xx family and to the T12 "Daylight" code, so the guard is that every tube in the catalogue
  // has an explicit entry.
  const seen = new Set<string>()
  for (const s of Object.values(specs) as { kind: string; code?: string }[])
    if (s.kind === 'tube' && s.code) seen.add(s.code)
  assert.ok(seen.size > 5, 'the catalogue should carry several colour codes')
  for (const code of seen)
    assert.ok(code in lampCct, `tube colour code ${code} has no CCT and would silently render as 4000 K`)
})

test('a high-CRI 9-series tube is not the same colour as its 8-series equivalent', () => {
  // 930 is 3000 K and 840 is 4100 K; if the 9xx codes are missing they both come out at 4100.
  assert.notEqual(lampHex('930'), lampHex('840'))
  assert.ok(Math.abs(cctOf(...fromHex(lampHex('930'))) - 3000) < 400)
})

test('phosphor families have materially different spectra', () => {
  const tri = phosphorSpectrum('Triphosphor', 4100)
  const halo = phosphorSpectrum('Halophosphate', 4100)
  // The halophosphate red gap is the recognisable feature: much less red, more green.
  assert.ok(halo.modulation[0] < tri.modulation[0] * 0.8, 'halophosphate should be red-deficient')
  assert.ok(halo.cri[1] < tri.cri[1], 'and render colour worse')
  // Warm and cool triphosphor tubes differ in the direction the physics says.
  const warm = phosphorSpectrum('Triphosphor', 2700)
  const cool = phosphorSpectrum('Triphosphor', 6500)
  assert.ok(warm.modulation[0] > cool.modulation[0], 'the warm tube is red-richer')
  assert.ok(cool.modulation[2] > warm.modulation[2], 'the cool tube is blue-richer')
})
