/*
 * Saved worlds are untrusted input.
 *
 * Every one of these cases used to reach `solve()` or the model builder, both of which read
 * `specs[sku].kind` directly, and throw "Cannot read properties of undefined (reading 'kind')"
 * inside the Session constructor — the app could not start at all, so the player could not even
 * reach the menu to load a different world. `sanitizeWorld` exists so a damaged save costs its
 * damaged parts and nothing more.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeWorld, createWorld, type World } from '../src/game/world.ts'
import { specs, catalog } from '../src/game/catalog.ts'
import { solve } from '../src/game/power.ts'

/** The tube every branded line resolves to; a real part, so a kept object actually solves. */
const tube = catalog.find((s) => s.kind === 'tube')!.sku

const world = (objects: any[], extra: Partial<World> = {}): World =>
  ({
    id: 'w',
    name: 'Workshop',
    template: 'workshop',
    objects,
    stash: [],
    links: [],
    player: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
    day: true,
    held: null,
    updated: 1,
    ...extra,
  }) as World

test('a fresh world is already valid and survives untouched', () => {
  const fresh = createWorld()
  const { world: fixed, dropped } = sanitizeWorld(fresh)
  assert.equal(dropped, 0)
  assert.equal(fixed.objects.length, fresh.objects.length)
  // The real proof: it still solves.
  solve(fixed)
})

test('an object naming a retired SKU is dropped rather than crashing solve', () => {
  const { world: fixed, dropped } = sanitizeWorld(
    world([{ id: 'o1', sku: 'NOT-A-REAL-SKU', p: [0, 1, 0], q: [0, 0, 0, 1], parts: [], channels: [], level: 0, age: 0 }]),
  )
  assert.equal(fixed.objects.length, 0)
  assert.equal(dropped, 1)
  assert.doesNotThrow(() => solve(fixed))
})

test('a bad part fitted inside a good fixture is dropped, the fixture stays', () => {
  const { world: fixed, dropped } = sanitizeWorld(
    world([
      {
        id: 'f1',
        sku: tube,
        p: [0, 1, 0],
        q: [0, 0, 0, 1],
        channels: [0],
        level: 0,
        age: 0,
        parts: [{ id: 'p1', sku: 'GONE', p: [0, 0, 0], q: [0, 0, 0, 1], parts: [], channels: [], level: 0, age: 0 }],
      },
    ]),
  )
  assert.equal(fixed.objects.length, 1)
  assert.equal(fixed.objects[0].parts.length, 0)
  assert.equal(dropped, 1)
  assert.doesNotThrow(() => solve(fixed))
})

test('missing fields are filled in rather than trusted', () => {
  const { world: fixed } = sanitizeWorld(world([{ sku: tube } as any]))
  const o = fixed.objects[0]
  assert.deepEqual(o.p, [0, 0, 0])
  assert.deepEqual(o.q, [0, 0, 0, 1])
  assert.ok(Array.isArray(o.channels))
  assert.equal(o.level, 0)
  assert.equal(o.age, 0)
  assert.ok(o.id, 'a part with no id gets one')
  assert.ok(Array.isArray(o.parts))
  assert.doesNotThrow(() => solve(fixed))
})

test('links to objects that no longer exist are dropped', () => {
  const { world: fixed, dropped } = sanitizeWorld(
    world([{ id: 'o1', sku: tube, p: [0, 0, 0], q: [0, 0, 0, 1], parts: [], channels: [0], level: 0, age: 0 }], {
      links: [
        { id: 'l1', sku: 'wire', a: 'o1', b: 'ghost', ac: 0, bc: 0, points: [] },
        { id: 'l2', sku: 'not-a-wire', a: 'o1', b: 'o1', ac: 0, bc: 0, points: [] },
      ],
    }),
  )
  assert.equal(fixed.links.length, 0)
  assert.equal(dropped, 2)
  assert.doesNotThrow(() => solve(fixed))
})

test('a non-array objects field does not throw', () => {
  const broken = { ...world([]), objects: 'garbage' } as unknown as World
  assert.doesNotThrow(() => sanitizeWorld(broken))
})

test('every kept object names a SKU the catalogue actually has', () => {
  const { world: fixed } = sanitizeWorld(
    world([
      { id: 'a', sku: 'GONE-1', parts: [] },
      { id: 'b', sku: tube, parts: [] },
      { id: 'c', sku: 'GONE-2', parts: [] },
    ] as any),
  )
  for (const o of fixed.objects) assert.ok(specs[o.sku], `${o.sku} should exist in the catalogue`)
  assert.equal(fixed.objects.length, 1)
})
