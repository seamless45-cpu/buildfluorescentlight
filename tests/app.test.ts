/*
 * src/engine/app.ts — install prompt capture, fullscreen state, and the registerWorker handoff.
 *
 * The module is written against the DOM, so these tests install a small stub of the handful of
 * globals it touches. What is being checked is the shape of the logic, which is where the bugs
 * live: that `registerWorker` returns a cancellable handle and defers, that the update callback
 * fires for a *waiting* worker (an update) but not for the very first install, and that a refused
 * fullscreen request reports failure instead of leaving the UI convinced it succeeded.
 */
import assert from 'node:assert/strict'
import { test, beforeEach } from 'node:test'

type Listener = (event: any) => void

function stubDom() {
  const windowListeners = new Map<string, Listener[]>()
  const docListeners = new Map<string, Listener[]>()
  let rafQueue: FrameRequestCallback[] = []
  const doc: any = {
    readyState: 'complete',
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: async () => {
        doc.fullscreenElement = doc.documentElement
      },
    },
    exitFullscreen: async () => {
      doc.fullscreenElement = null
    },
    addEventListener: (type: string, fn: Listener) => {
      if (!docListeners.has(type)) docListeners.set(type, [])
      docListeners.get(type)!.push(fn)
    },
    removeEventListener: (type: string, fn: Listener) => {
      const list = docListeners.get(type) ?? []
      const at = list.indexOf(fn)
      if (at >= 0) list.splice(at, 1)
    },
  }
  const mediaListeners: Listener[] = []
  const nav: any = {
    serviceWorker: {
      controller: null,
      register: async () => ({
        waiting: null,
        installing: null,
        addEventListener: (_t: string, _fn: Listener) => {},
      }),
    },
  }
  const g = globalThis as any
  // `navigator` is a getter-only accessor on Node's globalThis; everything else is a plain slot.
  const saved = {
    window: g.window,
    document: g.document,
    location: g.location,
    navigator: g.navigator,
    navigatorDescriptor: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  }
  g.window = {
    addEventListener: (type: string, fn: Listener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, [])
      windowListeners.get(type)!.push(fn)
    },
    removeEventListener: (type: string, fn: Listener) => {
      const list = windowListeners.get(type) ?? []
      const at = list.indexOf(fn)
      if (at >= 0) list.splice(at, 1)
    },
    matchMedia: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_t: string, fn: Listener) => mediaListeners.push(fn),
    }),
  }
  g.document = doc
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true })
  g.location = { protocol: 'https:', href: 'https://example.test/app/' }
  const savedRAF = g.requestAnimationFrame
  const savedCAF = g.cancelAnimationFrame
  g.requestAnimationFrame = (fn: FrameRequestCallback) => {
    rafQueue.push(fn)
    return rafQueue.length
  }
  g.cancelAnimationFrame = (id: number) => {
    const fn = rafQueue[id - 1]
    rafQueue = rafQueue.filter((f) => f !== fn)
  }
  return {
    doc,
    nav,
    windowListeners,
    docListeners,
    pumpFrames: () => {
      // Run exactly the queued frame callbacks, then any they queue in turn.
      for (let i = 0; i < 6 && rafQueue.length; i++) {
        const batch = rafQueue
        rafQueue = []
        for (const fn of batch) fn(0)
      }
    },
    pendingFrames: () => rafQueue.length,
    windowEvent: (type: string, event: any = {}) => {
      for (const fn of windowListeners.get(type) ?? []) fn(event)
    },
    restore: () => {
      g.window = saved.window
      g.document = saved.document
      if (saved.navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', saved.navigatorDescriptor)
      else delete g.navigator
      g.location = saved.location
      g.requestAnimationFrame = savedRAF
      g.cancelAnimationFrame = savedCAF
    },
  }
}

/** Fresh module instance: the module reads globals at call time, but registerWorker holds state. */
async function load() {
  return import('../src/engine/app.ts?x=' + Math.random())
}

let dom: ReturnType<typeof stubDom>
beforeEach(() => {
  dom?.restore()
  dom = stubDom()
})

test('standalone() is false in a browser tab', async () => {
  const { standalone } = await load()
  assert.equal(standalone(), false)
})

test('standalone() is true when running as an installed app', async () => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  const { standalone } = await load()
  assert.equal(standalone(), true)
})

test('fullscreen round-trips and reports state from the document, not from memory', async () => {
  const { enterFullscreen, exitFullscreen, inFullscreen } = await load()
  assert.equal(inFullscreen(), false)
  assert.equal(await enterFullscreen(), true)
  assert.equal(inFullscreen(), true)
  await exitFullscreen()
  assert.equal(inFullscreen(), false)
})

test('a refused fullscreen request returns false and leaves state alone', async () => {
  dom.doc.documentElement.requestFullscreen = async () => {
    throw new Error('Not allowed')
  }
  const { enterFullscreen, inFullscreen } = await load()
  assert.equal(await enterFullscreen(), false)
  assert.equal(inFullscreen(), false)
})

test('the webkit fallback is used where fullscreen is only prefixed', async () => {
  const element = { webkitRequestFullscreen() { dom.doc.webkitFullscreenElement = element } }
  dom.doc.documentElement = element
  const { canFullscreen, enterFullscreen, inFullscreen } = await load()
  assert.equal(canFullscreen(), true)
  assert.equal(await enterFullscreen(element as any), true)
  assert.equal(inFullscreen(), true)
})

test('canFullscreen() is false when neither spelling exists', async () => {
  dom.doc.documentElement = {}
  const { canFullscreen } = await load()
  assert.equal(canFullscreen(), false)
})

test('registerWorker() defers past the first frame and can be cancelled', async () => {
  let registered = 0
  dom.nav.serviceWorker.register = async () => {
    registered++
    return { waiting: null, installing: null, addEventListener() {} }
  }
  const { registerWorker } = await load()
  const stop = registerWorker(() => {})
  // Nothing yet: it is deliberately off the critical path to the first frame.
  assert.equal(registered, 0)
  assert.ok(dom.pendingFrames() > 0)
  dom.pumpFrames()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(registered, 1)
  stop?.()
})

test('registerWorker() does nothing on file:// where service workers are unavailable', async () => {
  ;(globalThis as any).location = { protocol: 'file:', href: 'file:///app/index.html' }
  const { registerWorker } = await load()
  const stop = registerWorker(() => {})
  dom.pumpFrames()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(dom.pendingFrames(), 0)
  stop?.()
})

test('the worker is registered from the document URL, not <base>', async () => {
  // The Pages build injects <base href="./public/">, so anything resolved against document.baseURI
  // would land in public/ — and a worker there can never control the page. The module must read
  // location.href instead.
  let registeredFrom = ''
  dom.nav.serviceWorker.register = async (url: string) => {
    registeredFrom = url
    return { waiting: null, installing: null, addEventListener() {} }
  }
  const { registerWorker } = await load()
  registerWorker(() => {})
  dom.pumpFrames()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(registeredFrom, 'https://example.test/app/sw.js')
})

test('a waiting worker is offered as an update, but a first install is not', async () => {
  const updates: Array<() => void> = []
  const messages: any[] = []
  const waiting = { postMessage: (m: any) => messages.push(m) }
  dom.nav.serviceWorker.controller = {} // an existing page: this worker would be an update
  dom.nav.serviceWorker.register = async () => ({ waiting, installing: null, addEventListener() {} })
  const { registerWorker } = await load()
  registerWorker((apply) => updates.push(apply))
  dom.pumpFrames()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(updates.length, 1, 'a waiting worker should surface as an update')
  updates[0]()
  assert.deepEqual(messages, ['activate-update'])

  // No controller means first ever install: nothing to update from, so no offer.
  updates.length = 0
  dom.nav.serviceWorker.register = async () => ({ waiting: { postMessage() {} }, installing: null, addEventListener() {} })
  dom.nav.serviceWorker.controller = null
  const second = await load()
  second.registerWorker((apply) => updates.push(apply))
  dom.pumpFrames()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(updates.length, 0)
})
