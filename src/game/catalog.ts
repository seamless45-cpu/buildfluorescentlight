import { ballastLines, holderLines, makers, starterLines, tubeLines } from './components'

export const groups = {
  fixture: 'Fixtures',
  tube: 'Tubes',
  magnetic: 'Magnetic ballasts',
  electronic: 'Electronic ballasts',
  glow: 'Glow starters',
  safety: 'Safety starters',
  starter: 'Electronic starters',
  switch: 'Switches',
  dimmer: 'Dimmers',
  wire: 'Cables',
  conduit: 'Conduits',
  junction: 'Junction boxes',
  power: 'Power sources',
  mount: 'Mounting',
  hardware: 'Fixture parts',
  structure: 'Structures',
  furniture: 'Furniture',
}
export type Kind = keyof typeof groups
export type Vec = [number, number, number]
export type Quat = [number, number, number, number]
export type Tube = 'T5' | 'T8' | 'T12'
/**
 * Lamp forms that are not a straight length of glass: the compact fluorescent (folded or spiral) and
 * the circline ring. They share the tube electrical model — a low-pressure mercury arc in argon with
 * a phosphor, a hot cathode at each end — but not the geometry, so they carry their own footprint
 * rather than a `ft` length off `profiles`.
 */
export type Shape = 'linear' | 'cfl' | 'circline'
/**
 * The lamp makers, and the engineering they are known for. Numbers are relative to a generic
 * lamp: `arc` scales the running current, `light` the lumens for the same power, `life` the
 * hours before the emitter is gone, `strike` how easily a cold cathode starts, `warm` how quickly
 * the tube reaches full output, and `bias` how strongly the tube blackens at its ends.
 */
export interface Brand {
  make: string
  /** Tube families this maker builds, and the bases it uses. */
  range: Tube[]
  /** Engineering signature of the lamp: lower arc current runs a longer arc on the same watts. */
  arc: number
  light: number
  life: number
  strike: number
  warm: number
  bias: number
  /** The model prefix used on the glass. */
  code: string
  /** A note shown in the inspector. */
  note: string
}
/**
 * The lamp makers, keyed as the rest of the game expects. `components.ts` holds the real product
 * lines; this is the flattened engineering signature of each maker, which is what the simulation
 * reads when it needs to know how a particular brand's cathode behaves.
 */
export const brands: Record<string, Brand> = Object.fromEntries(
  makers.map((m) => [
    m.key,
    {
      make: m.make,
      range: (['T8', 'T5', 'T12'] as Tube[]).filter((t) => m.range.includes('tube') || t === 'T8'),
      arc: m.arc,
      light: m.light,
      life: m.life,
      strike: m.strike,
      warm: m.warm,
      bias: m.bias,
      code: m.code,
      note: m.note,
    },
  ]),
)

/** The real part behind a catalog entry, for the shop and the field guide to print. */
export interface Lineage {
  /** The maker's product family: "TL-D Super 80", "QUICKTRONIC", "S10". */
  family: string
  /** Rated life in hours, and the starts it is rated at, for tubes. */
  hours?: number
  starts?: number
  /** Lumen maintenance at 2 000 h, for tubes. */
  maintain?: number
  /** Losses in the ballast itself, for ballasts. */
  loss?: number
  /** Starter closing time and failed-strike limit, for starters. */
  close?: number
  limit?: number
  /** Rated current of a holder or block, amps. */
  amps?: number
  /** Contact resistance as a fraction of the ballast impedance. */
  ohm?: number
}

export interface Spec {
  sku: string
  kind: Kind
  name: string
  model: string
  style: string
  make: string
  variant: number
  color?: string
  tube?: Tube
  ft?: number
  /**
   * What the lamp physically is. A straight tube is the default; a compact or a circline shares the
   * discharge but not the footprint, so it is described by `compact` instead of `ft`.
   */
  shape?: Shape
  /** Key into `compacts`, for a lamp that is not a straight tube. */
  compact?: string
  /** The lamp's cap, printed on the part: G24d-2, E27, GX10q. Only compacts carry one. */
  cap?: string
  watts?: number
  minW?: number
  tint?: string
  /** The printed colour code: 827, 840, CW. The tens digit is CRI and the last two are CCT/100. */
  code?: string
  phosphor?: string
  /** Rated life in hours, the starts it is rated at, and rated lumen maintenance at 40% of it. */
  hours?: number
  starts?: number
  maintain?: number
  lamps?: number
  width?: number
  start?: string
  dim?: boolean
  channels?: number
  size?: Vec
  internal?: boolean
  cover?: boolean
  note?: string
  /** What a plain tube needs from a ballast: its arc current band at 4 ft. */
  current?: number
  /** Mains current a choke is built for, in the same arbitrary units. */
  rated?: number
  /**
   * Ballast factor: the fraction of the lamp's rated lumens this gear produces.
   *
   * ANSI C82.1 sets a floor of 0.925 for a "normal" ballast, but the real market runs from about
   * 0.78 for deliberately under-driven low-energy gear to 1.15 for high-output gear. It is the
   * single biggest reason two rooms with identical fittings and identical tubes can look
   * different, and the catalogue had no notion of it at all.
   */
  factor?: number
  /**
   * The design a manufacturer brought to the lamp: its base, its seating method and, for tubes,
   * how hard the filament is driven and how efficient the coating is. Same-rated lamps from
   * different brands are interchangeable but do not behave identically.
   */
  brand?: Brand
  /** Arc current in amps for this particular tube, which differs between brands. */
  lamp?: number
  /**
   * The lamp a ballast was wound or programmed for, kept on the derived variants too: `tube`/`ft`
   * describe the rating shown in the shop, which changes with the variant, while this does not.
   */
  /**
   * The lamp a ballast was wound or programmed for. `compact` is set instead of `tube`/`ft` on gear
   * built for a folded lamp, which has neither a linear gauge nor a length in feet.
   */
  builtFor?: { tube?: Tube; ft?: number; watts: number; compact?: string }
  /** Which brand family this part belongs to, for filtering. */
  brandKey?: string
  /** The real product this entry represents, and its published figures. */
  lineage?: Lineage
}

export interface Part {
  id: string
  sku: string
  p: Vec
  q: Quat
  parts: Part[]
  size?: Vec
  slot?: number
  age: number
  /**
   * How many times this lamp has been ignited. Emitter is lost per start, not only per hour, which
   * is why an instant-start lamp dies young and a programmed-start one lives to its rated hours.
   */
  starts?: number
  fault?: boolean
  open?: boolean
  channels: number[]
  level: number
  name?: string
  finish?: string
}

// Physical constants for the compatibility model. A choke is a series inductor, so its current is
// roughly supply voltage over impedance; a tube's arc current is what its own impedance settles at.
export const MAINS = 230
/** A choke rated at `amps` for a 4 ft lamp, and the DCR that gives it that current. */
export const chokeOhm = (amps: number) => MAINS / amps
export const specs: Record<string, Spec> = {}
function add(
  sku: string,
  kind: Kind,
  name: string,
  model: string,
  style: string,
  variant: number,
  extra: Partial<Spec> = {},
) {
  specs[sku] = { sku, kind, name, model, style, variant, make: 'Lumen', ...extra }
  // A ballast records the lamp it was built for the moment it is registered; variants copy it.
  const s = specs[sku]
  if (s.kind === 'magnetic' || s.kind === 'electronic')
    s.builtFor = s.compact
      ? { compact: s.compact, watts: s.watts || 18 }
      : { tube: s.tube!, ft: s.ft || 4, watts: s.watts || 36 }
}
export const tubeDiam = { T5: 0.0159, T8: 0.0254, T12: 0.0381 }
/** Glass gauge of a compact or circline lamp. Both are built from 12 mm tube, as the real ones are. */
export const CFL_DIAM = 0.012
/**
 * The real compact and circline lamps, by their published figures.
 *
 * `size` is the overall footprint in metres (a CFL's is its folded envelope, a circline's its
 * outside diameter), `tubeLen` is the developed length of the arc path — which is what governs the
 * discharge voltage and therefore the wattage, and is much longer than the footprint, because the
 * tube is folded or coiled. `amps` is the published operating current, which is what a ballast has
 * to supply and is where a compact differs most from a 4 ft tube: the same power in a fifth of the
 * arc length means a much higher current density.
 */
export const compacts: Record<string, {
  name: string
  shape: Shape
  watts: number
  /** Overall outside size in metres: folded envelope for a CFL, diameter for a circline. */
  size: number
  /** Developed arc length in metres. */
  tubeLen: number
  /** Operating arc current in amps. */
  amps: number
  /** The cap: a 4-pin plug-in, a GU24 twist-lock, a screw base or a 2D/GR8. */
  cap: string
  note: string
}> = {
  'plc-18': { name: 'PLC 18 W', shape: 'cfl', watts: 18, size: 0.11, tubeLen: 0.38, amps: 0.21, cap: 'G24d-2', note: 'PLC: four parallel limbs, the ceiling-fitting workhorse' },
  'plc-26': { name: 'PLC 26 W', shape: 'cfl', watts: 26, size: 0.13, tubeLen: 0.55, amps: 0.29, cap: 'G24d-3', note: 'PLC 26: same envelope, longer developed arc, noticeably hotter' },
  'spiral-20': { name: 'Spiral 20 W', shape: 'cfl', watts: 20, size: 0.105, tubeLen: 0.5, amps: 0.185, cap: 'E27', note: 'Spiral: a coil in a screw base, the retrofit lamp' },
  'spiral-23': { name: 'Spiral 23 W', shape: 'cfl', watts: 23, size: 0.115, tubeLen: 0.58, amps: 0.21, cap: 'E27', note: 'Spiral 23: the standard 100 W incandescent replacement' },
  'circline-22': { name: 'Circline 22 W', shape: 'circline', watts: 22, size: 0.2, tubeLen: 0.54, amps: 0.22, cap: 'GX10q', note: 'Circline: a full ring, so the lamp is its own reflector' },
  'circline-40': { name: 'Circline 40 W', shape: 'circline', watts: 40, size: 0.3, tubeLen: 0.96, amps: 0.36, cap: 'GX10q-4', note: 'Circline 40: the large ring, hung under a diffuser' },
}
export const profiles: Record<Tube, Record<number, [number, number]>> = {
  T5: { 2: [0.549, 14], 4: [1.149, 28], 5: [1.449, 35] },
  T8: { 2: [0.59, 18], 4: [1.2, 36], 5: [1.5, 58], 8: [2.37, 70] },
  T12: { 2: [0.59, 20], 4: [1.2, 40], 5: [1.5, 65], 8: [2.37, 100] },
}
/**
 * The lamp's overall size in metres.
 *
 * A straight tube is its length in feet off `profiles`; a compact or circline has no `ft`, so its
 * envelope comes from `compacts`. Everything that lays out metalwork calls this, so the two kinds
 * of lamp are interchangeable here even though their shapes are not.
 */
export const length = (s: Spec) =>
  s.compact ? (compacts[s.compact]?.size ?? 0.11) : profiles[s.tube!][s.ft!][0]
// A profile controls the metalwork, in addition to the lamp pitch and the optical stack.
const fixtures: [string, string, number, number, Tube, number, boolean?][] = [
  ['Twin batten', 'twin', 2, 4, 'T8', 0.153],
  ['Single batten', 'single', 1, 4, 'T8', 0.072],
  ['Four-lamp channel', 'quad', 4, 4, 'T8', 0.32],
  ['Slimline batten', 'slim', 1, 4, 'T5', 0.05],
  ['Industrial striplight', 'strip', 2, 5, 'T8', 0.18],
  ['Suspended striplight', 'pendant', 2, 4, 'T8', 0.192],
  ['Exposed reflector', 'reflector', 2, 4, 'T12', 0.28],
  ['Enclosed diffuser', 'diffuser', 1, 4, 'T8', 0.129, true],
  ['Wraparound', 'wrap', 2, 4, 'T8', 0.246, true],
  ['Prismatic diffuser', 'prism', 2, 4, 'T8', 0.23, true],
  ['Opal diffuser', 'opal', 2, 4, 'T5', 0.172, true],
  ['Weatherproof', 'weather', 1, 5, 'T8', 0.125, true],
  ['Vapor-tight', 'vapor', 2, 5, 'T8', 0.166, true],
  ['Industrial sealed', 'sealed', 2, 4, 'T12', 0.22, true],
  ['Recessed troffer', 'troffer', 4, 4, 'T8', 0.595, true],
  ['Surface troffer', 'surface', 2, 4, 'T8', 0.32, true],
  ['Louvered fixture', 'louver', 2, 4, 'T5', 0.287, true],
  ['Parabolic louver', 'parabolic', 4, 4, 'T8', 0.605, true],
  ['Recessed modular', 'modular', 4, 2, 'T5', 0.595, true],
  ['Suspended office', 'office', 2, 4, 'T5', 0.257, true],
  ['Industrial high-bay', 'highbay', 4, 5, 'T8', 0.51],
  ['Factory array', 'factory', 6, 4, 'T5', 0.58],
  ['Heavy-duty reflector', 'heavy', 2, 5, 'T12', 0.39],
  ['Long industrial batten', 'long', 2, 8, 'T12', 0.187],
  ['Warehouse reflector', 'warehouse', 4, 8, 'T8', 0.48],
  ['Under-cabinet', 'under', 1, 2, 'T5', 0.067, true],
  ['Decorative sconce', 'sconce', 1, 2, 'T8', 0.164, true],
  ['Emergency batten', 'emergency', 1, 4, 'T8', 0.109, true],
  ['Twin industrial channel', 'channel', 2, 5, 'T8', 0.245],
  ['Surface utility light', 'utility', 1, 2, 'T12', 0.146, true],
]
fixtures.forEach(([name, style, lamps, ft, tube, width, cover], i) => {
  add(style, 'fixture', name, `LX-${100 + i * 3}-${lamps}`, style, i, {
    lamps,
    ft,
    tube,
    width,
    cover,
    internal: true,
    watts: profiles[tube][ft][1],
  })
})

/**
 * Arc current of a tube when it runs on the right gear, in amps. A 4 ft 36 W T8 is about 0.43 A;
 * shorter lamps run harder, longer ones softer, and the thin T5 is a different animal.
 */
export function arcCurrent(s: Spec) {
  /*
   * A compact or circline carries its own published current.
   *
   * This matters more than it looks. A 20 W spiral has roughly the same arc current as an 18 W
   * PLC (about 0.2 A) but a developed arc only half as long as a 2 ft tube, so the current density
   * in the glass is far higher than in any linear lamp — which is why a compact runs its phosphor
   * hotter, loses light faster and is more sensitive to being burned base-up. Falling through to
   * the 0.43 A default below would have made every compact look like a 4 ft tube to the ballast.
   */
  if (s.compact) return compacts[s.compact]?.amps ?? 0.2
  /*
   * A ballast built for a compact drives that lamp at the lamp's own current, which is published.
   * This has to come before the linear default below, or a PLC ballast would be rated at 0.43 A —
   * more than twice what an 18 W compact draws — and the mismatch check would then refuse to run
   * the lamp it was built for.
   */
  if (s.builtFor?.compact) return compacts[s.builtFor.compact]?.amps ?? 0.2
  if (!s.tube || !s.ft || !s.watts) return 0.43
  const base = { T5: 0.17, T8: 0.43, T12: 0.42 }[s.tube]
  const length = Math.pow(4 / s.ft, 0.55)
  const power = Math.pow(36 / s.watts, 0.28)
  // Each maker winds its cathodes and strikes its arc slightly differently; that shows up here.
  return base * length * power * (s.brand?.arc ?? 1)
}
/**
 * What a ballast will push through a tube it was not built for.
 *
 * A magnetic choke is rated for one lamp: at its design current the lamp arc has just enough
 * voltage to absorb the rest of the mains, which is what limits the current. Fit a longer tube and
 * the arc needs more volts, so the current sags; fit a shorter one and the choke pushes too hard.
 * The rated current is therefore the starting point, adjusted for how far the lamp is from the one
 * the choke was wound for. An electronic ballast regulates its lamp directly and holds current
 * across a wide range, only stalling when the lamp is far outside its class.
 */
export function ballastCurrent(s: Spec, tube?: Spec) {
  if (!isBallast(s)) return 0
  const design = s.builtFor ?? { tube: s.tube, ft: s.ft || 4, watts: s.watts || 36 }
  const built = arcCurrent({ ...s, tube: design.tube, ft: design.ft, watts: design.watts })
  const rated = (s.kind === 'electronic' ? s.current : s.rated) ?? built
  /*
   * A compact pair is matched by lamp, not by geometry.
   *
   * A PLC ballast is built for exactly one lamp and there is no "fit a longer tube and watch the
   * current sag" story to tell: the lamp either plugs into the can or it does not. So this reports
   * the design current and stops, rather than dividing by a `ft` that does not exist.
   */
  if (design.compact) return rated
  if (!tube || !tube.tube || !tube.ft) return rated
  // The lamp the gear was designed for: exactly rated current, no drift at all.
  if (tube.tube === design.tube && tube.ft === design.ft) return rated
  const want = arcCurrent(tube)
  // How far the fitted lamp is in volts from the one the gear was built for.
  const span = Math.log(Math.max(0.2, (tube.ft * want) / ((design.ft ?? 4) * built)))
  if (s.kind === 'electronic') {
    // A programmed ballast will not drive an arc far longer than its own; a shorter lamp it can
    // still run, at its own current, so the tube is overdriven rather than the gear refusing.
    return span > 0.45 ? rated * Math.exp(-1.6 * (span - 0.45)) : rated
  }
  // Sags for a longer lamp, pushes harder for a shorter one, as the voltage balance shifts.
  return rated * Math.exp(-0.75 * span)
}
const tag = (s: Spec) => {
  if (s.kind === 'tube') s.current = +(s.current ?? arcCurrent(s)).toFixed(3)
  if (isBallast(s)) s.rated = +(s.rated ?? ballastCurrent(s)).toFixed(3)
  return s
}

// Other compatible lengths and ratings use the same construction series.
export function rated(base: Spec, tube: Tube, ft: number) {
  const sku = base.style + ':' + tube + ft
  const watts = profiles[tube][ft]?.[1]
  if (!watts || (tube === base.tube && ft === base.ft)) return base
  if (!specs[sku]) {
    // A variant is the same gear wound for a different lamp, so its rating changes and what it
    // was built for moves with it. A brand's own lamp current rides along unchanged.
    specs[sku] = tag({
      ...base,
      sku,
      ft,
      tube,
      watts,
      model: base.model + '-' + tube + '-' + watts,
      builtFor: base.brand ? undefined : base.builtFor,
      current: base.kind === 'electronic' ? base.brand?.arc ? arcCurrent({ ...base, tube, ft, watts }) : undefined : undefined,
      rated: undefined,
    })
    if (!base.brand) specs[sku].builtFor = { tube, ft, watts }
  }
  return specs[sku]
}
export const isBallast = (s: Spec) => s.kind === 'electronic' || s.kind === 'magnetic'
export const isStarter = (s: Spec) => s.kind === 'glow' || s.kind === 'safety' || s.kind === 'starter'
export const isInsert = (s: Spec) => isBallast(s) || isStarter(s) || s.kind === 'tube' || s.kind === 'hardware'
export const isRoute = (s: Spec) => s.kind === 'wire' || (s.kind === 'conduit' && s.style !== 'bend')
export const isBuilding = (s: Spec) => s.kind === 'structure' || s.kind === 'furniture'
export const isNode = (s: Spec) => ['power', 'fixture', 'junction', 'switch', 'dimmer'].includes(s.kind)
export const usesStarter = (s: Spec) => s.kind === 'magnetic' && s.start === 'Preheat'

const controls: [string, number][] = [
  ['Single-gang', 1],
  ['Double-gang', 2],
  ['Push buttons', 3],
  ['Toggle switch', 1],
  ['Rocker switch', 1],
  ['Industrial switch', 1],
  ['Surface switch', 1],
  ['Recessed switch', 1],
  ['Fixture switch', 1],
  ['Multi-group switch', 4],
  ['Rotary dimmer', 1],
  ['Slide dimmer', 1],
  ['Electronic dimmer', 1],
  ['Brightness controller', 1],
  ['Fixture dimmer', 1],
  ['Group dimmer', 3],
]
controls.forEach(([name, channels], i) =>
  add('ctrl' + i, i < 10 ? 'switch' : 'dimmer', name, `K${i + 1}-${channels}`, 'ctrl' + i, i, {
    channels,
    internal: true,
  }),
)
const supplies: [string, Kind, string?, string?, number?][] = [
  ['Power supply', 'power', 'power'],
  ['Distribution cabinet', 'power', 'distribution'],
  ['Junction box', 'junction', 'junction'],
  ['Junction enclosure', 'junction', 'enclosure'],
  ['Inline connector', 'junction', 'connector'],
  ['Flexible cable', 'wire', 'cable', '#f06b24', 0.013],
  ['Rubber cable', 'wire', 'rubber', '#25282a', 0.017],
  ['White cable', 'wire', 'white', '#efece5', 0.01],
  ['Braided cable', 'wire', 'braid', '#506a79', 0.021],
  ['Steel conduit', 'conduit', 'pipe', '#aab1b2', 0.031],
  ['PVC conduit', 'conduit', 'pvc', '#e9e6dd', 0.023],
  ['Cable trunking', 'conduit', 'trunk', '#d7dbd9', 0.047],
  ['Conduit bend', 'conduit', 'bend'],
  ['Cable clip', 'mount', 'clip'],
  ['Cable holder', 'mount', 'clamp'],
  ['Mounting plate', 'mount', 'plate'],
  ['Suspension bracket', 'mount', 'hanger'],
  ['Lamp holder', 'hardware', 'socket'],
  ['Terminal block', 'hardware', 'block'],
  ['Reflector', 'hardware', 'reflect'],
  ['Protective cover', 'hardware', 'cover'],
  ['Mounting bracket', 'hardware', 'bracket'],
  ['Starter holder', 'hardware', 'base'],
]
supplies.forEach(([name, kind, style, color, width], i) =>
  add(style!, kind, name, `A-${i + 10}`, style!, i, { width, color, channels: 1 }),
)
const building: [string, string, Vec, Kind?][] = [
  ['Concrete wall', 'wall', [3, 2.8, 0.16]],
  ['Block wall', 'blocks', [3.6, 3, 0.17]],
  ['Brick wall', 'brick', [2.4, 2.7, 0.14]],
  ['Ceiling', 'ceiling', [3, 3, 0.14]],
  ['Floor slab', 'floor', [3, 3, 0.12]],
  ['Concrete pillar', 'pillar', [0.35, 3.5, 0.35]],
  ['Steel beam', 'beam', [3.2, 0.24, 0.16]],
  ['Timber beam', 'timber', [2.4, 0.18, 0.16]],
  ['Steel frame', 'frame', [2.8, 2.7, 0.16]],
  ['Doorframe', 'doorframe', [1.14, 2.2, 0.2]],
  ['Wood panel', 'panel', [1.8, 1.2, 0.05]],
  ['Window bay', 'window', [3, 3.9, 0.2]],
  ['Shutter door', 'shutter', [3, 3.2, 0.16]],
  ['Service door', 'door', [1.06, 2.19, 0.14]],
  ['Metal ceiling', 'roof', [4, 4, 0.12]],
  ['Service pipes', 'services', [3, 0.45, 0.26]],
  ['Steel column', 'post', [0.22, 4, 0.22]],
  ['Raised platform', 'platform', [3, 1.6, 0.26]],
  ['Stock shelves', 'shelves', [2.2, 2.45, 0.63], 'furniture'],
  ['Workbench', 'bench', [2.4, 0.92, 0.8], 'furniture'],
  ['Tool cabinet', 'cabinet', [0.91, 0.95, 0.56], 'furniture'],
  ['Locker', 'locker', [1, 1.96, 0.5], 'furniture'],
  ['Wall tool rack', 'rack', [2.32, 0.78, 0.056], 'furniture'],
  ['Work table', 'table', [1.6, 0.78, 0.8], 'furniture'],
  ['Storage boxes', 'cartons', [0.95, 0.83, 0.7], 'furniture'],
  ['Workshop stool', 'stool', [0.4, 0.65, 0.4], 'furniture'],
  ['Step ladder', 'ladder', [0.6, 1.92, 0.82], 'furniture'],
  ['Storage shelf', 'shelf', [1.62, 0.055, 0.43], 'furniture'],
  ['Pallet', 'pallet', [1.2, 0.17, 0.9], 'furniture'],
  ['Cable reel', 'reel', [0.6, 0.75, 0.7], 'furniture'],
]
building.forEach(([name, style, size, kind], i) =>
  add(style, kind || 'structure', name, `B-${10 + i}`, style, i, { size }),
)

// Expansion range. Registered after the original catalog so existing saves keep their SKUs.
const moreFixtures: [string, string, number, number, Tube, number, boolean?][] = [
  ['Hanging shop light', 'shoplight', 2, 4, 'T8', 0.23],
  ['Wire-guard striplight', 'caged', 2, 4, 'T8', 0.17, true],
  ['Explosion-proof fixture', 'exproof', 2, 4, 'T8', 0.21, true],
  ['Cleanroom teardrop', 'cleanroom', 1, 4, 'T8', 0.11, true],
  ['Exit sign light', 'exit', 1, 2, 'T5', 0.2, true],
  ['Inspection hand lamp', 'handlamp', 1, 2, 'T5', 0.052, true],
  ['Cove light channel', 'cove', 1, 4, 'T5', 0.07],
  ['Sports hall guard fixture', 'gymbay', 4, 4, 'T5', 0.46, true],
  ['Mirror vanity light', 'vanity', 1, 2, 'T8', 0.09, true],
  ['Retail continuous strip', 'retail', 1, 8, 'T8', 0.06],
]
moreFixtures.forEach(([name, style, lamps, ft, tube, width, cover], i) =>
  add(style, 'fixture', name, `LX-${200 + i * 4}-${lamps}`, style, 30 + i, {
    lamps,
    ft,
    tube,
    width,
    cover,
    internal: true,
    watts: profiles[tube][ft][1],
  }),
)
const moreControls: [string, Kind, number][] = [
  ['Pull-cord switch', 'switch', 1],
  ['Key switch', 'switch', 1],
  ['Emergency stop', 'switch', 1],
  ['Rotary isolator', 'switch', 1],
  ['Touch dimmer', 'dimmer', 1],
  ['Twin slide station', 'dimmer', 2],
]
moreControls.forEach(([name, kind, channels], i) =>
  add('ctrl' + (16 + i), kind, name, `K${17 + i}-${channels}`, 'ctrl' + (16 + i), 16 + i, { channels, internal: true }),
)
add('generator', 'power', 'Portable generator', 'PG-2200', 'generator', 40, { channels: 1 })
add('outlet', 'power', 'Wall socket outlet', 'WS-13', 'outlet', 41, { channels: 1 })
add('tray', 'conduit', 'Cable tray', 'A-40', 'tray', 42, { width: 0.11, color: '#aab0b1', channels: 1 })
add('flex', 'conduit', 'Flexible conduit', 'A-41', 'flex', 43, { width: 0.027, color: '#3c4145', channels: 1 })
add('flat', 'wire', 'Flat twin cable', 'A-42', 'flat', 44, { width: 0.012, color: '#c9ccc8', channels: 1 })
add('swa', 'wire', 'Armoured cable', 'A-43', 'swa', 45, { width: 0.026, color: '#1d2022', channels: 1 })
const moreBuilding: [string, string, Vec, Kind?][] = [
  ['Steel drum', 'drum', [0.58, 0.89, 0.58], 'furniture'],
  ['Traffic cone', 'cone', [0.36, 0.7, 0.36], 'furniture'],
  ['Fire extinguisher', 'extinguisher', [0.2, 0.62, 0.2], 'furniture'],
  ['Office desk', 'desk', [1.5, 0.74, 0.75], 'furniture'],
  ['Office chair', 'chair', [0.6, 0.98, 0.6], 'furniture'],
  ['Filing cabinet', 'filing', [0.47, 1.32, 0.62], 'furniture'],
  ['Drill press', 'press', [0.5, 1.72, 0.72], 'furniture'],
  ['Air compressor', 'compressor', [1.05, 0.86, 0.44], 'furniture'],
  ['Sawhorse', 'sawhorse', [1.1, 0.76, 0.5], 'furniture'],
  ['Wheelie bin', 'bin', [0.58, 1.07, 0.72], 'furniture'],
  ['Sofa', 'sofa', [1.9, 0.82, 0.86], 'furniture'],
  ['Hand truck', 'truck', [0.52, 1.25, 0.5], 'furniture'],
  ['Safety railing', 'railing', [2, 1.1, 0.06]],
  ['Mesh partition', 'mesh', [2.5, 2.2, 0.05]],
  ['Glass partition', 'glasswall', [2, 2.4, 0.07]],
]
moreBuilding.forEach(([name, style, size, kind], i) =>
  add(style, kind || 'structure', name, `B-${50 + i}`, style, 50 + i, { size }),
)

// The tube lines. Each one is a real family from a real maker: a length, a colour and a coating.
// The shop builds one part per combination, because that is how a lamp is ordered: nobody buys "a
// 4 ft triphosphor", they buy a TL-D 840.
const brandColourIndex = ['Warm white', 'Cool white', 'Neutral white', 'Daylight', 'Bright white']
for (const line of tubeLines) {
  const brand = brands[line.maker]
  for (const [tube, ft] of line.sizes) {
    if (!profiles[tube][ft]) continue
    const watts = profiles[tube][ft][1]
    for (const [name, color, code] of line.colours) {
      const variant = Math.max(0, brandColourIndex.indexOf(name))
      // The printed code is the maker's own: TL-D 36W/840, LUMILUX 36W/840, F40T12/CW.
      const printed =
        tube === 'T12' && line.phosphor === 'Halophosphate'
          ? `F${Math.round(watts * 1.0)}${tube}/${code}`
          : `${line.family.split(' ')[0] === 'TL-D' ? 'TL-D' : brand.code === 'F' ? 'F' : brand.code}${watts}W/${code}`
      const sku = `line-${line.maker}-${line.family}-${tube}-${ft}-${code}`
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
      add(sku, 'tube', `${brand.make} ${line.family} ${name}`, printed, tube, 20 + variant, {
        tube,
        ft,
        watts,
        tint: name,
        color,
        code,
        phosphor: line.phosphor,
        internal: true,
        make: brand.make,
        brand,
        brandKey: line.maker,
        lineage: {
          family: line.family,
          hours: line.hours,
          starts: line.starts,
          maintain: line.maintain,
        },
        note: line.note,
      })
    }
  }
}

/*
 * The housings a compact lamp actually lives in.
 *
 * These are not battens with a different lamp in them. A compact downlight is a recessed can with a
 * reflector and, on most of them, a diffuser over the lamp; the lamp is inside a *closed* volume
 * with a hot ballast compartment above it. That is the reason a 26 W compact in a fitter's recessed
 * can is a weaker light than the same lamp in an open fitting, and it is why the fitting matters to
 * this simulation's temperature model as much as to the geometry.
 */
const compactFittings: [string, string, string, number, boolean?][] = [
  ['Recessed compact downlight', 'cflrecess', 'plc-18', 0.155],
  ['Deep compact downlight', 'cfldeep', 'plc-26', 0.185],
  ['Surface compact downlight', 'cflsurface', 'plc-18', 0.165, true],
  ['Compact bulkhead', 'cflbulk', 'plc-26', 0.205, true],
  ['Circline ceiling fitting', 'circline', 'circline-40', 0.34, true],
  ['Circline bathroom fitting', 'circlinebath', 'circline-22', 0.235, true],
  ['Spiral pendant', 'cfllamp', 'spiral-23', 0.115],
]
compactFittings.forEach(([name, style, lamp, width, cover], i) => {
  const c = compacts[lamp]
  add(style, 'fixture', name, `LC-${60 + i * 5}`, style, 60 + i, {
    lamps: 1,
    tube: 'T8',
    width,
    cover,
    internal: true,
    watts: c.watts,
    compact: lamp,
    shape: c.shape,
    // A closed downlight or bulkhead, open pendant.
    note: cover
      ? 'Closed body: the lamp runs hot and loses more of its light than the rating suggests'
      : 'Open fitting: the lamp sees room air and runs near its rated output',
  })
})

/*
 * The compact fluorescent and circline lamps.
 *
 * These are the same discharge as a linear tube — mercury and argon at low pressure, a phosphor on
 * the glass, a hot cathode at each end — but folded or coiled to fit where a 4 ft tube cannot go.
 * That folding has real electrical consequences, and they are not cosmetic:
 *
 *  - The developed arc is much longer than the envelope, so the lamp can be small and still have a
 *    normal arc voltage.
 *  - The current density in 12 mm glass is far higher than in a T8, so the phosphor runs hotter.
 *  - Everything is closer to itself, so the lamp heats its own base. A compact in a sealed
 *    downlight runs 20-30 C above the same lamp in free air and loses a disproportionate share of
 *    its output; that is why the same lamp is rated differently in an enclosed fitting.
 *
 * The colour codes are the linear ones: 827, 830, 840, 865 mean exactly what they mean on a TL-D,
 * because the phosphor blend is the same.
 */
const compactColours: [string, string, string][] = [
  ['Warm white', '#ffd9a8', '827'],
  ['Cool white', '#eef3f7', '840'],
  ['Daylight', '#f2f7ff', '865'],
]
for (const [key, spec] of Object.entries(compacts)) {
  for (const [name, color, code] of compactColours) {
    const sku = `compact-${key}-${code}`
    add(sku, 'tube', `${spec.name} ${name}`, `${spec.cap} ${spec.watts}W/${code}`, 'cfl', 26, {
      shape: spec.shape,
      compact: key,
      watts: spec.watts,
      tint: name,
      color,
      code,
      phosphor: 'Triphosphor',
      cap: spec.cap,
      internal: true,
      make: 'Lumen',
      brand: brands['Philips'],
      brandKey: 'Philips',
      lineage: { family: spec.name, hours: 10000, starts: 5000, maintain: 0.86 },
      note: spec.note,
      width: spec.size,
    })
  }
}

// The ballast lines. A choke is a real lump of iron with a printed loss figure; electronic gear is
// a named product with a named starting method. Both are built for a specific lamp size, which is
// the thing that decides whether a player can swap them.
for (const line of ballastLines) {
  const brand = brands[line.maker]
  /*
   * A compact line is one product for one lamp, so it has no size table: synthesise a single row
   * for it rather than leaving `sizes` empty and skipping the line entirely.
   */
  const rows: [Tube | undefined, number][] = line.compact
    ? [[undefined, 0]]
    : line.sizes
  for (const [tube, ft] of rows) {
    const watts = tube === undefined ? 0 : profiles[tube]?.[ft]?.[1]
    if (!watts && !line.compact) continue
    /*
     * Compact-lamp gear is registered against its own lamp kind, not a 4 ft T8.
     *
     * A PLC ballast is a different product from a TL-D one: it drives one 18 W lamp at 0.21 A from
     * a case the size of a matchbox, and it has no concept of a lamp length in feet. Giving it
     * `tube: 'T8', ft: 4` — which is what a fall-through would do, since that is the only size row
     * these lines carry — would make it look interchangeable with batten gear and would wire a
     * 36 W ballast to an 18 W lamp.
     */
    const compact = line.compact ? compacts[line.compact] : undefined
    const sku = compact
      ? `gear-${line.maker}-${line.family}`.toLowerCase().replace(/[^a-z0-9-]/g, '')
      : `gear-${line.maker}-${line.family}-${tube}-${ft}`.toLowerCase().replace(/[^a-z0-9-]/g, '')
    add(sku, line.kind, `${brand.make} ${line.family} ${compact ? compact.name : `${watts} W`}`, `${line.model}-${compact ? compact.watts : watts}`, line.kind, 30, {
      ...(compact ? { compact: line.compact, watts: compact.watts } : { tube, ft, watts }),
      lamps: 1,
      start: line.start,
      internal: true,
      make: brand.make,
      brand,
      brandKey: line.maker,
      factor: line.factor,
      lineage: { family: line.family, loss: line.loss },
      note: line.note,
      ...(line.dim ? { dim: true } : {}),
    })
  }
  // Two-lamp versions of the same gear, for the twin fixtures. A twin choke is one core with two
  // windings, which is why it is a separate part and not two singles.
  const twin = line.sizes.find(([, ft]) => ft === 4)
  if (twin) {
    const watts = profiles[twin[0]][4][1]
    const sku = `gear-${line.maker}-${line.family}-twin`.toLowerCase().replace(/[^a-z0-9-]/g, '')
    add(sku, line.kind, `${brand.make} ${line.family} twin`, `${line.model}-2x${watts}`, line.kind, 31, {
      tube: twin[0],
      ft: 4,
      lamps: 2,
      watts,
      start: line.start,
      internal: true,
      make: brand.make,
      brand,
      brandKey: line.maker,
      factor: line.factor,
      lineage: { family: line.family, loss: line.loss },
      note: line.note + ', two-lamp version',
      ...(line.dim ? { dim: true } : {}),
    })
  }
}

// The starters. Every one of these is a real can with a printed range: the number on it is the lamp
// wattage it will actually operate, and fitting the wrong one is a fault the game reports.
for (const line of starterLines) {
  const brand = brands[line.maker]
  const sku = `can-${line.maker}-${line.model}`.toLowerCase().replace(/[^a-z0-9-]/g, '')
  add(sku, line.kind, `${brand.make} ${line.family}`, line.model, line.kind, 32, {
    watts: line.maxW,
    minW: line.minW,
    internal: true,
    make: brand.make,
    brand,
    brandKey: line.maker,
    lineage: { family: line.family, close: line.close, limit: line.limit },
    note: line.note,
    color: line.kind === 'safety' ? '#e06137' : line.kind === 'starter' ? '#4889d3' : '#fafaf2',
  })
}

// Holders and terminal blocks. They are not decoration: a holder's contacts carry the lamp current,
// and a worn one is a resistance in series with the arc.
for (const line of holderLines) {
  const brand = brands[line.maker]
  const sku = `fit-${line.maker}-${line.model}`.toLowerCase().replace(/[^a-z0-9-]/g, '')
  add(sku, 'hardware', `${brand.make} ${line.family}`, line.model, line.style, 33, {
    internal: true,
    make: brand.make,
    brand,
    brandKey: line.maker,
    lineage: { family: line.family, amps: line.amps, ohm: line.ohm },
    note: line.note,
  })
}

for (const s of Object.values(specs)) {
  if (isBallast(s) && !s.builtFor)
    s.builtFor = s.compact
      ? { compact: s.compact, watts: s.watts || 18 }
      : { tube: s.tube!, ft: s.ft || 4, watts: s.watts || 36 }
  tag(s)
}
/**
 * Pick a real part of a given kind for a lamp size.
 *
 * The templates build whole rooms, so every housing needs gear and a tube. Those are chosen from
 * the branded catalogue rather than from a stand-in series, in a fixed order, so a template always
 * contains the same named products: the first maker that builds the size, the cheapest starting
 * method that fits the housing. `prefer` lets a caller ask for a role (a dimmable ballast, a glow
 * starter) when the template is meant to show one.
 */
export function pick(sku: (s: Spec) => boolean, prefer?: (s: Spec) => number) {
  const found = catalog.filter(s => s.brand && sku(s))
  found.sort((a, b) => (prefer ? prefer(a) - prefer(b) : 0) || a.sku.localeCompare(b.sku))
  return found[0]?.sku
}
/** The tube a real Philips TL-D or equivalent is bought as, for a size and a colour. */
const tubeCodes = ['840', '830', '835', '865']
export function tubeFor(tube: Tube, ft: number, index = 0) {
  const code = tubeCodes[index % tubeCodes.length]
  return (
    catalog.find((s) => s.kind === 'tube' && s.brand && s.tube === tube && s.ft === ft && (s.model || '').endsWith(code))
      ?.sku ??
    catalog.find((s) => s.kind === 'tube' && s.brand && s.tube === tube && s.ft === ft)?.sku ??
    // A few trade sizes exist in the game's profile table without a branded line for every length,
    // so fall back to the nearest real lamp of the same family rather than an undefined part.
    catalog.find((s) => s.kind === 'tube' && s.brand && s.tube === tube)?.sku
  )
}
/** Electronic or magnetic gear of a given starting method, for a lamp size. */
export function gearFor(tube: Tube, ft: number, start?: string) {
  return pick(
    (s) => isBallast(s) && s.lamps === 1 && s.tube === tube && s.ft === ft && (!start || s.start === start),
    // Electronic gear is the modern default: no starting can to lose, and the gentlest strike.
    // A magnetic choke exists for these sizes too, so ask for `Preheat` explicitly when a template
    // is meant to show one.
    (s) => (s.kind === 'electronic' ? 0 : 1),
  )
}
/** A glow or electronic starter that covers the lamp's wattage. */
/** True when this gear starts without a separate starter can. */
export const selfStarting = (s: Spec) => isBallast(s) && s.start !== 'Preheat'
export function starterFor(watts: number, electronic = false) {
  const covers = (s: Spec) => (s.minW ?? 0) <= watts && (s.watts ?? 0) >= watts
  return pick(
    (s) => isStarter(s) && (s.kind === 'starter') === electronic && covers(s),
    // A plain glow can is what the trade fits; a safety can is what it fits when the lamp is hard
    // to reach. Prefer the plain one, then the narrowest range that still covers the lamp.
    (s) => (s.kind === 'safety' ? 100 : 0) + ((s.watts ?? 0) - watts),
  )
}
export const catalog = Object.values(specs)
for (const s of catalog)
  if (isBallast(s) || s.kind === 'fixture') {
    for (const t of Object.keys(profiles) as Tube[]) for (const ft of [2, 4, 5, 8]) rated(s, t, ft)
  }
export const shortcuts = [
  'line-philips-tl-dsuper80-t8-4-840',
  'twin',
  'gear-philips-bta-t8-4',
  'can-philips-s10',
  'ctrl0',
  'ctrl10',
  'cable',
  'junction',
]
export const detail = (s: Spec) => {
  if (s.kind === 'tube') return `${s.ft} ft  /  ${s.watts} W  /  ${s.tint}`
  if (s.kind === 'fixture') return `${s.ft} ft  /  ${s.lamps} x ${s.tube}`
  if (isBallast(s)) return `${s.lamps} x ${s.watts} W  /  ${s.tube}`
  if (isStarter(s)) return `${s.minW}-${s.watts} W  /  ${s.model}`
  if (isRoute(s)) return `${Math.round(s.width! * 1000)} mm  /  ${s.model}`
  if (s.size) return `${s.size[0]} x ${s.size[1]} m`
  return s.make + '  /  ' + s.model
}
export const title = (s: Spec) => (s.kind === 'tube' ? s.tube + ' Fluorescent Tube' : s.name)
export const uid = () => Math.random().toString(36).slice(2, 11)
/**
 * Worlds saved before the catalogue was rebranded refer to the old generic parts: `T8-4-0-0`,
 * `choke`, `ei`, `st0` and so on. Those parts are gone, and a world that still names them cannot be
 * solved, so the names are translated to the nearest real part on load. The mapping keeps what the
 * part *was* — its size, its colour and its starting method — and picks the same role from the
 * branded catalogue.
 */
const retired: Record<string, (legacy: string) => string | undefined> = {
  tube: (legacy) => {
    // T8-4-0-0: tube, feet, colour index, phosphor index.
    const [tube, ft, tint] = legacy.split('-')
    const index = Number(tint)
    if (!tube || !ft) return
    return tubeFor(tube as Tube, Number(ft), Number.isFinite(index) ? Math.max(0, index - 1) : 0)
  },
  ballast: (legacy) => {
    const table: Record<string, [Tube, number, string]> = {
      choke: ['T8', 4, 'Preheat'],
      copper: ['T8', 4, 'Preheat'],
      iron: ['T12', 4, 'Preheat'],
      compact: ['T8', 2, 'Preheat'],
      rapid: ['T12', 4, 'Rapid'],
      instant: ['T12', 8, 'Instant'],
      hpf: ['T8', 5, 'Preheat'],
      one: ['T12', 5, 'Preheat'],
      two: ['T8', 4, 'Preheat'],
      ei: ['T8', 4, 'Instant'],
      er: ['T8', 4, 'Rapid'],
      ep: ['T5', 4, 'Programmed'],
      eh: ['T8', 2, 'Soft preheat'],
      ed: ['T8', 4, 'Programmed'],
      em: ['T8', 4, 'Instant'],
      ef: ['T5', 5, 'High frequency'],
      es: ['T8', 4, 'Rapid'],
      potted: ['T12', 4, 'Preheat'],
      leadlag: ['T8', 4, 'Preheat'],
      trigger: ['T12', 2, 'Rapid'],
      coldrs: ['T12', 8, 'Rapid'],
      estep: ['T8', 4, 'Programmed'],
      ecomp: ['T5', 4, 'Programmed'],
      ewide: ['T8', 4, 'Instant'],
      eqp: ['T5', 4, 'Programmed'],
      e6: ['T5', 4, 'Instant'],
    }
    const entry = table[legacy]
    if (!entry) return
    const [tube, ft, start] = entry
    return gearFor(tube, ft, start === 'Soft preheat' || start === 'High frequency' ? 'Programmed' : start) ?? gearFor(tube, ft)
  },
  starter: (legacy) => {
    // st0..st6 were the glow/safety/electronic reference cans, st7..st10 the shop's own.
    const table: Record<string, number> = { st0: 65, st1: 22, st2: 125, st3: 65, st4: 125, st5: 58, st6: 125, st7: 65, st8: 80, st9: 80, st10: 125 }
    const watts = table[legacy]
    if (watts === undefined) return
    return starterFor(watts, legacy === 'st5' || legacy === 'st6' || legacy === 'st8' || legacy === 'st9')
  },
}
/**
 * Translate a retired part name to a real one, or return it unchanged if it is still current.
 *
 * Returns `undefined` for a name this build has never heard of. That distinction matters: the
 * previous version ended in `?? 'gear-philips-bta-t8-4'`, so *any* unrecognised string — a typo in
 * a hand-edited save, a SKU from a future build, half a record from an interrupted write — became
 * a magnetic ballast. Loading a save would then quietly fill a room with gear the player never
 * placed, instead of dropping the one part that was actually broken.
 */
export function currentSku(sku: string): string | undefined {
  if (typeof sku !== 'string') return undefined
  if (specs[sku]) return sku
  // The legacy series had recognisable names; only those are worth guessing a replacement for.
  if (/^T(5|8|12)-\d-\d+-\d$/.test(sku)) return retired.tube(sku) ?? 'line-philips-tl-dsuper80-t8-4-840'
  if (/^st\d+$/.test(sku)) return retired.starter(sku) ?? 'can-philips-s10'
  // The old ballast codes are a hand-written table (`choke`, `ei`, `coldrs`, …), so let the table
  // itself decide: a miss is the definitive answer that this name means nothing to this build.
  return retired.ballast(sku)
}
export function part(sku: string, slot = 0): Part {
  const s = specs[sku]
  const e: Part = {
    id: uid(),
    sku,
    p: [0, 0, 0],
    q: [0, 0, 0, 1],
    parts: [],
    age: 0,
    channels: Array(s.channels || 1).fill(1),
    level: 1,
    slot,
  }
  if (s.kind === 'fixture') {
    e.parts = [part('block'), part('reflect'), part('bracket', 0), part('bracket', 1)]
    if (s.cover) e.parts.push(part('cover'))
    /*
     * A compact housing ships with compact holders, not G13 batten sockets.
     *
     * One holder per lamp, because both electrodes of a PLC are in the same base — which is the
     * reason the fitting is small enough to recess in the first place. Fitting the wrong class of
     * holder is then a real error the bench reports, not a silent mismatch.
     */
    if (s.compact) for (let i = 0; i < s.lamps!; i++) e.parts.push(part('fit-bjb-g24d-2', i))
    else for (let i = 0; i < s.lamps! * 2; i++) e.parts.push(part('socket', i))
  }
  return e
}
export const bySlot = (e: Part, key: string, n = 0) =>
  e.parts.find((p) => (p.slot || 0) === n && (p.sku === key || specs[p.sku].kind === key))
export const ballastAt = (e: Part, n: number) =>
  e.parts.find((p) => isBallast(specs[p.sku]) && (p.slot || 0) <= n && (p.slot || 0) + specs[p.sku].lamps! > n)
export const starterAt = (e: Part, n: number) => e.parts.find((p) => isStarter(specs[p.sku]) && p.slot === n)

/**
 * Where a part can go. Only the physically impossible is refused: a tube has to sit in a lamp
 * holder, a starter in its holder. Ratings, tube series, lengths and starter classes are *not*
 * checked here. A part that does not suit the fixture is installed and then fails in the circuit,
 * so mismatches can be tested and stress-tested the way a real bench would.
 */
export function fit(e: Part, s: Spec, prefer?: number): { slot: number; error?: string } {
  const f = specs[e.sku],
    fail = (error: string) => ({ slot: -1, error })
  if (f.kind !== 'fixture' || !isInsert(s)) return fail('Requires a fixture')
  const cap =
    s.style === 'cfl'
      ? f.lamps!
      : s.sku === 'socket'
      ? f.lamps! * 2
      : s.sku === 'bracket'
        ? 2
        : s.kind === 'hardware' && s.sku !== 'base'
          ? 1
          : f.lamps!
  const indices = Array.from({ length: cap }, (_, i) => i)
  if (prefer !== undefined && prefer < cap) indices.unshift(prefer)
  if (s.sku === 'cover' && !f.cover) return fail('Open housing has no cover rail')
  // A multi-lamp ballast only fits where its channels reach; a single-lamp one always fits one.
  if (isBallast(s) && s.lamps! > f.lamps!) return fail(`This ballast drives ${s.lamps} lamps, the fixture holds ${f.lamps}`)
  let message = 'All matching slots are occupied'
  for (const i of indices) {
    if (isBallast(s)) {
      if (i + s.lamps! > f.lamps!) continue
      // A ballast can share a channel with a starter, as an electronic one would, but not with
      // another ballast.
      let ok = true
      for (let k = i; k < i + s.lamps!; k++) if (ballastAt(e, k)) ok = false
      if (ok) return { slot: i }
    } else if (isStarter(s) || s.sku === 'base') {
      // Starters go in the holders that are there. Any class, any rating.
      if (s.sku === 'base' && !bySlot(e, 'base', i)) return { slot: i }
      if (isStarter(s) && !starterAt(e, i)) {
        // Any holder takes any starter. Without a holder it is still installed, and the circuit
        // reports the open contact.
        return { slot: i }
      }
    } else if (s.kind === 'tube') {
      /*
       * A compact lamp needs a compact holder, and a linear lamp needs two linear holders.
       *
       * These are different fittings, not different sizes: a G24d socket takes the lamp straight in
       * and holds it by its two pins, while a G13 batten socket grips the glass at each end of a
       * four-foot tube. A PLC cannot be fitted to a batten and a TL-D cannot be fitted to a
       * downlight — so the simulation says so rather than quietly accepting it.
       */
      if (s.compact) {
        /*
         * The holder is a *hardware* part whose style is `cfl`, so it cannot be found by kind. Ask
         * for the style explicitly rather than relying on `bySlot`, which matches on kind.
         */
        const holder = e.parts.find(
          (p) => (p.slot || 0) === i && specs[p.sku].kind === 'hardware' && specs[p.sku].style === 'cfl',
        )
        if (!holder) {
          message = 'Needs a compact lamp holder'
          continue
        }
        if (!bySlot(e, 'tube', i)) return { slot: i }
        continue
      }
      if (!bySlot(e, 'socket', 2 * i) || !bySlot(e, 'socket', 2 * i + 1)) {
        message = 'Missing lamp holder'
        continue
      }
      if (!bySlot(e, 'tube', i)) return { slot: i }
    } else if (!bySlot(e, s.sku, i)) return { slot: i }
  }
  return fail(message)
}
export function insert(e: Part, p: Part, slot: number) {
  p.slot = slot
  e.parts.push(p)
  const s = specs[p.sku]
  // Preheat trays include replaceable, empty sockets, never an installed starter.
  if (usesStarter(s))
    for (let i = slot; i < slot + s.lamps!; i++) if (!bySlot(e, 'base', i)) e.parts.push(part('base', i))
}

/**
 * What happens when a part is installed in a fixture, whatever its ratings say. Nothing is refused:
 * a mismatched tube, a starter of the wrong voltage class or a choke built for another lamp all go
 * in, and the circuit model reports what that does. This is the stress-test path.
 */
export type Install = 'good' | 'weak' | 'overdrive' | 'flash' | 'cold' | 'underheat'
export interface Verdict {
  fit: Install
  /** Multiplier applied to the arc the gear can sustain. */
  drive: number
  /** How hard the electrodes are being worked, 0 for gentle, 1 for melting. */
  heat: number
  /** Will the arc start at all on a cold night? */
  strike: boolean
  /** Plain-language diagnosis for the panel. */
  why: string
}
export function judge(fixture: Spec, gear: Spec | undefined, tube: Spec | undefined, starter: Spec | undefined): Verdict {
  const need = tube?.current ?? arcCurrent(fixture)
  const supply = gear ? ballastCurrent(gear, tube) : need
  // A correctly matched pair is rated at exactly 100%, not 100.2% from repeated arithmetic: if
  // the gear was built for this lamp size, it drives it at its rating by definition.
  const matched = !!gear && !!tube && !!gear.builtFor && tube.tube === gear.builtFor.tube && tube.ft === gear.builtFor.ft
  const ratio = matched ? 1 : supply / need
  const preheat = gear ? usesStarter(gear) : false
  const starterW = starter?.watts ?? fixture.watts ?? 36
  const starterMin = starter?.minW ?? 0
  const tubeW = tube?.watts ?? fixture.watts ?? 36
  const electrode = preheat ? Math.min(1, Math.max(0, ratio)) : 0.9
  // A lamp of the wrong type or length still lights, just badly: it is not a supply mismatch, so
  // it must not be driven down twice. Its own penalty lives in LampSim as uneven output.
  const shape = tube && ((fixture.tube && tube.tube !== fixture.tube) || (fixture.ft && tube.ft !== fixture.ft))
  let fit: Install = 'good',
    why = 'Within ratings'
  if (!shape) {
    if (ratio < 0.72) {
      fit = 'weak'
      why = `Choke pushes ${(supply * 1000).toFixed(0)} mA, tube needs ${(need * 1000).toFixed(0)} mA`
    } else if (ratio > 1.35) {
      fit = 'overdrive'
      why = `Tube is being driven at ${Math.round(ratio * 100)}% of its rating`
    }
  }
  // A starter only exists to interrupt a magnetic choke. On electronic gear it is dead hardware:
  // the lamp runs fine, but the player should know the part does nothing.
  if (!preheat && starter) {
    if (fit === 'good') fit = 'underheat'
    why = 'Starter has no circuit to interrupt on this gear'
  }
  if (preheat && starter && (starterW < tubeW * 0.95 || starterMin > tubeW * 1.25)) {
    // A starter's bimetal is sized by the lamp current it must heat: a can rated below the lamp
    // sits there glowing and never closes the contacts, and one rated far above it closes at once
    // and re-strikes before the cathodes are warm.
    fit = 'cold'
    why = `Starter is rated ${starter.minW}-${starter.watts} W, this tube is ${tubeW} W`
  }
  // The wrong tube outranks everything: it is the thing the player can see is wrong.
  if (shape) {
    fit = fit === 'cold' ? 'cold' : 'underheat'
    why = tube!.tube !== fixture.tube ? `${tube!.tube} tube in a ${fixture.tube} fitting` : `${tube!.ft} ft tube in a ${fixture.ft} ft channel`
  }
  const heat = Math.min(1, Math.max(0, (ratio - 0.9) * 1.6)) * electrode
  // The arc's own limits are narrower than the supply's: a starved lamp dims but keeps burning,
  // and an overdriven one is clipped by what the electrodes can carry.
  return { fit, drive: Math.min(1.35, Math.max(0.12, ratio)), heat, strike: fit !== 'cold' && (!preheat || !!starter), why }
}
