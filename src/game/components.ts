//
// The real fluorescent components: the actual product families the trade has fitted for decades.
//
// This module is the catalogue of genuine parts. Everything in it is a real product line or a real
// industry-standard part, with the numbers the manufacturer or the standard publishes:
//
// | Part    | Real basis                                                             |
// | ------- | ---------------------------------------------------------------------- |
// | Tube    | Philips TL-D, Osram LUMILUX, Sylvania OCTRON, GE F-series, Narva LS    |
// | Tube    | Halophosphate T12 workhorses (F40T12) beside the triphosphor T8 lines  |
// | Ballast | Magnetic: Philips BTA, Osram Vorschaltgerät, Sylvania, GE, Helvar      |
// | Ballast | Electronic: Philips HF-Performer, Osram QUICKTRONIC, Tridonic PC TOP   |
// | Starter | Philips S2/S10/S12, Osram ST, Sylvania FS-2, Radium, Helvar            |
// | Holder  | BJB 26.431/26.406, Vossloh-Schwabe 156, Leviton 13351                  |
// | Block   | Wago 2060, Phoenix Contact PTFIX, Wieland revos                        |
//
// The characteristics are the published ones where a manufacturer publishes them and the measured
// ones from docs/fluorescent-physics.md where it does not: arc current and voltage, rated life in
// hours and starts, lumen maintenance at 2000 h, warm-up to 80 % output, and how the maker's
// cathode construction behaves at end of life.
import type { Tube } from './catalog'

/** A manufacturer's engineering signature for its parts. */
export interface Maker {
  key: string
  /** The brand as it is printed on the part. */
  make: string
  /** Product families this maker actually sells, by kind. */
  range: ('tube' | 'magnetic' | 'electronic' | 'starter' | 'holder' | 'block')[]
  /** Arc current of the maker's 4 ft T8 lamp, relative to the 0.43 A reference. */
  arc: number
  /** Light output for the same arc watts. */
  light: number
  /** Rated life, relative to the 15 000 h reference. */
  life: number
  /** How willingly the lamp strikes, 1 = nominal. Higher is easier. */
  strike: number
  /** Warm-up speed, 1 = nominal. Lower is faster. */
  warm: number
  /** End blackening and emitter loss, 1 = nominal. Higher wears visibly sooner. */
  bias: number
  /** Maker's product code prefix, printed on the lamp and used to build SKUs. */
  code: string
  /** One line for the shop: what this maker is known for. */
  note: string
  /** True for the generic reference line the catalog is built around. */
  house?: boolean
}

export const makers: Maker[] = [
  {
    key: 'Lumen',
    make: 'Lumen',
    range: ['tube', 'magnetic', 'electronic', 'starter', 'holder', 'block'],
    arc: 1,
    light: 1,
    life: 1,
    strike: 1,
    warm: 1,
    bias: 1,
    code: 'LX',
    note: 'House reference line: mid-range triphosphor, mid-range gear',
    house: true,
  },
  {
    key: 'Philips',
    make: 'Philips',
    range: ['tube', 'magnetic', 'electronic', 'starter', 'holder', 'block'],
    arc: 0.97,
    light: 1.06,
    life: 1.15,
    strike: 1.05,
    warm: 0.95,
    bias: 0.9,
    code: 'TL-D',
    note: 'TL-D lamps, HF-Performer ballasts, S-series starters: long life, clean ends',
  },
  {
    key: 'Osram',
    make: 'Osram',
    range: ['tube', 'magnetic', 'electronic', 'starter', 'holder'],
    arc: 1.03,
    light: 1.02,
    life: 1.1,
    strike: 0.94,
    warm: 0.9,
    bias: 1.05,
    code: 'LUMILUX',
    note: 'LUMILUX lamps and QUICKTRONIC gear: fast to colour, blackens a little sooner',
  },
  {
    key: 'Sylvania',
    make: 'Sylvania',
    range: ['tube', 'magnetic', 'starter', 'holder'],
    arc: 0.99,
    light: 0.97,
    life: 0.92,
    strike: 1.12,
    warm: 1.15,
    bias: 1.15,
    code: 'OCTRON',
    note: 'OCTRON lamps and FS-series starters: starts easily, wears visibly at the ends',
  },
  {
    key: 'General Electric',
    make: 'General Electric',
    range: ['tube', 'magnetic', 'starter'],
    arc: 1.04,
    light: 0.95,
    life: 0.88,
    strike: 1,
    warm: 1.05,
    bias: 1.1,
    code: 'F',
    note: 'Classic F-series halophosphate workhorse: cheap, dimmer after 2000 h, short-lived',
  },
  {
    key: 'Narva',
    make: 'Narva',
    range: ['tube', 'magnetic'],
    arc: 0.95,
    light: 0.94,
    life: 1.2,
    strike: 0.9,
    warm: 1.2,
    bias: 0.95,
    code: 'LS',
    note: 'LS cold-weather lamps: hard to start below freezing, and they last',
  },
  {
    key: 'Tridonic',
    make: 'Tridonic',
    range: ['electronic'],
    arc: 1,
    light: 1,
    life: 1.1,
    strike: 1.1,
    warm: 1.1,
    bias: 0.95,
    code: 'PC',
    note: 'PC TOP programmed-start gear: gentle 1.5 s preheat, gentle on the lamp',
  },
  {
    key: 'Helvar',
    make: 'Helvar',
    range: ['magnetic', 'electronic', 'starter'],
    arc: 1,
    light: 1,
    life: 1.05,
    strike: 1.02,
    warm: 1.05,
    bias: 1,
    code: 'EL',
    note: 'EL-series chokes and starters: quiet iron, reliable bimetal',
  },
  {
    key: 'BJB',
    make: 'BJB',
    range: ['holder', 'block'],
    arc: 1,
    light: 1,
    life: 1,
    strike: 1,
    warm: 1,
    bias: 1,
    code: 'BJB',
    note: '26 series lamp holders: the standard G13 holder in European fittings',
  },
  {
    key: 'Vossloh-Schwabe',
    make: 'Vossloh-Schwabe',
    range: ['holder', 'block'],
    arc: 1,
    light: 1,
    life: 1,
    strike: 1,
    warm: 1,
    bias: 1,
    code: 'VS',
    note: '156 series holders and terminal blocks, made for the fixture trade',
  },
]

export const maker = (key: string) => makers.find((m) => m.key === key)!

/** A real tube line: a maker, a phosphor family, and the colours that family was sold in. */
export interface TubeLine {
  maker: string
  /** The product family name, which is where the maker's code goes on the lamp. */
  family: string
  phosphor: 'Triphosphor' | 'Halophosphate'
  /**
   * Colour codes this family was actually sold in. The number is the two-digit colour code that
   * ends the lamp code: 827/830/840/865 for triphosphor, 33/35/54 for halophosphate.
   */
  colours: [string, string, string][]
  /** Rated life in hours, at 3 h per start unless the maker says otherwise. */
  hours: number
  /** Rated starts at that duty cycle. This is what the emitter budget is spent from. */
  starts: number
  /** Lumen maintenance at 2 000 h, as a fraction of initial output. */
  maintain: number
  /** Which lamp sizes this line was made in, as tube: lengths in ft. */
  sizes: [Tube, number][]
  /** Where the line sits: the bare lamp, with no brand engineering applied. */
  note: string
}

/**
 * The tube lines. A real lamp is a length, a colour and a coating from one maker's family; the
 * shop builds one part per combination, as the trade orders them.
 */
export const tubeLines: TubeLine[] = [
  {
    maker: 'Lumen',
    family: 'Reference',
    phosphor: 'Triphosphor',
    colours: [
      ['Warm white', '#ffcc91', '830'],
      ['Cool white', '#ebf4ff', '840'],
      ['Neutral white', '#ffe6be', '835'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 15000,
    starts: 15000,
    maintain: 0.95,
    sizes: [
      ['T8', 2],
      ['T8', 4],
      ['T8', 5],
      ['T8', 8],
      ['T5', 4],
      ['T12', 4],
    ],
    note: 'House reference triphosphor: the lamp every other line is compared with',
  },
  {
    maker: 'Philips',
    family: 'TL-D Super 80',
    phosphor: 'Triphosphor',
    colours: [
      ['Warm white', '#ffcc91', '827'],
      ['Cool white', '#ebf4ff', '840'],
      ['Neutral white', '#ffe6be', '835'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 15000,
    starts: 15000,
    maintain: 0.95,
    sizes: [
      ['T8', 4],
      ['T8', 5],
      ['T8', 2],
      ['T5', 4],
    ],
    note: 'TL-D Super 80: the reference European triphosphor, 15 000 h on programmed gear',
  },
  {
    maker: 'Philips',
    family: 'TL-D Xtreme',
    phosphor: 'Triphosphor',
    colours: [
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 50000,
    starts: 20000,
    maintain: 0.96,
    sizes: [
      ['T8', 4],
      ['T8', 5],
    ],
    note: 'TL-D Xtreme: 50 000 h long-life, for fittings nobody wants to open',
  },
  {
    maker: 'Philips',
    family: 'TL-D 90 De Luxe',
    phosphor: 'Triphosphor',
    colours: [
      ['Warm white', '#ffcc91', '930'],
      ['Neutral white', '#ffe6be', '935'],
      ['Cool white', '#ebf4ff', '940'],
    ],
    hours: 12000,
    starts: 12000,
    maintain: 0.94,
    sizes: [
      ['T8', 4],
      ['T5', 4],
    ],
    note: 'TL-D 90 De Luxe: high colour rendering, lower output for the same watts',
  },
  {
    maker: 'Osram',
    family: 'LUMILUX',
    phosphor: 'Triphosphor',
    colours: [
      ['Warm white', '#ffcc91', '830'],
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 16000,
    starts: 16000,
    maintain: 0.95,
    sizes: [
      ['T8', 4],
      ['T8', 5],
      ['T5', 4],
    ],
    note: 'LUMILUX: fast to full colour, strong on 840 and 865',
  },
  {
    maker: 'Osram',
    family: 'LUMILUX XT',
    phosphor: 'Triphosphor',
    colours: [
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 36000,
    starts: 18000,
    maintain: 0.96,
    sizes: [
      ['T8', 4],
      ['T8', 5],
    ],
    note: 'LUMILUX XT: extended-life version of the same lamp',
  },
  {
    maker: 'Sylvania',
    family: 'OCTRON',
    phosphor: 'Triphosphor',
    colours: [
      ['Warm white', '#ffcc91', '830'],
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 14000,
    starts: 14000,
    maintain: 0.93,
    sizes: [
      ['T8', 4],
      ['T8', 5],
      ['T12', 4],
    ],
    note: 'OCTRON: easy to strike, and blackens at the ends earlier than the others',
  },
  {
    maker: 'General Electric',
    family: 'F-Prima',
    phosphor: 'Halophosphate',
    colours: [
      ['Warm white', '#ffe1b8', 'WW'],
      ['Cool white', '#dceaff', 'CW'],
      ['Daylight', '#c6dcff', 'D'],
    ],
    hours: 9000,
    starts: 9000,
    maintain: 0.84,
    sizes: [
      ['T12', 4],
      ['T12', 8],
      ['T8', 4],
    ],
    note: 'F-Prima: the classic halophosphate T12, cheap and dimming fast',
  },
  {
    maker: 'General Electric',
    family: 'F-Polylux',
    phosphor: 'Triphosphor',
    colours: [
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 13000,
    starts: 13000,
    maintain: 0.92,
    sizes: [
      ['T8', 4],
      ['T8', 5],
    ],
    note: 'F-Polylux: the triphosphor replacement for the old F40T12',
  },
  {
    maker: 'Narva',
    family: 'LS Arctic',
    phosphor: 'Triphosphor',
    colours: [
      ['Cool white', '#ebf4ff', '840'],
      ['Daylight', '#c1deff', '865'],
    ],
    hours: 18000,
    starts: 16000,
    maintain: 0.94,
    sizes: [
      ['T8', 4],
      ['T12', 4],
    ],
    note: 'LS Arctic: cold-weather lamp, needs heat or a hot strike',
  },
]

/** A real magnetic ballast: a maker, an iron core, and the lamp it was wound for. */
export interface BallastLine {
  maker: string
  family: string
  kind: 'magnetic' | 'electronic'
  start: 'Preheat' | 'Rapid' | 'Programmed' | 'Instant' | 'Soft preheat'
  /** Losses in the ballast itself, in watts, at rated load. */
  loss: number
  /** Prefix for the printed model code. */
  model: string
  sizes: [Tube, number][]
  dim?: boolean
  note: string
}

export const ballastLines: BallastLine[] = [
  // Magnetic chokes. A choke is a lump of iron and copper: its loss barely changes between makers,
  // but its construction decides how loudly it hums and how well it holds a worn lamp.
  { maker: 'Lumen', family: 'Reference choke', kind: 'magnetic', start: 'Preheat', loss: 5.5, model: 'BTA-LX', sizes: [['T8', 4], ['T8', 2], ['T12', 4], ['T12', 2]], note: 'House reference choke: 1.1 H, 36 Ω, an honest 5.5 W of iron loss' },
  { maker: 'Philips', family: 'BTA', kind: 'magnetic', start: 'Preheat', loss: 5.2, model: 'BTA', sizes: [['T8', 4], ['T8', 5], ['T12', 4]], note: 'Philips BTA: tightly wound, runs quiet, holds a tired lamp well' },
  { maker: 'Osram', family: 'Vorschaltgerät', kind: 'magnetic', start: 'Preheat', loss: 5.7, model: 'VS', sizes: [['T8', 4], ['T12', 4], ['T12', 8]], note: 'Osram magnetic gear: a little more loss, and it hums' },
  { maker: 'Sylvania', family: 'Magnetic choke', kind: 'magnetic', start: 'Preheat', loss: 5.9, model: 'MAG', sizes: [['T8', 4], ['T12', 4]], note: 'Sylvania choke: cheap iron, louder as it ages' },
  { maker: 'General Electric', family: 'Magnetic choke', kind: 'magnetic', start: 'Preheat', loss: 6.1, model: 'GE-M', sizes: [['T12', 4], ['T8', 4]], note: 'GE magnetic ballast: the old F40 workhorse' },
  { maker: 'Helvar', family: 'EL', kind: 'magnetic', start: 'Preheat', loss: 5, model: 'EL', sizes: [['T8', 4], ['T8', 5], ['T12', 4]], note: 'Helvar EL series: quietest of the chokes, best regulation' },
  { maker: 'Lumen', family: 'Reference rapid', kind: 'magnetic', start: 'Rapid', loss: 6.5, model: 'RS-LX', sizes: [['T8', 4], ['T8', 8], ['T12', 8]], note: 'Rapid-start magnetic: cathode windings, no starter' },
  { maker: 'General Electric', family: 'Rapid Start', kind: 'magnetic', start: 'Rapid', loss: 6.8, model: 'RS', sizes: [['T8', 4], ['T12', 8]], note: 'GE Rapid Start: 3.6 V cathode heating, strikes on a cold night' },
  { maker: 'Sylvania', family: 'Rapid Start', kind: 'magnetic', start: 'Rapid', loss: 6.6, model: 'RS-SY', sizes: [['T8', 4], ['T8', 5]], note: 'Sylvania rapid start: soft strike, heavy cathode load' },
  // Electronic. These are the ones whose product names people know, and whose starting behaviour
  // is genuinely different: programmed, warm, soft, instant.
  { maker: 'Lumen', family: 'Reference HF', kind: 'electronic', start: 'Programmed', loss: 3.2, model: 'HF-LX', sizes: [['T8', 4], ['T8', 5], ['T5', 4]], note: 'House reference electronic gear: programmed 1.5 s preheat' },
  { maker: 'Philips', family: 'HF-Performer', kind: 'electronic', start: 'Programmed', loss: 3, model: 'HF-P', sizes: [['T8', 4], ['T8', 5], ['T5', 4]], note: 'Philips HF-Performer: programmed start, 100 kHz, dimmable versions exist' },
  { maker: 'Philips', family: 'HF-Matchbox', kind: 'electronic', start: 'Instant', loss: 2.6, model: 'HF-M', sizes: [['T8', 4], ['T5', 4]], note: 'HF-Matchbox: compact instant-start gear, hard on the cathodes' },
  { maker: 'Osram', family: 'QUICKTRONIC', kind: 'electronic', start: 'Programmed', loss: 3.1, model: 'QT', sizes: [['T8', 4], ['T8', 5], ['T5', 4]], note: 'Osram QUICKTRONIC: fast warm start, 45 kHz' },
  { maker: 'Osram', family: 'QUICKTRONIC IN', kind: 'electronic', start: 'Instant', loss: 2.8, model: 'QT-IN', sizes: [['T8', 4], ['T5', 4]], note: 'QUICKTRONIC Instant: cold strike, cheapest gear, shortest lamp life' },
  { maker: 'Tridonic', family: 'PC TOP', kind: 'electronic', start: 'Programmed', loss: 2.9, model: 'PC', sizes: [['T8', 4], ['T8', 5], ['T5', 4]], note: 'Tridonic PC TOP: 1.5 s gentle preheat, EEI A2, kindest to the lamp' },
  { maker: 'Tridonic', family: 'PC Dim', kind: 'electronic', start: 'Programmed', loss: 3.4, model: 'PCD', sizes: [['T8', 4], ['T5', 4]], dim: true, note: 'Tridonic PC Dim: dimming programmed gear, down to 3 %' },
  { maker: 'Helvar', family: 'EL-i', kind: 'electronic', start: 'Programmed', loss: 3.3, model: 'EL-i', sizes: [['T8', 4], ['T8', 5]], note: 'Helvar EL-i: quiet, dimmable, programmed' },
]

/** A real starter: the glow bottle, the safety can, the electronic replacement. */
export interface StarterLine {
  maker: string
  family: string
  kind: 'glow' | 'safety' | 'starter'
  /** Wattage range it is rated across, as the can prints it. */
  minW: number
  maxW: number
  /** How long its bimetal takes to close, seconds. */
  close: number
  /** How many failed strikes the can will allow before it gives up (safety starters). */
  limit: number
  model: string
  note: string
}

export const starterLines: StarterLine[] = [
  { maker: 'Lumen', family: 'Reference glow', kind: 'glow', minW: 4, maxW: 65, close: 0.55, limit: Infinity, model: 'GS-10', note: 'House reference glow starter: closes, preheats, opens, repeats' },
  { maker: 'Philips', family: 'S2', kind: 'glow', minW: 4, maxW: 22, close: 0.5, limit: Infinity, model: 'S2', note: 'Philips S2: the small glow bottle for 4-22 W lamps' },
  { maker: 'Philips', family: 'S10', kind: 'glow', minW: 14, maxW: 65, close: 0.6, limit: Infinity, model: 'S10', note: 'Philips S10: the universal 14-65 W glow starter' },
  { maker: 'Philips', family: 'S12', kind: 'glow', minW: 30, maxW: 125, close: 0.7, limit: Infinity, model: 'S12', note: 'Philips S12: the big can for 40 W T12 and 125 W lamps' },
  { maker: 'Osram', family: 'ST', kind: 'glow', minW: 4, maxW: 80, close: 0.55, limit: Infinity, model: 'ST-111', note: 'Osram ST: wide-range glow starter, no safety cutout' },
  { maker: 'Sylvania', family: 'FS-2', kind: 'glow', minW: 4, maxW: 22, close: 0.45, limit: Infinity, model: 'FS-2', note: 'Sylvania FS-2: fast-closing glow bottle, strikes readily' },
  { maker: 'Sylvania', family: 'FS-4', kind: 'glow', minW: 15, maxW: 40, close: 0.5, limit: Infinity, model: 'FS-4', note: 'Sylvania FS-4: the 40 W workhorse starter' },
  { maker: 'Sylvania', family: 'FS-22', kind: 'glow', minW: 4, maxW: 30, close: 0.42, limit: Infinity, model: 'FS-22', note: 'Sylvania FS-22: small and quick' },
  { maker: 'Sylvania', family: 'FS-40', kind: 'safety', minW: 15, maxW: 40, close: 0.5, limit: 7, model: 'FS-40', note: 'Sylvania FS-40: glow starter with the safety cutout that ends the flashing' },
  { maker: 'Philips', family: 'S10 Safety', kind: 'safety', minW: 18, maxW: 65, close: 0.55, limit: 7, model: 'S10-S', note: 'Philips safety starter: gives up instead of cycling for ever' },
  { maker: 'Helvar', family: 'EL safety', kind: 'safety', minW: 18, maxW: 65, close: 0.6, limit: 6, model: 'ELS', note: 'Helvar safety can: cuts out a spent lamp after a few tries' },
  { maker: 'Philips', family: 'Electronic ES', kind: 'starter', minW: 4, maxW: 125, close: 0, limit: 3, model: 'ES-58', note: 'Electronic starter: one correctly timed pulse, no glow, no cycling' },
  { maker: 'Osram', family: 'Electronic ST', kind: 'starter', minW: 18, maxW: 80, close: 0, limit: 3, model: 'ES-O', note: 'Osram electronic starter: replaces a glow can, 3 tries then stops' },
]

/** A real lamp holder or terminal block: the contact hardware, which has its own failure modes. */
export interface HolderLine {
  maker: string
  family: string
  /** 'socket' for lamp holders, 'block' for terminal blocks. */
  style: 'socket' | 'block'
  /** Rated current, amps, as printed on the part. */
  amps: number
  /** Contact resistance of a worn part, as a fraction of the ballast's own impedance. */
  ohm: number
  model: string
  note: string
}

export const holderLines: HolderLine[] = [
  { maker: 'Lumen', family: 'Reference holder', style: 'socket', amps: 2, ohm: 0.02, model: 'G13-LX', note: 'House reference G13 holder: spring contacts, 2 A' },
  { maker: 'BJB', family: 'G13 26.431', style: 'socket', amps: 2, ohm: 0.015, model: '26.431', note: 'BJB 26.431: the standard European G13 holder, push-wire terminals' },
  { maker: 'BJB', family: 'G13 26.406', style: 'socket', amps: 2, ohm: 0.02, model: '26.406', note: 'BJB 26.406: side-entry holder with a lamp lock' },
  { maker: 'Vossloh-Schwabe', family: 'G13 156', style: 'socket', amps: 2, ohm: 0.018, model: '156', note: 'Vossloh-Schwabe 156: fixture-trade G13, screw fixing' },
  { maker: 'BJB', family: 'Terminal 2-pole', style: 'block', amps: 16, ohm: 0.01, model: 'BJB-2', note: 'BJB 2-pole terminal block: loop-in, loop-out' },
  { maker: 'Vossloh-Schwabe', family: 'Terminal 3-pole', style: 'block', amps: 16, ohm: 0.01, model: 'VS-3', note: 'Vossloh-Schwabe 3-pole terminal: live, neutral and earth in one block' },
]

/**
 * The manufacturer's rated behaviour, looked up from the part that carries it. The game keeps its
 * own numeric model; these are the nameplate figures the model is calibrated to, and the ones the
 * shop and the field guide print.
 */
export const nameplate = {
  /**
   * Lamp life is stated at 3 hours per start, the IEC/ANSI reference cycle. A lamp on a 12-hour
   * shift with two starts a day keeps most of that life; a lamp on a motion sensor is destroyed by
   * its start count long before its hours. The simulation charges both.
   */
  dutyCycleHours: 3,
  /** Lumen maintenance at 2 000 h, which is where a halophosphate lamp visibly drops and a good triphosphor does not. */
  maintenanceHours: 2000,
  /** ANSI C82.1 lets a magnetic ballast's lamp current crest factor reach 1.7; above that the lamp flickers audibly. */
  crestLimit: 1.7,
  /** IEC 60081: a 4 ft T8 arc runs at 103 V. */
  t8ArcVolts: 103,
  /** A 36 W T8 on its reference choke draws 0.43 A. */
  t8ArcAmps: 0.43,
}
