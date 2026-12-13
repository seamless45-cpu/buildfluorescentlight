import { useRef, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowUpFromLine,
  Backpack,
  Box,
  ChevronDown,
  CircuitBoard,
  Eye,
  Footprints,
  Hand,
  HelpCircle,
  Layers3,
  Magnet,
  MapPin,
  Minus,
  Moon,
  Mouse,
  Move3d,
  MoveUpRight,
  Plus,
  RotateCw,
  Save,
  Scan,
  Settings2,
  Settings,
  Sun,
  Undo2,
  Unplug,
  Warehouse,
  X,
  Zap,
} from 'lucide-react'
import { ballastAt, bySlot, detail, fit, isBuilding, isRoute, judge, shortcuts, specs, starterAt, title } from '../game/catalog'
import { isControl, isPhysical, Session } from '../game/session'
import { Viewer } from './Viewer'

type Props = { game: Session }
function Joystick({ game }: Props) {
  const knob = useRef<HTMLSpanElement>(null),
    id = useRef<number | null>(null)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return
    const r = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - r.x - r.width / 2,
      y = e.clientY - r.y - r.height / 2
    const max = r.width * 0.297,
      scale = Math.max(max, Math.hypot(x, y))
    game.joystick = [x / scale, y / scale]
    knob.current!.style.transform = `translate(${(x / scale) * max}px,${(y / scale) * max}px)`
  }
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (id.current !== e.pointerId) return
    id.current = null
    knob.current!.style.transform = 'translate(0,0)'
    game.joystick = [0, 0]
  }
  return (
    <div
      className="joystick"
      role="group"
      aria-label="Movement joystick"
      title="Drag to move or use WASD"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        id.current = e.pointerId
        move(e)
      }}
      onPointerMove={move}
      onPointerUp={release}
      onLostPointerCapture={release}
      onPointerCancel={release}
    >
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="direction" style={{ transform: `rotate(${i * 90}deg)` }} />
      ))}
      <span ref={knob} className="thumbstick" />
    </div>
  )
}
function Carry({ game: g }: Props) {
  const e = g.held,
    s = g.spec
  if (!e || !s || g.positioning || g.route || g.editPoint) return null
  const tube = e.sku === shortcuts[0],
    small = ['starter', 'glow', 'safety', 'hardware', 'mount'].includes(s.kind)
  const big = s.kind === 'fixture' || s.kind === 'tube' || isBuilding(s)
  return (
    <div className={`carry ${tube ? 'tube' : ''} ${g.w.day ? '' : 'night'}`} key={e.id} id="carry" aria-hidden="true">
      <div className="carry-motion">
        {tube ? (
          <img src="./carry.webp" alt="" />
        ) : (
          <>
            <img className="palm" src="./palm.webp" alt="" />
            <Viewer className={'in-hand ' + (small ? 'mini' : big ? 'big' : '')} object={e} carry />
          </>
        )}
      </div>
    </div>
  )
}

function Action({
  name,
  code,
  icon,
  doIt,
  accent = false,
}: {
  name: string
  code: string
  icon: ReactNode
  doIt: () => void
  accent?: boolean
}) {
  return (
    <button aria-label={name} onClick={doIt} className={'context-action ' + (accent ? 'active' : '')}>
      <span>{name}</span>
      <kbd>{code === 'LMB' ? <Mouse size={17} /> : code}</kbd>
      <i>{icon}</i>
    </button>
  )
}
function Actions({ game: g }: Props) {
  const target = g.target?.object,
    control = target && isControl(target),
    route = g.spec && isRoute(g.spec)
  const use = g.canFit
    ? 'Install'
    : g.positioning
      ? 'Mount'
      : route
        ? 'Route'
        : control
          ? 'Operate'
          : g.spec
            ? 'Position'
            : target
              ? 'Interact'
              : 'Inventory'
  const pick = () => g.grab(target, target?.open ? g.target?.piece : undefined)
  if (g.route || g.editPoint)
    return (
      <div className="actions">
        <Action name={g.editPoint ? 'Set point' : 'Anchor'} code="E" icon={<MapPin />} doIt={() => g.primary()} />
        {!!g.route && <Action name="Finish" code="Enter" icon={<Unplug />} doIt={() => g.finish()} />}
        <Action name="Cancel" code="Q" icon={<X />} doIt={() => g.store()} />
      </div>
    )
  return (
    <div className="actions">
      <Action
        name={use}
        code="LMB"
        icon={g.positioning || g.canFit ? <MoveUpRight /> : control ? <Zap /> : <Hand />}
        doIt={() => g.primary()}
        accent={g.canFit || g.positioning}
      />
      {g.spec && !route ? (
        <Action name="Rotate" code="R" icon={<RotateCw />} doIt={() => g.rotate()} />
      ) : !g.spec && target ? (
        <Action name="Pick up" code="G" icon={<Hand />} doIt={pick} />
      ) : null}
      {!g.positioning && (g.spec || target) && (
        <Action name="Inspect" code="F" icon={<Scan />} doIt={() => g.inspect()} />
      )}
      {g.spec && (
        <Action
          name={g.positioning ? 'Cancel' : 'Stow'}
          code="Q"
          icon={g.positioning ? <X /> : <Backpack />}
          doIt={() => g.store()}
        />
      )}
    </div>
  )
}
function Precision({ game: g }: Props) {
  const { tool: t } = g
  return (
    <section className="precision hud-glass" aria-label="Placement controls">
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => {
            t.free = !t.free
            g.notify()
          }}
          title="V: Toggle free placement"
        >
          {t.free ? <Move3d /> : <Layers3 />}
          {t.free ? 'Free' : 'Surface'}
        </button>
        <button
          onClick={() => {
            t.snap = !t.snap
            g.notify()
          }}
          className={t.snap ? 'toggled' : ''}
          title="T: 5 cm grid"
        >
          <Magnet />
          Snap
        </button>
        <button
          onClick={() => {
            t.fine = !t.fine
            g.notify()
          }}
          className={t.fine ? 'toggled' : ''}
          title="B: 1 mm increments"
        >
          <Settings2 />
          Fine
        </button>
      </div>
      <div className="precise-row">
        {['X', 'Y', 'Z'].map((v, i) => (
          <button key={v} onClick={() => g.rotate(i)} title={`Rotate around ${v}`}>
            <RotateCw />
            {v} {t.spin[i]}&deg;
          </button>
        ))}
      </div>
      <div className="precise-row">
        {['Across', 'Height', 'Depth'].map((v, i) => (
          <div key={v} className="flex-1 text-center">
            <span>{v}</span>
            <div className="flex items-center justify-between">
              <button aria-label={`Decrease ${v}`} onClick={() => g.nudge(i, -1)}>
                <Minus />
              </button>
              <span>{Math.round((i === 2 && t.free ? t.distance : t.offset[i]) * 1000)}</span>
              <button aria-label={`Increase ${v}`} onClick={() => g.nudge(i, 1)}>
                <Plus />
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1 text-center text-[10px] text-white/60">Offsets in mm. Scroll to adjust depth.</p>
    </section>
  )
}
function Aim({ game: g }: Props) {
  const h = g.target,
    o = h?.object,
    s = o && specs[o.sku],
    held = g.spec
  let hint = ''
  if (g.editPoint) hint = 'Select a new route point'
  else if (g.route)
    hint =
      (h && isPhysical(h) && held?.kind === 'wire' ? 'Connect to ' + s?.name : 'Add anchor') +
      ' / ' +
      g.route.points.length +
      ' placed'
  else if (h && isPhysical(h) && held && isRoute(held)) hint = 'Start at ' + s?.name
  else if (g.canFit && o && held) {
    // A part that goes in but does not suit the fixture is flagged as a mismatch, not refused.
    const check = fit(o, held)
    const verdict = check.error
      ? undefined
      : judge(
          specs[o.sku],
          ballastAt(o, check.slot) ? specs[ballastAt(o, check.slot)!.sku] : undefined,
          bySlot(o, 'tube', check.slot) ? specs[bySlot(o, 'tube', check.slot)!.sku] : undefined,
          starterAt(o, check.slot) ? specs[starterAt(o, check.slot)!.sku] : undefined,
        )
    hint = check.error || (verdict && verdict.fit !== 'good' ? `Mismatch / ${verdict.why}` : `Fit into ${s!.name}`)
  }
  else if (o && s && !g.positioning && isControl(o))
    hint = `${s.name} / ${s.kind === 'dimmer' ? Math.round(o.level * 100) + '%' : o.channels[h!.channel] ? 'On' : 'Off'}`
  else if (!held && s && !isBuilding(s)) hint = s.name
  else if (!held && h?.link) hint = 'Manage ' + specs[h.link.sku].name
  return (
    <div className="aim">
      <svg
        width="23"
        height="23"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      >
        <path d="M12 2v5m0 10v5M2 12h5m10 0h5" />
        <circle cx="12" cy="12" r=".9" stroke="none" fill="currentColor" />
      </svg>
      {hint && <span className="aim-hint">{hint}</span>}
    </div>
  )
}
function Belt({ game: g }: Props) {
  const current = g.spec
  return (
    <div className="belt">
      {current && (
        <div className="belt-title" key={current.sku}>
          <span>{title(current)}</span>
          <small>
            {detail(current)
              .split('  /  ')
              .map((v) => (
                <span key={v}>{v}</span>
              ))}
          </small>
        </div>
      )}
      <div className="belt-slots">
        {shortcuts.map((id, i) => {
          const s = specs[id],
            selected = current?.sku === id
          return (
            <button
              key={id}
              className={'slot ' + (selected ? 'selected' : '')}
              onClick={() => (selected ? g.store() : g.equip(id))}
              aria-pressed={selected}
              aria-label={s.name}
              title={`${i + 1}   ${s.name} (${detail(s)})`}
            >
              <span>{i + 1}</span>
              <img alt="" src={`./items/${i}.webp`} draggable={false} />
            </button>
          )
        })}
        <button
          className="slot inventory-key"
          aria-label="Inventory"
          title="Inventory (Tab)"
          onClick={() => g.show('inventory')}
        >
          <Backpack strokeWidth={1.65} />
          <small>Tab</small>
        </button>
      </div>
    </div>
  )
}
function Top({ game: g }: Props) {
  return (
    <header className="top-bar">
      <div className="identity">
        <div className="wordmark" aria-label="Lumen">
          <svg viewBox="0 0 41 30" aria-hidden="true">
            <path d="M11 1h8L8 29H0zm11 0h8L19 29h-8zm11 0h8L30 29h-8z" fill="currentColor" />
          </svg>
          LUMEN
        </div>
        <span className="divider" />
        <button title="Worlds and saved games" className="world-name" onClick={() => g.show('worlds')}>
          <Warehouse />
          <span>{g.w.name}</span>
          <ChevronDown size={15} />
        </button>
      </div>
      <nav className="hud-nav" aria-label="Simulator tools">
        <div className="hud-glass split-buttons">
          <button aria-label="Toggle day and night" onClick={() => g.toggleTime()} title="Toggle day and night (N)">
            {g.w.day ? <Sun /> : <Moon />}
            <span>{g.w.day ? 'Day' : 'Night'}</span>
          </button>
          <span className="divider" />
          <button aria-label="Circuits" title="Circuits and diagnostics (P)" onClick={() => g.show('circuits')}>
            <CircuitBoard />
            <span>Circuits</span>
          </button>
        </div>
        <div className="hud-glass tool-buttons">
          <button onClick={() => g.save(true)} aria-label="Save world" title="Save world">
            <Save />
          </button>
          <button onClick={() => g.show('settings')} aria-label="Settings" title="Settings">
            <Settings />
          </button>
          <button onClick={() => g.show('help')} aria-label="Controls and help" title="Controls and help (H)">
            <HelpCircle />
          </button>
        </div>
      </nav>
    </header>
  )
}
export function Hud({ game: g }: Props) {
  return (
    <>
      <Carry game={g} />
      <div className="shade" />
      {!g.panel && (
        <div className="hud">
          <Top game={g} />
          <Aim game={g} />
          {g.positioning && <Precision game={g} />}
          {g.settings.joystick && <Joystick game={g} />}
          <div className="touch-tools">
            <button
              title="Jump"
              onClick={() => {
                g.jump = true
              }}
            >
              <ArrowUpFromLine />
            </button>
            <button
              title="Crouch"
              className={g.crouch ? 'toggled' : ''}
              onClick={() => {
                g.crouch = !g.crouch
                g.notify()
              }}
            >
              <Box />
            </button>
            <button
              title="Run"
              className={g.running ? 'toggled' : ''}
              onClick={() => {
                g.running = !g.running
                g.notify()
              }}
            >
              <Footprints />
            </button>
            <button
              title="Zoom"
              className={g.zoom ? 'toggled' : ''}
              onClick={() => {
                g.zoom = !g.zoom
                g.notify()
              }}
            >
              <Eye />
            </button>
          </div>
          {g.route && g.route.points.length > 0 && (
            <button className="route-undo hud-glass" onClick={() => g.undo()}>
              <Undo2 /> Undo anchor
            </button>
          )}
          <Belt game={g} />
          <Actions game={g} />
        </div>
      )}
      {g.toast && (
        <div role="status" className="toast" key={g.toast}>
          {g.toast}
        </div>
      )}
      {/* A waiting build is offered, not forced: reloading under a half-wired circuit is worse
          than running last week's code for another minute. */}
      {g.updateReady && (
        <div className="update-offer hud-glass" role="status">
          <span>A new build is ready.</span>
          <button className="btn affirm" onClick={() => g.applyUpdate?.()}>
            Reload
          </button>
          <button
            className="btn quiet"
            aria-label="Dismiss"
            onClick={() => {
              g.updateReady = false
              g.notify()
            }}
          >
            <X />
          </button>
        </div>
      )}
    </>
  )
}
