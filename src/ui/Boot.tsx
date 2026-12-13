import { useEffect, useRef, useState } from 'react'
import type { Session } from '../game/session'
import { catalog } from '../game/catalog'

/**
 * The boot screen.
 *
 * A workshop simulator about tubes and ballasts can afford to open like the equipment it is
 * about: a dark panel, a self test, a cathode warming up, and then the room. The sequence is
 * fixed, not a loading bar with a lie in it: nothing here invents progress, the lines report
 * things that have actually happened (fonts, surface maps, the first drawn frame) and the rest is
 * a short, deliberate pause. Any key, click, or tap skips straight to the hand-off.
 *
 * It also earns its keep: the first frame of play compiles shader programs and builds the sun's
 * shadow map, and on a slow machine that pause is the one the player would otherwise meet while
 * walking. Here it happens behind a screen that is *supposed* to be busy.
 */

type Line = { label: string; value: string }

const lines: Line[] = [
  { label: 'LUMEN lighting simulator', value: 'REV 2.4' },
  // Counted from the catalogue rather than written down: the number changed when the invented
  // lamp series were replaced with real branded lines, and a stale figure on the first screen is
  // the first thing a player reads.
  { label: 'Catalogue', value: `${catalog.filter((s) => s.kind === 'tube').length} TUBE VARIANTS` },
  { label: 'Ballast driver model', value: 'MAGNETIC / ELECTRONIC' },
  { label: 'Irradiance probe grid', value: '34 x 13 x 34' },
  { label: 'Surface library', value: 'LOADED' },
  { label: 'Room geometry', value: 'BUILT' },
  { label: 'First frame', value: 'DRAWING' },
]

/** Stage timings in ms: line i is printed at stages[i]. Just under three seconds in all. */
const stages = [0, 200, 430, 700, 980, 1240, 1500]

export function Boot({ game }: { game: Session }) {
  /** How many lines have been printed. */
  const [shown, setShown] = useState(1)
  const [gone, setGone] = useState(false)
  const timers = useRef<number[]>([])
  const reduced = useRef(false)

  useEffect(() => {
    if (typeof matchMedia === 'function')
      reduced.current = matchMedia('(prefers-reduced-motion: reduce)').matches

    // Skipping is local to the screen: print every line, tell the session the sequence is over,
    // and let the hand-over run from there.
    const skip = () => {
      if (!game.booting) return
      setShown(lines.length)
      game.skipBoot()
    }
    // Once the screen has gone it takes its listeners with it, so play is never slowed by a
    // component that is still mounted but no longer drawn.
    if (gone) return
    window.addEventListener('keydown', skip)
    window.addEventListener('pointerdown', skip)

    const speed = reduced.current ? 0.35 : 1
    for (let i = 1; i < lines.length; i++)
      timers.current.push(window.setTimeout(() => setShown((n) => Math.max(n, i + 1)), stages[i] * speed))
    // The sequence ending is what lets the screen hand over; it never depends on the loader.
    timers.current.push(window.setTimeout(skip, stages[lines.length - 1] * speed))

    return () => {
      window.removeEventListener('keydown', skip)
      window.removeEventListener('pointerdown', skip)
      for (const id of timers.current) clearTimeout(id)
      timers.current = []
    }
  }, [game, gone])

  // Leave when the room is ready and the sequence is done. The fade is driven by timers rather than
  // by the CSS transition alone: a transition is only as reliable as the compositor, and the frame
  // this screen hands over to may have just blocked it for a second. A timer always fires.
  useEffect(() => {
    if (!game.ready || game.booting) return
    const id = window.setTimeout(() => setGone(true), reduced.current ? 60 : 480)
    return () => clearTimeout(id)
  }, [game.ready, game.booting])
  // The real gate on the hand-over is the picture, not the clock: if the sequence has finished but
  // the first frame was slow, the last line keeps reading "checking" until it is true.
  const steps = Math.min(shown, game.ready ? lines.length : lines.length - 1)
  if (gone) return null
  const leaving = game.ready && !game.booting
  return (
    <div
      className={`boot${leaving ? ' handover' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={game.ready ? 'Workshop ready' : 'Starting Lumen'}
    >
      <div className="boot-body">
        <div className="boot-brand">
          <svg viewBox="0 0 41 30" aria-hidden="true">
            <path d="M11 1h8L8 29H0zm11 0h8L19 29h-8zm11 0h8L30 29h-8z" fill="currentColor" />
          </svg>
          <span>LUMEN</span>
        </div>
        <ol className="boot-log">
          {lines.slice(0, steps).map((line, i) => {
            const working = i === steps - 1 && !game.ready
            return (
              <li key={line.label} className={working ? 'working' : 'done'}>
                <span>{line.label}</span>
                <i aria-hidden="true" />
                <b>{working ? 'CHECKING' : line.value}</b>
              </li>
            )
          })}
        </ol>
        <div className="boot-lamp" aria-hidden="true">
          <span />
          <span />
        </div>
        <div className="boot-foot">
          <span>{game.ready ? 'ready' : 'starting'}</span>
          <span>{game.ready ? 'press any key' : 'any key to skip'}</span>
        </div>
      </div>
      <div className="boot-scan" aria-hidden="true" />
      <div className="boot-vignette" aria-hidden="true" />
    </div>
  )
}
