/*
 * Lumen's service worker.
 *
 * The app is published as one self-contained HTML file (see scripts/pages.mjs) plus the `public/`
 * folder: surface maps, sound samples, item sprites and the icons. That shapes the strategy:
 *
 *   - The shell is the one file that must be there, so it is fetched network-first and kept in a
 *     versioned cache. Network-first matters because the page is where the whole app lives: a
 *     cache-first shell would pin players to an old build until the cache expired, and the app
 *     ships often.
 *   - Everything under `maps/`, `sounds/` and `items/` is immutable for a given build, so it is
 *     cache-first after the first fetch. These are the files that make a cold start slow.
 *   - Navigations fall back to the cached shell when offline, so a flight or a dead hotspot gives
 *     the last build rather than the browser's dinosaur.
 *
 * A new worker never calls `skipWaiting()` on its own: taking over mid-session would swap the
 * cached shell under a running app. It waits for the page to ask, which the UI does when the
 * player accepts the update.
 */

/*
 * Where this worker lives decides every other URL it touches.
 *
 * The Pages build serves it from the site root, next to index.html, while the app's assets stay in
 * `public/`. Vite dev and `npm run preview` serve the same file from `public/` itself. Deriving the
 * paths from the worker's own location keeps one file correct in both layouts — and a worker's
 * default scope is its own directory, which is why the Pages copy has to live at the root.
 */
const BASE = new URL('./', self.location.href)
/** The app's asset folder, resolved once at install: `/public/` in the Pages layout, `./` under Vite. */
let ASSETS = new URL('./public/', BASE)
const asset = (path) => new URL(path.replace(/^\.?\//, ''), ASSETS).href

const VERSION = 'lumen-v1'
const SHELL = `${VERSION}-shell`
const ASSETS_CACHE = `${VERSION}-assets`

/**
 * The files a cold start needs before anything else can be drawn.
 *
 * Names, not URLs: `ASSETS` is not settled until the probe in `install` runs, so every path that
 * depends on it has to be resolved at that point rather than when this script is evaluated.
 */
const PRECACHE = ['manifest.webmanifest', 'mark.svg']
const PRECACHE_IMAGES = ['workshop-start.webp', 'carry.webp', 'palm.webp']

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // Vite serves `public/` at the site root, so the same file finds its assets in a different
      // place there. One probe settles it; both layouts answer quickly from the local server.
      for (const candidate of [new URL('./public/', BASE), BASE]) {
        try {
          const probe = await fetch(new URL('./mark.svg', candidate), { method: 'HEAD' })
          if (probe.ok) {
            ASSETS = candidate
            break
          }
        } catch {
          /* try the next layout */
        }
      }
      // `reload` defeats the HTTP cache: a stale shell from the CDN would otherwise be precached.
      const shell = await caches.open(SHELL)
      await shell.add(new Request(BASE.href, { cache: 'reload' })).catch(() => {})
      const shared = await caches.open(ASSETS_CACHE)
      await Promise.all(
        [...PRECACHE, ...PRECACHE_IMAGES].map((path) =>
          shared.add(new Request(asset(path), { cache: 'reload' })).catch(() => {}),
        ),
      )
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop caches from older versions. Anything this worker did not write is left alone.
      const names = await caches.keys()
      await Promise.all(
        names.filter((name) => name.startsWith('lumen-') && !name.startsWith(VERSION)).map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  // The page asks for this only when the player has accepted the update.
  if (event.data === 'activate-update') self.skipWaiting()
})

/** Immutable per build: the whole folder ships together, so the names never need hashing. */
const isAsset = (url) =>
  /\/(maps|sounds|items|icons)\//.test(url.pathname) || /\.(webp|png|wav|mp3|svg)$/.test(url.pathname)

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== BASE.origin) return

  // Navigations: the network's copy when there is one, the cached shell when there is not.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request)
          const cache = await caches.open(SHELL)
          cache.put(BASE.href, fresh.clone())
          return fresh
        } catch {
          const cache = await caches.open(SHELL)
          return (await cache.match(BASE.href)) || Response.error()
        }
      })(),
    )
    return
  }

  if (!isAsset(url)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSETS_CACHE)
      const hit = await cache.match(request)
      if (hit) return hit
      try {
        const fresh = await fetch(request)
        // Opaque and error responses are not worth keeping: they would poison the cache.
        if (fresh.ok && fresh.type === 'basic') cache.put(request, fresh.clone())
        return fresh
      } catch {
        return hit || Response.error()
      }
    })(),
  )
})
