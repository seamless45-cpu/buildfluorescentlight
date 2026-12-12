import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Session } from './game/session'
import { Viewport } from './engine/viewport'
import { Hud } from './ui/Hud'
import { Inventory } from './ui/Inventory'
import { Inspect } from './ui/Inspect'
import { Circuits, Dimmer } from './ui/Circuits'
import { Help, Settings, Worlds } from './ui/Settings'
import './panels.css'

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [game] = useState(() => new Session())
  const [error, setError] = useState(false)
  useSyncExternalStore(game.sub, game.snapshot)
  useEffect(() => {
    let viewport: Viewport | undefined
    const id = requestAnimationFrame(() => {
      try {
        viewport = new Viewport(canvas.current!, game)
      } catch (err) {
        console.error(err)
        setError(true)
      }
    })
    return () => {
      cancelAnimationFrame(id)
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
      {!game.ready && !error && !game.saves.length && game.w.template === 'shop' && (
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
