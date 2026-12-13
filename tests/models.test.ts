/*
 * Every catalogue part must produce visible geometry.
 *
 * The inventory draws each part with a live 3D `<Viewer>`; there are no photographic thumbnails to
 * fall back on, so a model builder that returns an empty group is a blank tile with a real name on
 * it. That is exactly what happened to the branded hardware: `hardware()` switched on `p.sku`
 * looking for cases called 'socket' and 'block', but the BJB and Vossloh-Schwabe holders carry their
 * own SKUs and only set `style`. They matched nothing and drew nothing.
 *
 * This walks the whole catalogue rather than a sample, because the failure mode is "one SKU was
 * added and not given a model", which a sample will always miss.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'

// three's texture and canvas helpers want a DOM. Only canvas creation is actually exercised.
const noop = { style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {} }
const make = (tag: string) => (tag === 'canvas' ? createCanvas(8, 8) : { ...noop })
const g = globalThis as Record<string, unknown>
g.document ??= {
  createElement: make,
  createElementNS: (_ns: string, tag: string) => make(tag),
  addEventListener() {},
  removeEventListener() {},
}
g.self ??= globalThis
g.Image ??= class {
  set src(_value: string) {}
  addEventListener() {}
  removeEventListener() {}
}

const { catalog, part } = await import('../src/game/catalog.ts')
const { model } = await import('../src/engine/models.ts')

const meshes = (node: { traverse: (fn: (o: { isMesh?: boolean }) => void) => void }) => {
  let n = 0
  node.traverse((o) => {
    if (o.isMesh) n++
  })
  return n
}

test('every catalogue part builds geometry', () => {
  const blank: string[] = []
  for (const spec of catalog) {
    const built = model(part(spec.sku), 'assembled', true)
    if (meshes(built) === 0) blank.push(`${spec.sku} (${spec.kind}/${spec.style})`)
  }
  assert.deepEqual(blank, [], `these parts render nothing: ${blank.join(', ')}`)
})

test('hardware is modelled by style, not by SKU', () => {
  // The specific regression: branded holders set `style` and a unique SKU.
  const branded = catalog.filter((s) => s.kind === 'hardware' && !['bracket', 'socket', 'base', 'block', 'reflect', 'cover'].includes(s.sku))
  assert.ok(branded.length > 0, 'expected branded hardware in the catalogue')
  for (const spec of branded) {
    assert.ok(meshes(model(part(spec.sku), 'assembled', true)) > 0, `${spec.sku} (style ${spec.style}) draws nothing`)
  }
})

test('an unknown style still draws something rather than nothing', () => {
  // The default branch is what turns a future catalogue addition into a visible placeholder
  // instead of an invisible hole.
  const built = model(part('socket'), 'assembled', true)
  assert.ok(meshes(built) > 0)
})
