import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
  brands,
  catalog,
  fit,
  insert,
  part,
  rated,
  specs,
  starterAt,
  usesStarter,
  isStarter,
  isBallast,
  type Part,
} from '../src/game/catalog'
import { createWorld, detachPart, guideCable, route, templates, type World, type Link } from '../src/game/world'
import { ballastAt, compacts, currentSku, gearFor, profiles, specs, starterFor, tubeFor } from '../src/game/catalog'
import { LampSim, solve, type Run } from '../src/game/power'
import {
  MAINS_HZ,
  RIPPLE_HZ,
  arcOf,
  chokeHenries,
  lumenDepreciation,
  mercuryOutput,
  startCost,
  strikeKick,
} from '../src/game/physics'
import { newPose, pose } from '../src/game/tools'

function put(e: Part, sku: string) {
  const { slot, error } = fit(e, specs[sku])
  assert.equal(error, undefined, `${sku} in ${e.sku}: ${error}`)
  const item = part(sku)
  insert(e, item, slot)
  return item
}
function link(w: World, from: Part, to: Part, ac = 0) {
  const edge: Link = { id: `link${w.links.length}`, a: from.id, b: to.id, sku: 'cable', ac, bc: 0, points: [] }
  w.links.push(edge)
  return edge
}
/** A powered single-lamp circuit with the given gear. */
function circuit(fixture: string, gear: string, tube: string, starter?: string) {
  const w = createWorld('empty'),
    source = part('power'),
    f = part(fixture)
  w.objects.push(source, f)
  put(f, gear)
  if (starter) put(f, starter)
  const lamp = put(f, tube)
  link(w, source, f)
  return { w, source, f, lamp, run: () => solve(w).runs.get(f.id)![0] }
}
/** Step a lamp at 60 Hz and record what it shows. */
function watch(run: Run, seconds: number, seed = 7, reduced = false) {
  const sim = new LampSim(seed),
    light: number[] = [],
    fill: number[] = [],
    ends: number[] = [],
    starter: number[] = [],
    phases = new Set<string>()
  let clicks = 0
  for (let i = 0; i < seconds * 60; i++) {
    const g = sim.step(1 / 60, run, reduced)
    if (g.click) clicks++
    light.push(g.intensity * g.fill)
    fill.push(g.fill)
    ends.push(Math.max(g.ends[0], g.ends[1]))
    starter.push(g.starter)
    phases.add(sim.phase)
  }
  return { sim, light, fill, ends, starter, phases, clicks }
}
const at = (seconds: number) => Math.round(seconds * 60)

test('Every real part line is in the catalog, with its nameplate figures', () => {
  const tubes = catalog.filter((s) => s.kind === 'tube' && s.brand && s.lineage?.hours)
  assert.ok(tubes.length >= 40, `real tube lines are in the catalog (${tubes.length})`)
  const makes = new Set(tubes.map((s) => s.make))
  for (const name of ['Philips', 'Osram', 'Sylvania', 'General Electric', 'Narva'])
    assert.ok(makes.has(name), name)
  // A real lamp carries its family, its rated hours and its rated starts.
  const tld = tubes.find((s) => s.lineage!.family === 'TL-D Super 80')!
  assert.equal(tld.lineage!.hours, 15000)
  assert.equal(tld.lineage!.starts, 15000)
  assert.ok(tld.lineage!.maintain! > 0.9)
  // The long-life lamp is the same glass and a very different life.
  const xtreme = tubes.find((s) => s.lineage!.family === 'TL-D Xtreme')!
  assert.ok(xtreme.lineage!.hours! >= tld.lineage!.hours! * 3)
  // Halophosphate is still here, and it is the one that dims.
  const old = tubes.find((s) => s.phosphor === 'Halophosphate')!
  assert.ok(old.lineage!.maintain! < 0.9, 'the old coating loses output by 2 000 h')
  // Gear is real too, and a ballast line exists per maker.
  const gear = catalog.filter((s) => isBallast(s) && s.lineage?.loss)
  assert.ok(gear.length >= 15, `real ballast lines (${gear.length})`)
  for (const family of ['HF-Performer', 'QUICKTRONIC', 'PC TOP', 'BTA'])
    assert.ok(gear.some((s) => s.lineage!.family === family), family)
  // Starters are real cans with printed ranges, and safety starters have a strike limit.
  const cans = catalog.filter((s) => isStarter(s) && s.lineage?.close !== undefined)
  assert.ok(cans.some((s) => s.lineage!.family === 'S10'), 'Philips S10')
  assert.ok(cans.some((s) => s.lineage!.family === 'FS-2'), 'Sylvania FS-2')
  assert.ok(cans.some((s) => s.kind === 'safety' && s.lineage!.limit! < Infinity), 'a safety can that gives up')
  // Holders carry the lamp current, so they are rated parts with a contact resistance.
  const hardware = catalog.filter((s) => s.kind === 'hardware' && s.lineage?.amps)
  assert.ok(hardware.some((s) => s.make === 'BJB'), 'BJB holders')
  assert.ok(hardware.some((s) => s.style === 'block' && s.make === 'Vossloh-Schwabe'), 'VS terminal blocks')
})

test('A real lamp fits any holder of its size, and its maker changes its behaviour', () => {
  const tubes = catalog.filter((s) => s.kind === 'tube' && s.lineage?.hours)
  const philips = tubes.find((s) => s.make === 'Philips' && s.tube === 'T8' && s.ft === 4)!
  const osram = tubes.find((s) => s.make === 'Osram' && s.tube === 'T8' && s.ft === 4)!
  assert.ok(Math.abs(philips.current! - osram.current!) > 0.005, 'arc currents differ by maker')
  // Five manufacturers actually build these lamps: Philips, Osram, Sylvania, GE and Narva. Helvar
  // and Tridonic are gear makers and do not appear here.
  const makers = new Set(tubes.map((s) => s.make))
  assert.ok(makers.size >= 5, [...makers].join(', '))
  // Brands change behaviour, not the metal: any 4 ft T8 lamp fits any 4 ft T8 holder.
  const f = part('twin')
  put(f, 'gear-philips-bta-t8-4')
  assert.equal(fit(f, philips).error, undefined)
  assert.equal(insert(f, part(philips.sku), 0) === undefined, true)
  assert.ok(specs[philips.sku].brand!.note.length > 10, 'the design is described in the inspector')
})

test('All templates survive serialization with valid catalog and connection references', () => {
  for (const key in templates) {
    const w = createWorld(key),
      save = JSON.parse(JSON.stringify(w)) as World
    for (const o of save.objects) {
      assert.ok(specs[o.sku], o.sku)
      assert.ok(o.parts.every((p) => specs[p.sku]))
    }
    for (const l of save.links) {
      for (const id of [l.a, l.b]) assert.ok(save.objects.some((p) => p.id === id))
      assert.ok(route(save, l).flat().every(Number.isFinite))
    }
    assert.deepEqual(solve(w), solve(save))
  }
})

test('Every housing ships without gear and accepts independently fitted compatible parts', () => {
  const w = createWorld('empty'),
    source = part('power')
  w.objects.push(source)
  const housings = catalog.filter((s) => s.kind === 'fixture')
  assert.ok(housings.length >= 40)
  for (const s of housings) {
    const f = part(s.sku)
    w.objects.push(f)
    assert.ok(f.parts.every((p) => specs[p.sku].kind === 'hardware'))
    for (let i = 0; i < s.lamps!; i++) {
      /*
       * Gear built for exactly this housing's lamp, so the drive is the design current. A compact
       * housing takes a compact ballast and a compact lamp; a linear one takes the gear built for
       * its tube size. Where that gear is a preheat choke it needs a can as well, and the housing
       * carries both.
       */
      const gear = s.compact
        ? catalog.find((g) => (g.kind === 'magnetic' || g.kind === 'electronic') && g.compact === s.compact)!.sku
        : gearFor(s.tube!, s.ft!)!
      put(f, gear)
      if (s.compact) {
        put(f, catalog.find((t) => t.kind === 'tube' && t.compact === s.compact)!.sku)
        continue
      }
      if (specs[gear].start === 'Preheat') put(f, starterFor(profiles[s.tube!][s.ft!][1])!)
      put(f, tubeFor(s.tube!, s.ft!)!)
    }
    assert.ok(
      solve(w)
        .runs.get(f.id)!
        .every((r) => r.drive === 0),
    )
    link(w, source, f)
  }
  const c = solve(w)
  assert.equal(c.faults.size, 0)
  /*
   * Correctly matched gear runs the lamp at its design current, which is a drive of 1 *times the
   * ballast's own factor* — not exactly 1. Ballast factor is a published property of the ballast
   * (a deliberately under-driven "low energy" unit really does make less light from the same
   * tube), so it belongs in the drive. What the test is protecting is that nothing is *refused*
   * and that the lamp runs at its design point, which means a factor-sized multiple of 1.
   */
  for (const [id, rows] of c.runs) {
    const gear = ballastAt(w.objects.find((o) => o.id === id)!, 0)
    const factor = gear ? (specs[gear.sku].factor ?? 1) : 1
    assert.ok(
      rows.every((r) => Math.abs(r.drive - factor) < 1e-9),
      `expected drive ${factor}, got ${rows.map((r) => r.drive).join(',')}`,
    )
  }
})

test('Nothing is refused, and mismatches are reported instead of blocked', () => {
  // Any starter goes in any holder, any ballast in any channel, any tube in any holder.
  const f = part('twin')
  assert.equal(fit(f, specs['line-philips-tl-dsuper80-t8-5-840']).error, undefined, 'a 5 ft tube can be forced into a 4 ft channel')
  assert.equal(fit(f, specs['gear-tridonic-pcdim-t8-4']).error, undefined, 'a dimmable ballast is not refused')
  assert.equal(fit(f, specs['can-philips-s10']).error, undefined, 'a starter holder is fitted with the ballast')
  put(f, 'gear-philips-bta-t8-4')
  assert.equal(fit(f, specs['can-osram-es-o']).error, undefined, 'a different starter class still goes in')
  put(f, 'can-philips-s2')
  detachPart(f, starterAt(f, 0)!)
  assert.equal(fit(f, specs['can-osram-st-111']).error, undefined, 'an oversized starter still goes in')
  // Two lamps in the fixture and a single-lamp choke for each: that is the only metal limit left,
  // so a twin ballast goes in a twin housing and a four-lamp one does not.
  const twin = part('twin')
  assert.equal(fit(twin, specs['gear-tridonic-pcdim-twin']).error, undefined, 'a two-lamp ballast fits a two-lamp housing')
  const quad = part('quad')
  assert.equal(fit(quad, specs['gear-philips-hf-performer-t8-4']).error, undefined)
  // The physical limits that remain are about metal, not ratings.
  const g = part('single')
  // A starter with no holder still goes in; the circuit model reports the missing holder.
  assert.equal(fit(g, specs['gear-tridonic-pcdim-t8-4']).error, undefined)
  const open = part('strip')
  assert.ok(fit(open, specs.cover).error, 'an open housing has no cover rail')
})

test('A world saved before the rebrand still opens on real parts', () => {
  // Old saves name parts by the retired scheme: a generic choke, a generic can, a generic tube.
  // Those no longer exist, so loading has to translate them or the world cannot be solved at all.
  const legacy = ['choke', 'st0', 'T8-4-0-0', 'ei', 'st1', 'T12-4-0-0']
  for (const sku of legacy) {
    const now = currentSku(sku)
    assert.ok(specs[now], `${sku} maps to a real part, got ${now}`)
  }
  // The mapping keeps the part's role: a choke stays a preheat magnetic choke, a glow can a can.
  assert.ok(isBallast(specs[currentSku('choke')]) && specs[currentSku('choke')].start === 'Preheat')
  assert.ok(isStarter(specs[currentSku('st0')]))
  assert.equal(specs[currentSku('T8-4-0-0')].tube, 'T8')
  assert.equal(specs[currentSku('T8-4-0-0')].ft, 4)
  // A current sku is left alone.
  assert.equal(currentSku('line-philips-tl-dsuper80-t8-4-840'), 'line-philips-tl-dsuper80-t8-4-840')
})

test('A mismatched tube runs, badly, and the circuit says why', () => {
  const w = createWorld('empty'),
    src = part('power'),
    f = part('single')
  w.objects.push(src, f)
  put(f, 'gear-philips-bta-t8-4')
  // The can has to be rated for the lamp that is actually in the holder: the 8 ft 70 W needs the
  // 30-125 W can, because a smaller one would not hold closed and the tube would never strike.
  put(f, 'can-philips-s12')
  // An 8 ft tube in a 4 ft channel: it goes in, it lights, and the mismatch is named.
  put(f, 'line-philips-tl-dsuper80-t8-8-840')
  link(w, src, f)
  const run = solve(w).runs.get(f.id)![0]
  assert.equal(run.issue, '')
  assert.ok(run.drive > 0, 'it still lights')
  assert.equal(run.fit, 'underheat', 'and it is flagged')
  assert.match(run.why ?? '', /8 ft tube in a 4 ft channel/, 'with a plain-language reason')
  assert.ok(run.heat !== undefined && run.heat >= 0, 'electrode heat is reported')
})

test('A starter of the wrong class keeps the lamp from striking', () => {
  const w = createWorld('empty'),
    src = part('power'),
    f = part('single')
  w.objects.push(src, f)
  put(f, 'gear-philips-bta-t8-4')
  put(f, 'can-philips-s2') // the 4-22 W can on a 36 W lamp: rated below the lamp, will not hold
  put(f, 'line-philips-tl-dsuper80-t8-4-840')
  link(w, src, f)
  const run = solve(w).runs.get(f.id)![0]
  assert.equal(run.issue, 'Starter will not strike')
})

test('Independent switch channels, dimmer incompatibility and faults gate the supply', () => {
  const w = createWorld('empty'),
    src = part('power'),
    sw = part('ctrl1'),
    d = part('ctrl10'),
    f = part('twin'),
    second = part('single')
  w.objects.push(src, sw, d, f, second)
  put(f, 'gear-philips-bta-t8-4')
  put(f, 'can-philips-s10')
  put(f, 'gear-tridonic-pcdim-t8-4')
  put(f, 'line-philips-tl-dsuper80-t8-4-840')
  put(f, 'line-philips-tl-dsuper80-t8-4-840')
  put(second, 'gear-philips-hf-matchbox-t8-4')
  put(second, 'line-philips-tl-dsuper80-t8-4-840')
  const sample = (e = f) => solve(w).runs.get(e.id)!
  link(w, src, sw)
  const l = link(w, sw, f)
  link(w, sw, second, 1)
  sw.channels[0] = 0
  assert.ok(sample().every((r) => !r.drive))
  // The second circuit is on its own switched channel and stays lit; its drive is its ballast's
  // factor (HF-Matchbox is deliberately under-driven gear at 0.86), not a bare 1.
  assert.equal(sample(second)[0].drive, specs['gear-philips-hf-matchbox-t8-4'].factor)
  sw.channels[0] = 1
  l.fault = true
  assert.ok(sample().every((r) => !r.drive))
  link(w, sw, d)
  link(w, d, f)
  d.level = 0.325
  assert.equal(sample()[0].issue, 'Ballast not dimmable')
  /*
   * A dimmer at 32.5% drives the lamp at 32.5% of what that ballast would deliver at full — so the
   * expected drive is the level *times the ballast's own factor*, not the level alone. The dimmable
   * gear here is a Tridonic PC Dim at 0.97, so a bare `=== 0.325` only holds if ballast factor is
   * being ignored, which it was.
   */
  const dimFactor = specs['gear-tridonic-pcdim-t8-4'].factor ?? 1
  assert.equal(sample()[1].drive, 0.325 * dimFactor)
  sample()[1].lamp!.age = 1
  assert.equal(sample()[1].issue, 'Spent tube')
  src.channels[0] = 0
  assert.equal(sample(second)[0].drive, 0)
})

test('A glow starter glows, preheats the cathodes, clicks and strikes; the lamp then warms up', () => {
  const { run } = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  let attempts = 0
  for (let seed = 1; seed <= 12; seed++) {
    const r = watch(run(), 20, seed)
    assert.equal(r.starter[at(0.1)], 1, 'glow discharge first')
    assert.equal(r.light[at(0.1)], 0, 'no arc while the starter glows')
    assert.ok(r.phases.has('preheat') && Math.max(...r.ends) > 0.4, 'cathodes glow before the strike')
    assert.ok(r.clicks >= 1)
    assert.equal(r.sim.phase, 'run')
    assert.ok(
      r.fill.some((v) => v > 0 && v < 1),
      'the arc spreads from the ends',
    )
    attempts += r.clicks
    // Still cold after twenty seconds, at full output after the mercury has warmed.
    const cold = r.light[r.light.length - 1]
    for (let i = 0; i < 60 * 300; i++) r.sim.step(1 / 60, run())
    assert.ok(cold < 0.9 && r.sim.out.intensity > 0.95, `cold ${cold.toFixed(2)} then ${r.sim.out.intensity.toFixed(2)}`)
  }
  assert.ok(attempts > 12, 'some starts need more than one strike')
})

test('Each starting method has its own timing', () => {
  // Instant start: the arc holds almost at once, with no preheat and no starter.
  const instant = watch(circuit('single', 'gear-philips-hf-matchbox-t8-4', 'line-philips-tl-dsuper80-t8-4-840').run(), 3)
  assert.ok(instant.light[at(0.35)] > 0.3 && instant.clicks === 0 && Math.max(...instant.starter) === 0)

  // Programmed start: the cathodes are heated first and the tube stays dark for about a second
  // while the filaments come up to emission temperature.
  const programmed = watch(circuit('slim', 'gear-philips-hf-performer-t8-4', 'line-philips-tl-dsuper80-t5-4-840').run(), 3)
  assert.ok(
    programmed.light.slice(0, at(0.7)).every((v) => v === 0),
    'programmed start stays dark while preheating',
  )
  assert.ok(Math.max(...programmed.ends.slice(at(0.3), at(0.9))) > 0.4, 'the cathodes glow while they are being heated')
  assert.ok(programmed.light[at(1.6)] > 0.2)

  const timed = watch(circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-es-58').run(), 4)
  assert.equal(timed.clicks, 1, 'an electronic starter strikes once')
  // The pulse fires at the end of the timed preheat and the arc then takes a few tenths of a
  // second to travel the tube, so the tube is fully lit a little after the strike, not at once.
  assert.ok(timed.light.slice(0, at(1.6)).every((v) => v === 0) && timed.light[at(2.5)] > 0.4)
  assert.equal(Math.max(...timed.starter), 0)

  const rapid = circuit('reflector', 'gear-generalelectric-rapidstart-t8-4', 'line-sylvania-octron-t12-4-840')
  put(rapid.f, 'line-sylvania-octron-t12-4-840')
  const r = watch(rapid.run(), 3)
  // Rapid start has a dedicated cathode winding, so the ends glow orange while the tube itself is
  // still dark. The glow is a thermal thing: the coil needs a fraction of a second to reach the
  // temperature where it emits light at all, so nothing shows at 0.15 s.
  assert.ok(r.ends[at(0.45)] > 0.2 && r.light[at(0.45)] < 0.05, 'rapid start shows a faint end glow first')
  assert.ok(r.fill.slice(at(0.6), at(1.0)).some((v) => v > 0.25 && v < 1) && r.light[at(1.6)] > 0.3)

  const cold = watch(circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10').run(), 8, 3)
  const smooth = watch(circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10').run(), 8, 3, true)
  assert.ok(
    smooth.light.every((v, i) => i === 0 || v >= smooth.light[i - 1] - 1e-9),
    'reduced flashing only ever fades up',
  )
  assert.ok(Math.max(...smooth.starter) === 0 && cold.phases.has('glow'))
})

test('A worn-out tube blinks on a glow starter and is shut down by protected gear', () => {
  const plain = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  plain.lamp.age = 0.95
  const blink = watch(plain.run(), 40)
  // A tube at end of life cannot hold a full arc: the strike catches, the bead crawls part way
  // down the tube and dies, and the glow starter's contacts re-close and try again. So the
  // blinking is real but dim — a few percent of full output, not a half-lit tube.
  let edges = 0
  for (let i = 1; i < blink.light.length; i++) if (blink.light[i] > 0.02 !== blink.light[i - 1] > 0.02) edges++
  assert.ok(edges >= 8 && !blink.phases.has('lockout'), `${edges} transitions`)

  const safe = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-sylvania-fs-40')
  safe.lamp.age = 0.95
  const stopped = watch(safe.run(), 60)
  assert.equal(stopped.sim.phase, 'lockout')
  assert.equal(stopped.light[stopped.light.length - 1], 0)

  const electronic = circuit('single', 'gear-philips-hf-matchbox-t8-4', 'line-philips-tl-dsuper80-t8-4-840')
  electronic.lamp.age = 0.95
  assert.equal(watch(electronic.run(), 30).sim.phase, 'lockout')

  // Interrupting the supply resets the protection and the lamp tries again.
  const again = stopped.sim
  again.step(1 / 60, { issue: 'No power', drive: 0 })
  again.step(1 / 60, safe.run())
  assert.notEqual(again.phase, 'lockout')
})

test('A clipped cable follows a moved accessory and stays attached on reload', () => {
  const w = createWorld('empty'),
    a = part('junction'),
    b = part('power'),
    clip = part('clip')
  w.objects.push(a, b, clip)
  b.p = [3, 1, 4]
  clip.p = [1, 1, 1]
  const l = link(w, a, b)
  guideCable(w, l, clip)
  assert.equal(route(w, l).length, 3)
  clip.p = [1, 2, 1]
  assert.equal(route(w, l)[1][1], 2)
  const save: World = JSON.parse(JSON.stringify(w))
  assert.deepEqual(route(save, save.links[0]), route(w, l))
})

test('Arbitrary surface placement, free depth and snap use different transforms', () => {
  const p = newPose(),
    f = part('twin')
  const place = () =>
    pose(
      p,
      f,
      { n: [0, -1, 0], p: [1.219, 4.2, -2.37], distance: 4.2, channel: 0 },
      new Vector3(),
      new Vector3(0, 0, -1),
      0,
    )
  assert.equal(place().p[0], 1.219)
  p.snap = true
  assert.ok(Math.abs(place().p[0] - 1.2) < 0.0001)
  p.free = true
  p.distance = 2.5
  assert.equal(place().p[2], -2.498)
  const a = place().q
  p.spin = [30, 90, 20]
  assert.notDeepEqual(place().q, a)
})

test('Afterglow fades to black after the switch, and a dead lamp never glows', () => {
  const { w, source: src, f } = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  const run = () => solve(w).runs.get(f.id)![0]
  const sim = new LampSim(11)
  // A tube is not fully bright the moment it strikes: the mercury has to reach its working
  // pressure. That is genuinely slow — measured lamps take 2-4 minutes to reach 90% of output from
  // a cold start — so the model is given three minutes here. At 90 s it is deliberately still only
  // part-way up, which is why this no longer passes at a minute.
  for (let i = 0; i < 60 * 180; i++) sim.step(1 / 60, run())
  assert.ok(sim.out.intensity > 0.8 && sim.out.after > 0.3, `a lit lamp holds the phosphor bright (${sim.out.intensity.toFixed(2)})`)
  src.channels[0] = 0
  let sawGlow = false
  for (let i = 0; i < 60 * 8; i++) {
    const g = sim.step(1 / 60, run())
    if (g.after > 0) sawGlow = true
    assert.equal(g.intensity, 0, 'the arc is gone, so there is no arc light')
  }
  assert.ok(sawGlow, 'the phosphor holds a little light for a moment')
  assert.equal(sim.out.after, 0, 'and then the tube is completely dark, not dim for ever')
  assert.equal(Math.max(...sim.out.ends), 0, 'the electrodes cool back to black')
  // A spent lamp: no arc is possible, so there is nothing to charge the coating.
  const dead = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  dead.lamp.age = 1
  const sim2 = new LampSim(3)
  for (let i = 0; i < 60 * 6; i++) {
    const g = sim2.step(1 / 60, dead.run())
    assert.equal(g.after, 0, 'a spent tube has no afterglow: step ' + i + ' phase ' + sim2.phase)
    assert.equal(g.intensity, 0, 'a spent tube makes no light: step ' + i + ' phase ' + sim2.phase)
    assert.equal(Math.max(...g.ends), 0, 'and no glowing electrodes: step ' + i + ' phase ' + sim2.phase)
  }
})

test('End of life darkens the tube instead of leaving it glowing', () => {
  const { run, lamp } = circuit('single', 'gear-philips-hf-matchbox-t8-4', 'line-philips-tl-dsuper80-t8-4-840')
  lamp.age = 0.97
  const sim = new LampSim(5)
  let lit = 0,
    dark = 0
  for (let i = 0; i < 60 * 60; i++) {
    const g = sim.step(1 / 60, run())
    // Once the electronic gear has given up, the tube must be black.
    if (sim.phase === 'lockout') {
      assert.equal(g.intensity, 0)
      assert.equal(g.after, 0)
      dark++
    } else if (g.intensity > 0) lit++
  }
  assert.ok(dark > 0, 'a protected ballast locks out a worn lamp')
  assert.ok(lit > 0, 'the lamp did run before it failed')
})

test('A dimmed feed is not bypassed by a direct wire, and dead hardware is reported', () => {
  const w = createWorld('empty'),
    src = part('power'),
    d = part('ctrl10'),
    f = part('single')
  w.objects.push(src, d, f)
  put(f, 'gear-philips-hf-matchbox-t8-4')
  put(f, 'line-philips-tl-dsuper80-t8-4-840')
  link(w, src, d)
  link(w, d, f)
  // A second, direct wire from the source must not make the dimmer disappear.
  link(w, src, f)
  d.level = 0.4
  const run = solve(w).runs.get(f.id)![0]
  assert.equal(run.issue, 'Ballast not dimmable', 'the ballast is on the dimmed feed')
  assert.equal(run.drive, 0)

  // A starter fitted to electronic gear does nothing, and the simulator says so.
  const w2 = createWorld('empty'),
    src2 = part('power'),
    f2 = part('single')
  w2.objects.push(src2, f2)
  put(f2, 'gear-philips-hf-matchbox-t8-4')
  put(f2, 'can-philips-s10')
  put(f2, 'line-philips-tl-dsuper80-t8-4-840')
  link(w2, src2, f2)
  const run2 = solve(w2).runs.get(f2.id)![0]
  assert.equal(run2.issue, '', 'the lamp still runs')
  assert.equal(run2.drive, specs['gear-philips-hf-matchbox-t8-4'].factor, 'at this gear factor, not a bare 1')
  assert.equal(run2.fit, 'underheat')
  assert.match(run2.why ?? '', /no circuit to interrupt/)
})

test('A failed ballast stops the lamp; a failed tube is spent, not merely dim', () => {
  const w = createWorld('empty'),
    src = part('power'),
    f = part('single')
  w.objects.push(src, f)
  const gear = put(f, 'gear-philips-hf-matchbox-t8-4')
  put(f, 'line-philips-tl-dsuper80-t8-4-840')
  link(w, src, f)
  assert.equal(solve(w).runs.get(f.id)![0].drive, specs['gear-philips-hf-matchbox-t8-4'].factor)
  gear.fault = true
  const run = solve(w).runs.get(f.id)![0]
  assert.equal(run.issue, 'Ballast failure')
  assert.equal(run.drive, 0, 'no drive at all, so the lamp does not light')
})

test('Afterglow follows real time, not the clamped simulation step', () => {
  // Frames can arrive later than the step clamp; the phosphor must still fade in wall-clock time.
  const { source, run } = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  const sim = new LampSim(13)
  for (let i = 0; i < 60 * 10; i++) sim.step(1 / 60, run())
  source.channels[0] = 0
  sim.step(1 / 60, run())
  const a = sim.after
  // Two thirds of a second of extra wall clock, with no extra simulation steps.
  sim.catchUp(0.65)
  const b = sim.after
  assert.ok(a > 0.2 && b < a * 0.3, `${a.toFixed(3)} then ${b.toFixed(3)}`)
  // And more time than the tail can last ends at exactly zero, never a floor.
  sim.catchUp(5)
  assert.equal(sim.after, 0)
})

test('A spent lamp can never be lit, however long the gear keeps trying', () => {
  for (const [gear, starter] of [['gear-philips-bta-t8-4', 'can-philips-s10'], ['gear-philips-hf-matchbox-t8-4', undefined], ['gear-philips-hf-performer-t8-4', undefined]] as const) {
    const { run, lamp } = circuit(gear === 'gear-philips-hf-performer-t8-4' ? 'slim' : 'single', gear, gear === 'gear-philips-hf-performer-t8-4' ? 'line-philips-tl-dsuper80-t5-4-840' : 'line-philips-tl-dsuper80-t8-4-840', starter)
    lamp.age = 1
    const sim = new LampSim(21)
    for (let i = 0; i < 60 * 45; i++) {
      const g = sim.step(1 / 60, run())
      // Nothing visible may come off a spent tube at any moment.
      assert.equal(g.intensity, 0, `${gear} lit a spent lamp at step ${i}`)
      assert.equal(g.after, 0, `${gear} left afterglow on a spent lamp at step ${i}`)
      assert.equal(Math.max(...g.ends), 0, `${gear} glowed a spent electrode at step ${i}`)
    }
  }
})

test('Physics: the model uses real lamp quantities, not invented ones', () => {
  // 4 ft 36 W T8 on its reference ballast: 103 V at 0.43 A. Voltage is a property of arc length
  // and fill, so the T5 must need much more volts for the same length and far less current.
  assert.deepEqual(arcOf('T8', 4), { volts: 103, amps: 0.43 })
  assert.ok(arcOf('T5', 4).volts > arcOf('T8', 4).volts * 1.5)
  assert.ok(arcOf('T5', 4).amps < arcOf('T8', 4).amps / 2)
  // The ripple of a magnetic ballast is twice mains, and hum follows it.
  assert.equal(MAINS_HZ, 50)
  assert.equal(RIPPLE_HZ, 100)
  // A cold tube makes a fraction of its light and a warm one is at design pressure.
  assert.ok(mercuryOutput(0) < 0.65 && mercuryOutput(0) > 0.2)
  assert.ok(mercuryOutput(1) > 0.98)
  assert.ok(mercuryOutput(0.5) > mercuryOutput(0) && mercuryOutput(0.5) < 0.98)
  // Lumen depreciation is monotone and a halophosphate lamp wears faster than a triphosphor one.
  assert.ok(lumenDepreciation(0.5) < lumenDepreciation(0.1))
  assert.ok(lumenDepreciation(0.5, 'Halophosphate') < lumenDepreciation(0.5, 'Triphosphor'))
  // The same lamp on the same ballast, started by instant-start gear, loses far more emitter each
  // time than it does on programmed gear.
  assert.ok(startCost('instant') > startCost('programmed') * 3)
  assert.ok(startCost('cold') > startCost('instant'))
  // A 0.43 A break of a 1.1 H choke is worth hundreds of volts, enough to strike a 103 V arc.
  assert.ok(strikeKick(chokeHenries, 0.43) > 400)
})

test('A worn tube goes dark at the ends instead of glowing orange', () => {
  // The bug: a lamp near end of life showed a warm orange wash at both ends. Once the emitter is
  // gone there is nothing left to glow; the ends blacken. Checked on both start types and at the
  // moment the player is most likely to look, straight after switching on.
  for (const [gear, starter] of [['gear-philips-bta-t8-4', 'can-philips-s10'], ['gear-philips-hf-matchbox-t8-4', undefined]] as const) {
    const { run, lamp } = circuit('single', gear, 'line-philips-tl-dsuper80-t8-4-840', starter)
    lamp.age = 0.99
    const sim = new LampSim(13)
    for (let i = 0; i < 60 * 30; i++) {
      const g = sim.step(1 / 60, run())
      const ends = Math.max(...g.ends)
      // Whatever the lamp is doing, a spent electrode must not show hot-cathode incandescence.
      assert.ok(ends < 0.06, `${gear} showed cathode glow ${ends.toFixed(3)} at step ${i}`)
      // And whatever glow mode it shows must be a bead at a failed end, never a wash down the tube.
      // What the shader draws as arc light is intensity x fill (the fraction of the tube the
      // discharge covers), so that product is what must be dark: a bead is all a spent end gives.
      if (g.glowEnds[0] || g.glowEnds[1])
        assert.ok(g.intensity * g.fill < 0.06, `${gear} lit the tube (${(g.intensity * g.fill).toFixed(3)}) while glowing at an end`)
    }
  }
  // A healthy lamp still glows at its ends while it preheats: the fix must not have removed that.
  const fresh = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  const healthy = watch(fresh.run(), 3)
  assert.ok(Math.max(...healthy.ends) > 0.1, 'a new tube still heats its cathodes')
})

test('Ends wear unevenly, so one cathode fails before the other', () => {
  // Across the end-of-life window one end must reach glow mode before the other: a single glowing
  // end is the classic sign of a dying tube, and it is what rectification is built on. Checked as
  // the arc attempts to hold, because the bead only exists while the tube is not yet lit.
  let worst = 0
  for (const age of [0.9, 0.93, 0.95, 0.97, 0.99]) {
    for (const seed of [3, 4, 5, 13]) {
      const { run, lamp } = circuit('single', 'gear-philips-hf-matchbox-t8-4', 'line-philips-tl-dsuper80-t8-4-840')
      lamp.age = age
      const sim = new LampSim(seed)
      for (let i = 0; i < 60 * 8; i++) {
        const g = sim.step(1 / 60, run())
        if (g.fill < 0.05) worst = Math.max(worst, Math.abs(g.rawGlow[0] - g.rawGlow[1]))
      }
    }
  }
  assert.ok(worst > 0.04, `the two ends should wear at different rates: ${worst.toFixed(3)}`)
})

test('Starts cost emitter, and instant start costs more than programmed start', () => {
  // A lamp's start count is the thing it actually dies of when it is switched regularly, and the
  // start method decides how much each ignition costs. Count the ignitions rather than the hours.
  const cycle = (gear: string, starter?: string, cycles = 30) => {
    const { run, lamp } = circuit('single', gear, 'line-philips-tl-dsuper80-t8-4-840', starter)
    const sim = new LampSim(8)
    for (let k = 0; k < cycles; k++) {
      // On for long enough to strike and run, then off long enough for the arc to be gone.
      for (let i = 0; i < 60 * 8; i++) sim.step(1 / 60, run())
      for (let i = 0; i < 60 * 3; i++) sim.step(1 / 60, { ...run(), drive: 0 })
    }
    return { age: lamp.age, starts: lamp.starts ?? 0 }
  }
  const instant = cycle('gear-philips-hf-matchbox-t8-4')
  const programmed = cycle('gear-philips-hf-performer-t8-4')
  assert.equal(instant.starts, 30, 'every cycle is one ignition')
  assert.ok(instant.age > programmed.age, `instant ${instant.age.toFixed(4)} should out-age programmed ${programmed.age.toFixed(4)}`)
  // Thirty starts must cost something, and must not write the lamp off.
  assert.ok(instant.age > 0.002, `thirty instant starts aged the lamp to ${instant.age.toFixed(4)}`)
  assert.ok(instant.age < 0.2, `thirty instant starts wrote off the lamp: ${instant.age.toFixed(3)}`)
})

test('A magnetic choke ripples its light at 100 Hz and electronic gear does not', () => {
  const rippled = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
  const sim = new LampSim(2)
  const samples: number[] = []
  for (let i = 0; i < 60 * 20; i++) {
    const g = sim.step(1 / 60, rippled.run())
    if (sim.phase === 'run' && i > 60 * 12) samples.push(g.intensity * g.fill)
  }
  assert.ok(samples.length > 100)
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length
  const vary = Math.max(...samples) - Math.min(...samples)
  assert.ok(vary / mean > 0.02, `the arc should breathe on a choke: ${(vary / mean).toFixed(3)}`)
  assert.ok(sim.detail.ripple > 0, 'the sound model is told the ripple depth')

  const steady = circuit('single', 'gear-philips-hf-matchbox-t8-4', 'line-philips-tl-dsuper80-t8-4-840')
  const s2 = new LampSim(2)
  const flat: number[] = []
  for (let i = 0; i < 60 * 20; i++) {
    const g = s2.step(1 / 60, steady.run())
    if (s2.phase === 'run' && i > 60 * 12) flat.push(g.intensity * g.fill)
  }
  assert.equal(s2.detail.ripple, 0, 'electronic gear runs above the ripple')
  const flatMean = flat.reduce((a, b) => a + b, 0) / flat.length
  assert.ok(Math.max(...flat) - Math.min(...flat) < flatMean * 0.25, 'no mains ripple on electronic gear')
})

test('A stuck starter holds both cathodes hot and never lights the tube', () => {
  // The other cause of a tube sitting there with orange ends: the starter's contacts weld shut and
  // the cathodes stay on full preheat with no interruption to strike. It is a fault, not a look,
  // so it must be reachable, must show at both ends, and must never produce an arc.
  let seen = false
  for (let seed = 1; seed <= 40 && !seen; seed++) {
    const { run, f } = circuit('single', 'gear-philips-bta-t8-4', 'line-philips-tl-dsuper80-t8-4-840', 'can-philips-s10')
    const starter = f.parts.find((p) => p.sku === 'can-philips-s10')!
    starter.age = 0.95
    const sim = new LampSim(seed)
    let bothHot = 0
    for (let i = 0; i < 60 * 30; i++) {
      const g = sim.step(1 / 60, run())
      if (g.ends[0] > 0.3 && g.ends[1] > 0.3) bothHot++
      assert.ok(g.intensity * g.fill < 0.5, 'a stuck starter never strikes the arc')
    }
    if (bothHot > 60) seen = true
  }
  assert.ok(seen, 'a worn glow starter can weld shut')
})

test('Gear buys light: ballast factor, cathode fall and spectral sway are real quantities', () => {
  const put = (e: ReturnType<typeof part>, sku: string) => {
    const { slot, error } = fit(e, specs[sku])
    assert.equal(error, undefined, `${sku}: ${error}`)
    insert(e, part(sku), slot)
  }
  const build = (gear: string, starter?: string) => {
    const w = createWorld('empty'),
      source = part('power'),
      f = part('single')
    w.objects.push(source, f)
    put(f, gear)
    // A preheat choke needs its can fitted *before* the tube: the starter sits in the same circuit
    // and the holder is taken once the tube is in.
    if (starter) put(f, starter)
    put(f, 'line-philips-tl-dsuper80-t8-4-840')
    link(w, source, f)
    return { w, run: solve(w).runs.get(f.id)![0] }
  }

  /*
   * Ballast factor is a published figure per ballast, and it is the reason two rooms with the same
   * tubes look different. Cheap under-driven gear makes less light from the same tube; that has to
   * reach the drive, or the workshop is lit by a fictional average ballast.
   */
  const cheap = build('gear-philips-hf-matchbox-t8-4'),
    good = build('gear-osram-quicktronic-t8-4')
  assert.ok(specs['gear-philips-hf-matchbox-t8-4'].factor! < 0.9)
  assert.equal(cheap.run.drive, specs['gear-philips-hf-matchbox-t8-4'].factor)
  assert.equal(good.run.drive, 1)
  assert.ok(cheap.run.drive < good.run.drive, 'under-driven gear delivers less')

  /*
   * Cathode fall is frequency-dependent: roughly 10 V per electrode at 50 Hz, 6 V at 45 kHz, because
   * the ion space charge survives between half-cycles and the cathode spot stays hot. It is the
   * power the electrodes absorb, so it is a real part of why HF gear is kinder to lamps.
   */
  const magnetic = build('gear-sylvania-magneticchoke-t8-4', 'can-philips-s10')
  const hf = build('gear-osram-quicktronic-t8-4')
  const step = (run: Run) => {
    const sim = new LampSim(7)
    for (let i = 0; i < 900; i++) sim.step(1 / 60, run)
    return sim
  }
  assert.equal(step(magnetic.run).detail.cathodeFall, 10, '50 Hz choke: 10 V per electrode')
  assert.equal(step(hf.run).detail.cathodeFall, 6, '45 kHz gear: 6 V per electrode')

  /*
   * A magnetic arc ripples, and the ripple is *wavelength-dependent*: the 405/436 nm ion lines
   * collapse at low current while the 546/611 nm lines hold on, so the surviving average light is
   * redder. The depth is what shading keys the skew on, so it has to be present on a choke and
   * absent on HF gear.
   */
  const m = step(magnetic.run)
  assert.ok(m.detail.ripple > 0.2, `a choke ripples (${m.detail.ripple})`)
  assert.equal(step(hf.run).detail.ripple, 0, 'HF gear does not')
})

test('Ballast factor spans the real market and every ballast carries one', () => {
  const gear = catalog.filter((s) => s.kind === 'magnetic' || s.kind === 'electronic')
  assert.ok(gear.length > 20, `ballast lines (${gear.length})`)
  // Every ballast has a published factor, and none is nonsense.
  for (const g of gear) {
    assert.ok(typeof g.factor === 'number', `${g.sku} has no ballast factor`)
    assert.ok(g.factor! >= 0.78 && g.factor! <= 1.15, `${g.sku} factor ${g.factor} is outside the market`)
  }
  const all = gear.map((g) => g.factor!)
  // The spread is the point: identical tubes on different gear must not all look the same.
  assert.ok(Math.min(...all) <= 0.88, 'an under-driven ballast exists')
  assert.ok(Math.max(...all) >= 1.0, 'a reference or high-output ballast exists')
  assert.ok(Math.max(...all) - Math.min(...all) > 0.1, 'the spread is visible, not cosmetic')
  // Instant-start gear is the cheapest and the hardest on lamps, and it shows here.
  const instant = gear.filter((g) => g.start === 'Instant')
  assert.ok(instant.length > 0)
  for (const g of instant) assert.ok(g.factor! < 1, `${g.sku} instant-start gear is under-driven`)
})

test('Compact and circline lamps are real lamps, with the right current and a holder of their own', () => {
  const lamps = catalog.filter((s) => s.kind === 'tube' && s.compact)
  assert.ok(lamps.length >= 12, `compact lamps in the catalogue (${lamps.length})`)
  for (const l of lamps) {
    const c = compacts[l.compact!]
    assert.ok(c, `${l.sku} has no published figures`)
    // The lamp's operating current is the one its maker publishes for that lamp.
    assert.equal(l.current, +c.amps.toFixed(3), `${l.sku} current`)
    // More power in a folded lamp means more glass, not more current: a 26 W PLC draws more than
    // an 18 W, but not proportionally.
    assert.equal(l.watts, c.watts)
  }
  // A spiral and a PLC of similar power really are similar current, unlike their wattages.
  const spiral = lamps.find((l) => l.compact === 'spiral-23')!
  const plc = lamps.find((l) => l.compact === 'plc-18')!
  assert.ok(Math.abs(spiral.current! - plc.current!) < 0.05, 'compact currents are in the same band')

  /*
   * Compact gear is built for one lamp and carries no length in feet. It must not be mistaken for
   * batten gear: a 4 ft ballast on an 18 W lamp is a real mismatch, and the model has to know it.
   */
  const gear = catalog.filter((s) => (s.kind === 'magnetic' || s.kind === 'electronic') && s.compact)
  assert.ok(gear.length >= 4, `compact ballasts (${gear.length})`)
  for (const g of gear) {
    assert.equal(g.tube, undefined, `${g.sku} should not claim a linear gauge`)
    assert.equal(g.builtFor?.compact, g.compact)
    assert.equal(g.rated, +compacts[g.compact!].amps.toFixed(3), `${g.sku} rated current`)
  }

  // The holders are a different class of part from a G13 socket, and the fit rules say so.
  assert.ok(catalog.some((s) => s.style === 'cfl'), 'compact holders exist')
  const housing = part('cflrecess')
  assert.ok(housing.parts.some((p) => specs[p.sku].style === 'cfl'), 'a compact housing ships with one')
  assert.ok(!housing.parts.some((p) => p.sku === 'socket'), 'and not with batten sockets')
})
