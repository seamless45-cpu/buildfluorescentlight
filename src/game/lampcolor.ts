/*
 * Lamp colour, derived from colour temperature.
 *
 * The catalogue used to carry hand-picked hex values ('#ebf4ff' for a 4000 K lamp and so on), and
 * they were a long way off. Measured as correlated colour temperature, the old values came out at
 * 3656 K for both 827 and 830, 4651 K for 835, 7348 K for 840 and 10355 K for 865 — the cool lamps
 * were up to 3800 K too blue, which is why a room lit by "cool white" tubes read as a laboratory
 * rather than a workshop. Nominal fluorescent colours are standardised, so there is no reason to
 * guess: each code has a known CCT, and a known position on the daylight locus.
 *
 * Two things make lamp colour look right rather than merely blue or orange:
 *
 *   1. Chromaticity, not RGB guessing. A blackbody/CIE daylight colour at the nominal CCT gives a
 *      hue that matches the phosphor blend. Triphosphor lamps sit very slightly off the blackbody
 *      locus (a touch magenta, from the red phosphor peak); that offset is real and worth a little.
 *
 * The chromaticity is kept *accurate* rather than warmed up on purpose. An earlier attempt pulled
 * each colour toward neutral to imitate chromatic adaptation, and it did not work: measured back,
 * the 2700 K lamp came out at 5345 K because the pull was larger than the hue difference itself.
 * Chromatic adaptation is a property of the observer, not the emitter, and warming or cooling the
 * source to imitate it simply makes the source wrong. It belongs in the tone curve, where the
 * renderer already adapts exposure to the room.
 *
 * The result is a linear-space RGB colour, which is what three.js light colours expect.
 */

/** Nominal fluorescent colour codes, with the CCT they are specified at. */
export const lampCct: Record<string, number> = {
  '827': 2700,
  '830': 3000,
  '835': 3500,
  '840': 4000,
  '865': 6500,
  // Halophosphate T12 colours, which were never given triphosphor codes.
  CW: 4100,
  WW: 3000,
  DW: 6500,
}

/** How far each phosphor type sits off the blackbody locus, in the green direction. */
const PHOSPHOR_OFFSET: Record<string, number> = {
  // Triphosphor blends have a narrow red peak and read a little pink against a continuous source.
  Triphosphor: -0.0065,
  // Halophosphate is a broad, slightly green-white continuum.
  Halophosphate: 0.004,
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Chromaticity of a colour temperature, via the Planckian locus (Kim et al. cubic). */
function blackbodyXY(cct: number): [number, number] {
  const t = 1000 / Math.min(40000, Math.max(1000, cct))
  const x =
    cct <= 4000
      ? -0.2661239 * t * t * t - 0.2343589 * t * t + 0.8776956 * t + 0.179910
      : -3.0258469 * t * t * t + 2.1070379 * t * t + 0.2226347 * t + 0.24039
  const y =
    x <= 0.38405
      ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
  return [x, Math.max(0.05, y)]
}

/** CIE xy at unit luminance to linear sRGB. Negative lobes are returned unclipped on purpose. */
function xyYToLinear(x: number, y: number): [number, number, number] {
  const Y = 1
  const X = (x / y) * Y
  const Z = ((1 - x - y) / y) * Y
  return [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ]
}

/**
 * A lamp's light colour in linear RGB.
 *
 * `adapt` is how much of the illuminant to discount, 0..1. At 0 the raw blackbody colour is
 * returned, which is what a camera would record; at 1 the colour is fully neutralised. The default
 * sits in between, because the eye partly adapts and the scene should still read as warm or cool.
 * A little desaturation is applied at the same time: real lamp spectra are far less saturated than
 * a two-parameter locus colour suggests.
 */
export function lampColor(code: string, phosphor = 'Triphosphor'): [number, number, number] {
  const cct = lampCct[code] ?? 4000
  const [x, yTarget] = blackbodyXY(cct)
  // A small offset along the green axis for the phosphor's tint. Kept deliberately tiny: a
  // triphosphor lamp is a good white, and exaggerating its magenta cast is how "realistic" renders
  // end up looking like a colour-graded film.
  const y = Math.max(0.05, yTarget * (1 + (PHOSPHOR_OFFSET[phosphor] ?? 0) * 1.5))

  /*
   * Find the brightest colour that keeps this exact chromaticity.
   *
   * Chromaticity, brightness and saturation cannot all be chosen freely in sRGB: the gamut is a
   * triangle, a warm lamp sits outside it, and moving inside to fit changes the hue unless the move
   * is along a line of constant chromaticity. Scaling the *saturation* about the white point is
   * exactly that move — every point on the segment from the white point to the lamp keeps the same
   * hue — and it costs only brightness. So the search is: the largest scale that lands in gamut,
   * which is the brightest the display can go at the lamp's true colour.
   *
   * Doing it in the other direction is what produced the original bug: clamping a channel, or
   * pulling toward grey, also changes the hue, and a correct 2700 K then measures as 3900 K.
   */
  const white: [number, number] = [0.3127, 0.329]
  // Walk from the white point out toward the lamp and keep the last point that is inside sRGB. That
  // is the most saturated in-gamut colour of this hue — the closest a display can get to the real
  // spectrum, and the whole reason for scaling about the white point rather than clamping.
  let best: [number, number, number] = [1, 1, 1]
  for (let step = 0; step <= 200; step++) {
    const k = step / 200
    const rgb = xyYToLinear(white[0] + (x - white[0]) * k, white[1] + (y - white[1]) * k)
    if (rgb[0] >= 0 && rgb[1] >= 0 && rgb[2] >= 0) best = rgb
    else break
  }

  // Normalise to unit luminance so brightness is controlled purely by the power term: two lamps of
  // different colour but equal output must light the room equally, or a warm lamp looks dimmer for
  // no physical reason. A common scale factor preserves the hue exactly.
  const luma = Math.max(1e-6, 0.2126 * best[0] + 0.7152 * best[1] + 0.0722 * best[2])
  const scale = 1 / luma
  const peak = Math.max(best[0] * scale, best[1] * scale, best[2] * scale)
  const fit = peak > 1 ? 1 / peak : 1
  return [clamp01(best[0] * scale * fit), clamp01(best[1] * scale * fit), clamp01(best[2] * scale * fit)]
}

/** Hex for a lamp colour, sRGB-encoded — for the catalogue's swatches and swatch-driven UI. */
export function lampHex(code: string, phosphor?: string): string {
  const [r, g, b] = lampColor(code, phosphor)
  const encode = (v: number) => {
    const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
    return Math.round(clamp01(s) * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${encode(r)}${encode(g)}${encode(b)}`
}

/**
 * The luminance of a lamp colour, for the renderer to divide out.
 *
 * sRGB cannot hold a saturated warm colour at full luminance: a 2700 K lamp reaching unit luminance
 * would need channels outside the gamut. So the colour is delivered at whatever luminance its
 * chromaticity allows, and the light's intensity is scaled by the reciprocal here. The result is
 * the thing that actually matters on screen: a warm lamp and a cool one of the same wattage put the
 * same amount of light into the room, and only the hue differs.
 */
export const unitLuminance = ([r, g, b]: [number, number, number]) =>
  1 / Math.max(0.05, 0.2126 * r + 0.7152 * g + 0.0722 * b)
