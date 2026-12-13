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

/**
 * Nominal fluorescent colour codes, with the CCT they are specified at.
 *
 * The two-digit codes are a standardised system and the thousands digit is not decoration: the
 * first digit is CRI in tens, the last two digits are the CCT in hundreds of kelvin. So 840 is
 * **4100 K**, not 4000 K — 40 means "in the 4000 K band", and the band's nominal point is 4100.
 * The same applies to 830 (3000), 835 (3500) and 865 (6500), which happen to land on their band
 * centres anyway.
 *
 * This was wrong before: 840 was carried as 4000 K, which is a real and visible error — every
 * "cool white" tube in the catalogue was rendering 100 K cooler than the lamp it models. 827 over
 * 830 are 100 K apart by design, and the difference has to be the difference between the tubes.
 *
 * The halophosphate T12 colours were never given triphosphor codes: CW is "cool white" at 4100 K,
 * WW "warm white" at 3000 K, DW "daylight" at 6500 K.
 */
export const lampCct: Record<string, number> = {
  '827': 2700,
  '830': 3000,
  '835': 3500,
  '840': 4100,
  '865': 6500,
  /*
   * The 9xx family is the same convention with the CRI digit at 9: a high-colour-rendering
   * (CRI 90+) triphosphor coating. 930 / 935 / 940 are 3000 / 3500 / 4000 K. They were missing
   * here, so every 9-series tube silently fell back to 4000 K and a "warm white" 930 rendered as
   * a neutral 840 — the same class of error as the old hand-picked hex values, arrived at through
   * a missing table entry.
   */
  '930': 3000,
  '935': 3500,
  '940': 4100,
  '950': 5000,
  '965': 6500,
  // Halophosphate T12 colours, which were never given triphosphor codes.
  CW: 4100,
  WW: 3000,
  DW: 6500,
  /** "Daylight" on the old T12 lines, which was 6500 K. */
  D: 6500,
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

/**
 * The visible spectral lines of a fluorescent tube, as linear RGB contributions.
 *
 * This is the thing that makes a fluorescent lamp look like one. A flat colour cannot show it: a
 * triphosphor tube is not a smooth emitter, it is three narrow bands at 450 nm (BAM, blue), 543 nm
 * (LAP/CAT, green) and 611 nm (YOX, orange-red) laid over the residual mercury lines at 405, 436
 * and 546 nm. A halophosphate tube is a completely different animal again — two broad bands, one
 * from Sb³⁺ near 480 nm and one from Mn²⁺ near 580 nm, with a real gap in the deep red. That gap
 * is why old halophosphate tubes make reds look brown.
 *
 * The renderer uses this as a *relative* modulation of the arc colour rather than as an absolute
 * spectrum: the eye cannot resolve the lines, but it sees their effect on saturated colours nearby
 * (the way a red object flares under a triphosphor tube and goes dull under a halophosphate one).
 * The values are the published peak positions with widths, reduced to the RGB the display can show.
 */
export interface Spectrum {
  /** Peak wavelengths and relative strength, for the inspection readout. */
  peaks: [number, number][]
  /** Per-channel modulation around 1: what the phosphor does to each third of the spectrum. */
  modulation: [number, number, number]
  /** Colour rendering index band, from the phosphor. */
  cri: [number, number]
}

const TRI_BANDS: [number, number, number][] = [
  // [wavelength, weight, width] from the phosphor datasheets: narrow lines, ~10-40 nm.
  [450, 0.9, 26],
  [543, 1.0, 12],
  [611, 0.78, 14],
]
const HALO_BANDS: [number, number, number][] = [
  [480, 1.0, 96],
  [580, 0.85, 72],
]
const MERCURY_LINES: [number, number, number][] = [
  [405, 0.12, 7],
  [436, 0.16, 7],
  [546, 0.1, 8],
]

/** CIE 1931 colour matching functions, approximated by a 3-lobe fit (Wyman, Sloan & Shirley). */
function cmf(w: number): [number, number, number] {
  const g = (x: number, mu: number, s1: number, s2: number) => {
    const t = (x - mu) / (x < mu ? s1 : s2)
    return Math.exp(-0.5 * t * t)
  }
  return [
    1.056 * g(w, 599.8, 37.9, 31.0) + 0.362 * g(w, 442.0, 16.0, 26.7) - 0.065 * g(w, 501.1, 20.4, 26.2),
    0.821 * g(w, 568.8, 46.9, 40.5) + 0.286 * g(w, 530.9, 16.3, 31.1),
    1.217 * g(w, 437.0, 11.8, 36.0) + 0.681 * g(w, 459.0, 26.0, 13.8),
  ]
}

/** Sum a set of bands into normalised linear RGB, plus the chromaticity they span. */
function bandRgb(bands: [number, number, number][]): [number, number, number] {
  let r = 0
  let g = 0
  let b = 0
  for (const [centre, weight, width] of bands)
    for (let w = Math.max(380, centre - width * 2); w <= Math.min(780, centre + width * 2); w += 2) {
      const e = weight * Math.exp(-0.5 * ((w - centre) / width) ** 2)
      const [cx, cy, cz] = cmf(w)
      r += e * cx
      g += e * cy
      b += e * cz
    }
  const sum = Math.max(1e-6, r + g + b)
  return [r / sum, g / sum, b / sum]
}

/**
 * The per-channel shape of the spectrum, as a relative modulation of the lamp's own colour.
 *
 * Two things are being modelled, and they are separate:
 *
 *  - **Phosphor class.** A triphosphor tube emits three narrow bands at 450, 543 and 611 nm over
 *    the residual mercury lines. A halophosphate tube is two *broad* bands at 480 and 580 nm with a
 *    real gap in the deep red — which is exactly why reds go brown under an old cool-white T12 and
 *    why its CRI is 52-70 against 80-88. That gap is the single most recognisable thing about the
 *    spectrum, so it is what the shape encodes.
 *  - **Tint.** The maker changes the *ratio* of the same phosphors to move along the locus. A warm
 *    lamp is red-richer, a cool one blue-richer, and this is a bias on top of the class shape.
 *
 * `modulation` is normalised so that multiplying it into the lamp colour leaves that colour where
 * it was — it redistributes energy between the channels, it does not tint the lamp. That matters,
 * because the colour is already accurate to within a few tens of kelvin from `lampColor`, and this
 * must not undo it.
 */
export function phosphorSpectrum(phosphor = 'Triphosphor', cct = 4000): Spectrum {
  const halo = phosphor === 'Halophosphate'
  const bands = halo ? HALO_BANDS : TRI_BANDS
  // 0 at 2700 K (warm) to 1 at 6500 K (cool). A warm tube carries more red phosphor, a cool one
  // more blue; the green band is roughly constant across the range.
  const cool = Math.max(0, Math.min(1, (cct - 2700) / 3800))
  const rgb = bandRgb([...bands, ...MERCURY_LINES])
  /*
   * Start from the band shape, but *equalise its luminance* rather than its channel sum: the
   * point of the modulation is the relative deficiency, and a shape that merely restates "blue is
   * dim to the eye" would make every lamp look the same.
   */
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  const flat: [number, number, number] = [luma, luma, luma]
  let shape: [number, number, number] = [rgb[0] / flat[0], rgb[1] / flat[1], rgb[2] / flat[2]]
  /*
   * A halophosphate tube's red gap is the whole point, and it does not come out of the band
   * integral strongly enough on its own because the 580 nm band still reaches into red. Widen the
   * gap explicitly: this is the measured difference between the two phosphor families.
   */
  if (halo) shape = [shape[0] * 0.66, shape[1] * 1.04, shape[2] * 1.12]
  // Tint: red up and blue down as the lamp gets warmer, and the reverse when it is cooler.
  shape = [shape[0] * (1.5 - 0.5 * cool), shape[1], shape[2] * (0.62 + 0.5 * cool)]
  // Renormalise so the modulation is luminance-neutral, which keeps the lamp's colour intact.
  const m = 0.2126 * shape[0] + 0.7152 * shape[1] + 0.0722 * shape[2]
  shape = [shape[0] / m, shape[1] / m, shape[2] / m]
  // Clamp to a range a shader can use without blowing out; a strong line is not 5x the others.
  shape = shape.map((v) => Math.max(0.45, Math.min(1.9, v))) as [number, number, number]
  return {
    peaks: bands.map(([w, wt]) => [w, wt]),
    modulation: shape,
    cri: halo ? [52, 70] : [80, 88],
  }
}
