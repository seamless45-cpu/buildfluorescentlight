/**
 * Install, fullscreen and the app shell.
 *
 * Everything here is progressive: a browser that supports none of it keeps working exactly as
 * before, and nothing runs on the critical path to the first frame.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/**
 * Register the service worker and hand back a function that applies a waiting update.
 *
 * Registration is deferred until after the first frame: the worker's install step fetches the
 * shell and a handful of images, and doing that while the renderer is compiling shaders puts
 * two slow things on the same thread at the worst moment.
 */
export function registerWorker(onUpdate: (apply: () => void) => void) {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return
  const ready = () => {
    // Resolved against the document's own URL, not `document.baseURI`: the Pages build injects a
    // `<base href="./public/">`, and a worker served from public/ could only control public/.
    const worker = new URL('sw.js', location.href).href
    navigator.serviceWorker
      .register(worker, { scope: './' })
      .then((registration) => {
        // A worker that was already waiting when the page loaded.
        if (registration.waiting && navigator.serviceWorker.controller) {
          onUpdate(() => registration.waiting?.postMessage('activate-update'))
        }
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing
          if (!worker) return
          worker.addEventListener('statechange', () => {
            // `installed` with a controller already present means this is an update, not the first
            // install, and it is now waiting for permission to take over.
            if (worker.state === 'installed' && navigator.serviceWorker.controller)
              onUpdate(() => worker.postMessage('activate-update'))
          })
        })
      })
      .catch(() => {
        /* offline-only use is not an error worth surfacing */
      })
  }
  // `load` can fire before this module evaluates on a warm cache; rAF covers that case.
  let frame = 0
  const start = () => {
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(ready)
    })
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('load', start)
  }
}

/**
 * The fullscreen element, in the two spellings that matter.
 *
 * iOS shipped element fullscreen only on iPad; on iPhone the only thing that fills the display is
 * the installed web app itself. `available()` reports what this browser can actually do so the UI
 * can say "install to go fullscreen" instead of offering a button that does nothing.
 */
const doc = document as Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
const el = (element: HTMLElement) =>
  element as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void
  }

export const fullscreenElement = () => doc.fullscreenElement || doc.webkitFullscreenElement || null
export const inFullscreen = () => !!fullscreenElement()
export const canFullscreen = () =>
  typeof document !== 'undefined' &&
  (!!document.documentElement.requestFullscreen || 'webkitRequestFullscreen' in document.documentElement)

export async function enterFullscreen(target: HTMLElement = document.documentElement) {
  const element = el(target)
  const request = element.requestFullscreen?.bind(element) ?? element.webkitRequestFullscreen?.bind(element)
  if (!request) return false
  try {
    // The promise rejects if the gesture was not trusted; that is a normal refusal, not an error.
    await request()
    return true
  } catch {
    return false
  }
}

export async function exitFullscreen() {
  const exit = document.exitFullscreen?.bind(document) ?? doc.webkitExitFullscreen?.bind(doc)
  if (!exit) return
  try {
    await exit()
  } catch {
    /* already out of it */
  }
}

export const toggleFullscreen = (target?: HTMLElement) => (inFullscreen() ? exitFullscreen() : enterFullscreen(target))

/** True when the page is running as an installed app rather than a browser tab. */
export const standalone = () => {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches
}
