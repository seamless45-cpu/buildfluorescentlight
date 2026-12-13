import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
  catalog,
  fit,
  insert,
  part,
  rated,
  specs,
  starterAt,
  usesStarter,
  isBallast,
  type Part,
} from '../src/game/catalog'
import { createWorld, detachPart, guideCable, route, templates, type World, type Link } from '../src/game/world'
import { LampSim, solve, type Run } from '../src/game/power'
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
  return { w, f, lamp, run: () => solve(w).runs.get(f.id)![0] }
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
      put(f, rated(specs.es, s.tube!, s.ft!).sku)
      put(f, `${s.tube}-${s.ft}-0-0`)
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
  for (const rows of c.runs.values()) assert.ok(rows.every((r) => r.drive === 1))
})

test('Nothing is refused, and mismatches are reported instead of blocked', () => {
  // Any starter goes in any holder, any ballast in any channel, any tube in any holder.
  const f = part('twin')
  assert.equal(fit(f, specs['T8-5-0-0']).error, undefined, 'a 5 ft tube can be forced into a 4 ft channel')
  assert.equal(fit(f, specs.ed).error, undefined, 'an emergency ballast is not refused')
  assert.equal(fit(f, specs.st0).error, undefined, 'a starter holder is fitted with the ballast')
  put(f, 'choke')
  assert.equal(fit(f, specs.st1).error, undefined, 'a different starter class still goes in')
  put(f, 'st1')
  detachPart(f, starterAt(f, 0)!)
  assert.equal(fit(f, specs.st10).error, undefined, 'an oversized starter still goes in')
  // Two lamps in the fixture and a single-lamp choke for each: that is the only metal limit left.
  assert.ok(fit(f, specs.e6).error, 'a six-lamp ballast cannot fit a two-lamp housing')
  // The physical limits that remain are about metal, not ratings.
  const g = part('single')
  // A starter with no holder still goes in; the circuit model reports the missing holder.
  assert.equal(fit(g, specs.es).error, undefined)
  const open = part('strip')
  assert.ok(fit(open, specs.cover).error, 'an open housing has no cover rail')
})

test('A mismatched tube runs, badly, and the circuit says why', () => {
  const w = createWorld('empty'),
    src = part('power'),
    f = part('single')
  w.objects.push(src, f)
  put(f, 'choke')
  put(f, 'st0')
  // An 8 ft tube in a 4 ft channel: it goes in, it lights, and the mismatch is named.
  put(f, 'T8-8-0-0')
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
  put(f, 'choke')
  put(f, 'st10') // 70-125 W starter on a 36 W lamp
  put(f, 'T8-4-0-0')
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
  put(f, 'choke')
  put(f, 'st0')
  put(f, 'es')
  put(f, 'T8-4-0-0')
  put(f, 'T8-4-0-0')
  put(second, 'ei')
  put(second, 'T8-4-0-0')
  const sample = (e = f) => solve(w).runs.get(e.id)!
  link(w, src, sw)
  const l = link(w, sw, f)
  link(w, sw, second, 1)
  sw.channels[0] = 0
  assert.ok(sample().every((r) => !r.drive))
  assert.equal(sample(second)[0].drive, 1)
  sw.channels[0] = 1
  l.fault = true
  assert.ok(sample().every((r) => !r.drive))
  link(w, sw, d)
  link(w, d, f)
  d.level = 0.325
  assert.equal(sample()[0].issue, 'Ballast not dimmable')
  assert.equal(sample()[1].drive, 0.325)
  sample()[1].lamp!.age = 1
  assert.equal(sample()[1].issue, 'Spent tube')
  src.channels[0] = 0
  assert.equal(sample(second)[0].drive, 0)
})

test('A glow starter glows, preheats the cathodes, clicks and strikes; the lamp then warms up', () => {
  const { run } = circuit('single', 'choke', 'T8-4-0-0', 'st0')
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
    // Still cold after twenty seconds, at full output after several minutes.
    const cold = r.light[r.light.length - 1]
    for (let i = 0; i < 60 * 240; i++) r.sim.step(1 / 60, run())
    assert.ok(cold < 0.93 && r.sim.out.intensity > 0.98, `${cold} then ${r.sim.out.intensity}`)
  }
  assert.ok(attempts > 12, 'some starts need more than one strike')
})

test('Each starting method has its own timing', () => {
  const instant = watch(circuit('single', 'ei', 'T8-4-0-0').run(), 3)
  assert.ok(instant.light[at(0.2)] > 0.5 && instant.clicks === 0 && Math.max(...instant.starter) === 0)

  const programmed = watch(circuit('slim', 'ep', 'T5-4-0-0').run(), 3)
  assert.ok(
    programmed.light.slice(0, at(0.95)).every((v) => v === 0),
    'programmed start stays dark while preheating',
  )
  assert.ok(programmed.ends[at(0.8)] > 0.5 && programmed.light[at(1.7)] > 0.3)

  const timed = watch(circuit('single', 'choke', 'T8-4-0-0', 'st5').run(), 4)
  assert.equal(timed.clicks, 1, 'an electronic starter strikes once')
  assert.ok(timed.light.slice(0, at(1.6)).every((v) => v === 0) && timed.light[at(2.2)] > 0.4)
  assert.equal(Math.max(...timed.starter), 0)

  const rapid = circuit('reflector', 'rapid', 'T12-4-0-0')
  put(rapid.f, 'T12-4-0-0')
  const r = watch(rapid.run(), 3)
  assert.ok(r.light[at(0.15)] > 0 && r.light[at(0.15)] < 0.05, 'rapid start shows a faint end glow first')
  assert.ok(r.fill.slice(at(0.4), at(0.9)).some((v) => v > 0.25 && v < 1) && r.light[at(1.5)] > 0.4)

  const cold = watch(circuit('single', 'choke', 'T8-4-0-0', 'st0').run(), 8, 3)
  const smooth = watch(circuit('single', 'choke', 'T8-4-0-0', 'st0').run(), 8, 3, true)
  assert.ok(
    smooth.light.every((v, i) => i === 0 || v >= smooth.light[i - 1] - 1e-9),
    'reduced flashing only ever fades up',
  )
  assert.ok(Math.max(...smooth.starter) === 0 && cold.phases.has('glow'))
})

test('A worn-out tube blinks on a glow starter and is shut down by protected gear', () => {
  const plain = circuit('single', 'choke', 'T8-4-0-0', 'st0')
  plain.lamp.age = 0.95
  const blink = watch(plain.run(), 40)
  let edges = 0
  for (let i = 1; i < blink.light.length; i++) if (blink.light[i] > 0.2 !== blink.light[i - 1] > 0.2) edges++
  assert.ok(edges >= 8 && !blink.phases.has('lockout'), `${edges} transitions`)

  const safe = circuit('single', 'choke', 'T8-4-0-0', 'st3')
  safe.lamp.age = 0.95
  const stopped = watch(safe.run(), 60)
  assert.equal(stopped.sim.phase, 'lockout')
  assert.equal(stopped.light[stopped.light.length - 1], 0)

  const electronic = circuit('single', 'ei', 'T8-4-0-0')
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
