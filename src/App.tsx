import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Session } from './game/session'
import { Viewport } from './engine/viewport'
import { Hud } from './ui/Hud'
import { Inventory } from './ui/Inventory'
import { Inspect } from './ui/Inspect'
import { Circuits, Dimmer } from './ui/Circuits'
import { Help, Settings, Worlds } from './ui/Settings'
import { Boot } from './ui/Boot'
import './panels.css'

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [game] = useState(() => new Session())
  const [error, setError] = useState(false)
  useSyncExternalStore(game.sub, game.snapshot)
  useEffect(() => {
    let viewport: Viewport | undefined
    // The viewport is built two frames in, not one. Building it in the first callback ran *before*
    // the browser had painted anything: the constructor compiles shaders, so the boot screen was
    // still waiting to be shown while the main thread was already busy, and a cold start looked
    // like a blank page for ten seconds. The double frame guarantees the panel (and the still
    // behind it) are on screen first, so the wait happens behind the boot screen as intended.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        try {
          viewport = new Viewport(canvas.current!, game)
        } catch (err) {
          console.error(err)
          setError(true)
        }
      })
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
      viewport?.dispose()
    }
  }, [game])
  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#101519] text-white select-none">
      <canvas
        className="absolute inset-0 h-full w-full touch-none outline-none"
        ref={canvas}
        tabIndex={0}
        aria-label="Interactive 3D lighting workshop"
      />
      {/* A return visit to a saved world loads straight in; a new room gets the boot sequence.
          The screen is left mounted to decide for itself when to go: unmounting it the moment
          `ready` flips would cut its fade-out off at the first frame, which is the one frame it
          exists to cover. A failed graphics context is an error, not a boot screen that hangs. */}
      {!error && !game.saves.length && <Boot game={game} />}
      {/* The still behind the boot panel: by the time the panel fades it is already decoded, so the
          hand-over is a cut between two pictures rather than a blank frame. */}
      {!error && !game.saves.length && !game.ready && (
        <img
          className="absolute inset-0 h-full w-full object-cover pointer-events-none"
          aria-hidden="true"
          alt=""
          fetchPriority="high"
          src="./workshop-start.webp"
        />
      )}
      <Hud game={game} />
      {game.panel === 'inventory' && <Inventory game={game} />}
      {game.panel === 'inspect' && <Inspect game={game} />}
      {game.panel === 'settings' && <Settings game={game} />}
      {game.panel === 'worlds' && <Worlds game={game} />}
      {game.panel === 'help' && <Help game={game} />}
      {game.panel === 'circuits' && <Circuits game={game} />}
      {game.panel === 'controls' && <Dimmer game={game} />}
      {error && (
        <div role="alert" className="absolute inset-0 grid place-items-center p-8 bg-[#15191a] text-center">
          A WebGL 2 graphics context is required. Enable hardware acceleration and reload.
        </div>
      )}
    </main>
  )
}
