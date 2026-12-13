/*
 * Exercises public/sw.js against a fake service-worker global scope.
 *
 * There is no browser in this sandbox, so the worker is run as a plain script with `self`, `caches`,
 * `fetch` and `Response` stubbed. That is enough to check the parts that are easy to get wrong:
 * which URLs get precached, whether a repeat asset fetch hits the cache, whether navigation falls
 * back to the cached shell when the network dies, and whether `skipWaiting` is only called on
 * request.
 */
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const ORIGIN = 'https://example.test/buildfluorescentlight/'
const source = readFileSync('public/sw.js', 'utf8')

function makeScope({ layout }) {
  const listeners = new Map()
  const cacheStore = new Map() // name -> Map(url -> Response)
  const network = new Map() // url -> status
  const log = { fetched: [], put: [], added: [] }
  let skipWaiting = 0

  // Pages layout: worker at the site root, assets under public/. Vite layout: worker at root
  // and assets also at the root.
  const files = new Set(
    layout === 'pages'
      ? [ORIGIN, ORIGIN + 'public/', ORIGIN + 'public/mark.svg', ORIGIN + 'public/manifest.webmanifest',
         ORIGIN + 'public/workshop-start.webp', ORIGIN + 'public/carry.webp', ORIGIN + 'public/palm.webp',
         ORIGIN + 'public/maps/floor.webp', ORIGIN + 'public/sounds/hum.wav']
      : [ORIGIN, ORIGIN + 'mark.svg', ORIGIN + 'manifest.webmanifest',
         ORIGIN + 'workshop-start.webp', ORIGIN + 'carry.webp', ORIGIN + 'palm.webp',
         ORIGIN + 'maps/floor.webp', ORIGIN + 'sounds/hum.wav'],
  )

  const Response_ = class {
    constructor(body, init = {}) {
      this.body = body
      this.status = init.status ?? 200
      this.ok = this.status >= 200 && this.status < 300
      this.type = init.type ?? 'basic'
    }
    clone() {
      return new Response_(this.body, { status: this.status, type: this.type })
    }
    static error() {
      return new Response_('', { status: 0, type: 'error' })
    }
  }

  const caches = {
    async open(name) {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map())
      const store = cacheStore.get(name)
      return {
        async add(request) {
          const url = typeof request === 'string' ? request : request.url
          log.added.push(url)
          if (!files.has(url)) throw new TypeError('no such file ' + url)
          store.set(url, new Response_('cached:' + url))
        },
        async put(request, response) {
          const url = typeof request === 'string' ? request : request.url
          log.put.push(url)
          store.set(url, response)
        },
        async match(request) {
          const url = typeof request === 'string' ? request : request.url
          return store.get(url)
        },
      }
    },
    async keys() {
      return [...cacheStore.keys()]
    },
    async delete(name) {
      return cacheStore.delete(name)
    },
  }

  const fetch_ = async (request, init) => {
    // A URL instance is a valid fetch argument; normalise it the way the platform would.
    const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url
    log.fetched.push([url, init?.method])
    // A HEAD probe is asking a file-existence question; answer it without polluting the log.
    if (init?.method === 'HEAD') return files.has(url) ? { ok: true } : { ok: false }
    if (network.get(url) === 'down') throw new TypeError('Failed to fetch')
    if (!files.has(url)) return new Response_('not found', { status: 404, type: 'basic' })
    return new Response_(layout + ':' + url, { type: 'basic' })
  }

  const self = {
    location: { href: ORIGIN + 'sw.js', origin: new URL(ORIGIN).origin },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    clients: { claim: async () => {} },
    skipWaiting() {
      skipWaiting += 1
    },
  }

  const context = {
    self,
    caches,
    fetch: fetch_,
    Response: Response_,
    Request: class {
      constructor(url, init = {}) {
        // The worker always constructs absolute URLs; copying through `new URL` here would be
        // wrong for the fake, which keys everything on the exact string it was given.
        this.url = url
        this.method = init.method ?? 'GET'
      }
    },
    URL,
    Promise,
    console,
  }
  vm.createContext(context)
  vm.runInContext(source, context)

  const dispatch = async (type, event) => {
    let waited
    const ev = { ...event, waitUntil: (p) => (waited = p) }
    for (const fn of listeners.get(type) ?? []) {
      const out = fn(ev)
      if (out) waited = out
    }
    if (waited) await waited
    return ev
  }
  return { dispatch, cacheStore, network, log, skip: () => skipWaiting, request: (url, mode = 'no-cors') => ({ url, method: 'GET', mode }), origin: ORIGIN }
}

const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

for (const layout of ['pages', 'vite']) {
  console.log(`\n--- ${layout} layout`)
  const scope = makeScope({ layout })

  // install + activate
  await scope.dispatch('install', {})
  await scope.dispatch('activate', {})

  const assetsDir = layout === 'pages' ? 'public/' : ''
  check(
    `${layout}: precaches the shell`,
    [...scope.cacheStore.values()].some((m) => m.has(scope.origin)),
    [...scope.cacheStore.keys()].join(','),
  )
  check(
    `${layout}: precaches the manifest and mark`,
    scope.log.added.includes(scope.origin + assetsDir + 'manifest.webmanifest') &&
      scope.log.added.includes(scope.origin + assetsDir + 'mark.svg'),
  )
  check(
    `${layout}: does not call skipWaiting on install`,
    scope.skip() === 0,
    `skipWaiting=${scope.skip()}`,
  )

  // an asset: network first time, cache second time
  const asset = scope.origin + assetsDir + 'sounds/hum.wav'
  let responded
  await scope.dispatch('fetch', {
    request: scope.request(asset),
    respondWith: (p) => (responded = p),
  })
  const first = await responded
  const fetchedOnce = scope.log.fetched.filter(([u]) => u === asset).length
  await scope.dispatch('fetch', {
    request: scope.request(asset),
    respondWith: (p) => (responded = p),
  })
  const second = await responded
  const fetchedTwice = scope.log.fetched.filter(([u]) => u === asset).length
  check(`${layout}: asset fetch populates cache`, first.ok && first.body.startsWith(layout), first.body)
  check(
    `${layout}: second asset fetch makes no network request`,
    fetchedTwice === fetchedOnce && second.body === first.body,
    `network hits=${fetchedTwice - fetchedOnce}`,
  )

  // offline navigation falls back to the shell
  scope.network.set(scope.origin, 'down')
  await scope.dispatch('fetch', {
    request: scope.request(scope.origin, 'navigate'),
    respondWith: (p) => (responded = p),
  })
  const offline = await responded
  check(`${layout}: offline navigation returns the cached shell`, offline.ok && offline.body.startsWith('cached:'), offline.body)

  // online navigation refreshes the shell copy
  scope.network.set(scope.origin, 'up')
  await scope.dispatch('fetch', {
    request: scope.request(scope.origin, 'navigate'),
    respondWith: (p) => (responded = p),
  })
  const online = await responded
  check(`${layout}: online navigation returns fresh HTML`, online.body.startsWith(layout), online.body)

  // skipWaiting only on request
  await scope.dispatch('message', { data: 'activate-update' })
  check(`${layout}: skipWaiting runs when the page asks`, scope.skip() === 1)
  await scope.dispatch('message', { data: 'something-else' })
  check(`${layout}: skipWaiting ignores other messages`, scope.skip() === 1)
}

// old caches are cleaned, other caches are not
{
  console.log('\n--- cache migration')
  const scope = makeScope({ layout: 'pages' })
  await scope.dispatch('install', {})
  // Seed two caches: one this worker owns from an older version, one it must not touch.
  scope.cacheStore.set('lumen-v0-shell', new Map())
  scope.cacheStore.set('someone-elses-cache', new Map())
  await scope.dispatch('activate', {})
  check('drops older lumen caches', !scope.cacheStore.has('lumen-v0-shell'))
  check('leaves foreign caches alone', scope.cacheStore.has('someone-elses-cache'))
}

const failed = checks.filter((c) => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
process.exit(failed.length ? 1 : 0)
