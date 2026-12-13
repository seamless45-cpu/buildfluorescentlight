import { useState } from 'react'
import {
  Cable,
  CircleDot,
  CircuitBoard,
  Locate,
  Move3d,
  Plus,
  Power,
  Route,
  Scan,
  Trash2,
  TriangleAlert,
  Unplug,
  X,
  Zap,
} from 'lucide-react'
import { isNode, part, specs, uid, type Part } from '../game/catalog'
import type { Link } from '../game/world'
import type { Session } from '../game/session'
import { Empty, icons, Panel, Range } from './Panel'

const label = (e: Part) => e.name || `${specs[e.sku].name} / ${e.id.slice(0, 3).toUpperCase()}`
function locate(g: Session, e: Part) {
  const p = g.w.player,
    dx = e.p[0] - p.x,
    dz = e.p[2] - p.z
  p.yaw = Math.atan2(-dx, -dz)
  p.pitch = Math.atan2(e.p[1] - p.y - 1.63, Math.hypot(dx, dz))
  g.show(null)
  g.say(label(e))
}
function status(g: Session, e: Part) {
  const c = g.circuit,
    s = specs[e.sku]
  if (e.fault) return 'Fault'
  if (!c.linked.has(e.id)) return c.faults.get(e.id) || 'Not connected'
  if (s.kind === 'power') return e.channels[0] ? 'Online' : 'Off'
  if (!c.feeds.has(e.id)) return c.faults.get(e.id) || 'No power'
  if (s.kind === 'dimmer') return `${Math.round((e.channels.length > 1 ? e.channels[0] : e.level) * 100)}%`
  if (s.kind === 'switch') return e.channels.some(Boolean) ? 'On' : 'Off'
  if (s.kind === 'fixture') return c.faults.get(e.id) || 'Lit'
  return 'Connected'
}
export function Dimmer({ game: g }: { game: Session }) {
  const e = g.operated!
  return (
    <div
      className="overlay transparent"
      onPointerDown={(ev) => {
        if (ev.currentTarget === ev.target) g.show(null)
      }}
    >
      <div className="dimmer-control hud-glass">
        <div className="flex items-center gap-2 mb-4">
          <Zap size={18} className="brand-ink" />
          <strong>{label(e)}</strong>
          <div className="grow" />
          <button aria-label="Close" className="icon-button" onClick={() => g.show(null)}>
            <X />
          </button>
        </div>
        {e.channels.map((ch, i) => (
          <Range
            key={i}
            name={e.channels.length > 1 ? 'Group ' + (i + 1) : 'Brightness'}
            value={e.channels.length > 1 ? ch : e.level}
            onInput={(x) => {
              g.opChannel = i
              g.brightness(x)
            }}
          />
        ))}
        <p className="text-xs mt-4 text-white/65">
          {!g.circuit.linked.has(e.id)
            ? 'No cable connected.'
            : !g.circuit.feeds.has(e.id)
              ? 'No power to this control.'
              : 'Only dimmable electronic ballasts respond.'}
        </p>
      </div>
    </div>
  )
}

type Tab = 'Components' | 'Routes' | 'Diagnostics'
function LinkDetails({ game: g, l, nodes }: { game: Session; l: Link; nodes: Part[] }) {
  const wire = specs[l.sku].kind === 'wire'
  const [from, setFrom] = useState(l.a ? l.a + ':' + l.ac : ''),
    [to, setTo] = useState(l.b ? l.b + ':' + l.bc : '')
  const options = nodes.flatMap((e) =>
    e.channels.map((_, i) => (
      <option key={e.id + i} value={`${e.id}:${i}`}>
        {label(e)}
        {e.channels.length > 1 ? ' / Group ' + (i + 1) : ''}
      </option>
    )),
  )
  const [a, ac] = from.split(':'),
    [b, bc] = to.split(':')
  const connected = g.w.links.includes(l)
  const valid = a && b && a !== b && nodes.some((e) => e.id === a) && nodes.some((e) => e.id === b)
  const link = () => {
    if (!valid) return
    g.mark()
    Object.assign(l, { a, ac: Number(ac), b, bc: Number(bc) })
    if (!connected) g.w.links.push(l)
    g.selectedLink = undefined
    g.connect()
    g.changed()
    g.say('Connection saved')
  }
  return (
    <div className="circuit-info scroll">
      <div className="section-title">
        <Cable />
        <h3>{connected ? specs[l.sku].name : 'New cable'}</h3>
      </div>
      {wire && (
        <>
          <label className="field">
            From
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Select component</option>
              {options}
            </select>
          </label>
          <label className="field">
            To
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select component</option>
              {options}
            </select>
          </label>
          <div className="button-wrap">
            <button onClick={link} disabled={!valid} className="btn affirm">
              <Unplug /> {connected ? 'Update' : 'Connect'}
            </button>
            {!connected && (
              <button
                disabled={!from}
                className="btn"
                onClick={() =>
                  g.startRoute(
                    nodes.find((e) => e.id === a)!,
                    Number(ac),
                  )
                }
              >
                <Route />
                Route by hand
              </button>
            )}
          </div>
        </>
      )}
      {connected && (
        <>
          <div className="section-title mt-6">
            <h4>Path anchors</h4>
            <div className="grow" />
            {l.a && l.b && (
              <button className="btn compact" onClick={() => g.addMiddle(l)}>
                <Plus />
                Anchor
              </button>
            )}
          </div>
          {l.points.map((p, i) => (
            <div className="anchor-row" key={i}>
              <span>
                {i + 1}. &nbsp; {p.map((v) => v.toFixed(2)).join(' / ')}
              </span>
              <button className="icon-button" title="Move point" onClick={() => g.movePoint(l, i)}>
                <Move3d />
              </button>
              <button
                className="icon-button"
                title="Remove point"
                disabled={l.points.length + Number(!!l.a) + Number(!!l.b) < 3}
                onClick={() => {
                  g.mark()
                  l.points.splice(i, 1)
                  l.ties?.splice(i, 1)
                  g.changed()
                }}
              >
                <X />
              </button>
            </div>
          ))}
          {!l.points.length && <p>Direct route between components.</p>}
          <div className="button-wrap mt-5">
            <button className="btn" onClick={() => g.reroute(l)}>
              <Route /> Reroute
            </button>
            {wire && (
              <button className="btn" onClick={() => g.setFault(l)}>
                {l.fault ? 'Clear fault' : 'Simulate fault'}
              </button>
            )}
            <button className="btn destructive" onClick={() => g.removeLink(l)}>
              <Trash2 />
              Remove
            </button>
          </div>
        </>
      )}
      {!connected && (
        <p className="mt-5">
          Choose two endpoints for a direct route or start from the first component and place cable anchors in the
          world.
        </p>
      )}
    </div>
  )
}
export function Circuits({ game: g }: { game: Session }) {
  const w = g.w,
    nodes = w.objects.filter((p) => isNode(specs[p.sku]))
  const [tab, setTab] = useState<Tab>(g.selectedLink ? 'Routes' : 'Components')
  const [selection, setSelection] = useState(g.target?.object?.id)
  const next = (e: Part) => {
    g.selectedLink = undefined
    setSelection(e.id)
    g.notify()
  }
  const hasIssue = (e: Part) => g.circuit.faults.has(e.id) || !g.circuit.linked.has(e.id) || !g.circuit.feeds.has(e.id)
  const list = tab === 'Diagnostics' ? nodes.filter(hasIssue) : nodes
  const e = list.find((o) => o.id === selection) || list[0]
  const ends = (id?: string) => {
    const p = nodes.find((o) => o.id === id)
    return p ? label(p) : id ? 'Uninstalled' : 'Anchor'
  }
  const links = tab === 'Diagnostics' ? w.links.filter((l) => l.fault) : w.links
  const chooseLink = (l: Link) => {
    g.selectedLink = l
    setTab('Routes')
    g.notify()
  }
  const l = g.selectedLink || (tab === 'Routes' ? links[0] : null)
  const newLink = (e?: Part) => chooseLink({ id: uid(), sku: 'cable', a: e?.id, points: [], ac: 0, bc: 0 })
  return (
    <Panel
      game={g}
      title="Circuits"
      icon={CircuitBoard}
      className="circuits-panel"
      actions={
        <button onClick={() => g.cycle()} className="btn compact">
          <Power />
          Test lights
        </button>
      }
    >
      <div className="inv-toolbar">
        <div className="tabs">
          {(['Components', 'Routes', 'Diagnostics'] as const).map((t) => (
            <button
              key={t}
              className={t === tab ? 'chosen' : ''}
              onClick={() => {
                g.selectedLink = undefined
                setTab(t)
                g.notify()
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="grow" />
        <button className="btn compact affirm" onClick={() => newLink()}>
          <Plus />
          <span>Connect</span>
        </button>
      </div>
      <div className="circuit-body">
        <div className="node-list scroll">
          {tab !== 'Routes' &&
            list.map((o) => {
              const Icon = icons[specs[o.sku].kind]
              return (
                <button className={e === o && !l ? 'chosen' : ''} key={o.id} onClick={() => next(o)}>
                  <Icon />
                  <span>{label(o)}</span>
                  <small className={hasIssue(o) ? 'warn' : 'ok'}>{status(g, o)}</small>
                </button>
              )
            })}
          {tab !== 'Components' &&
            links.map((line) => (
              <button key={line.id} className={line === l ? 'chosen' : ''} onClick={() => chooseLink(line)}>
                <Cable />
                <span>
                  {ends(line.a)} to {ends(line.b)}
                </span>
                <small className={line.fault ? 'warn' : g.circuit.live.has(line.id) ? 'ok' : ''}>
                  {line.fault ? 'Fault' : g.circuit.live.has(line.id) ? 'Live' : specs[line.sku].name}
                </small>
              </button>
            ))}
          {tab === 'Diagnostics' && !list.length && !links.length && <Empty>No issues detected.</Empty>}
          {tab === 'Routes' && !links.length && <Empty>No cables yet. Use slot 7 or Connect.</Empty>}
          {tab === 'Components' && !list.length && <Empty>Install a fixture or a power source first.</Empty>}
        </div>
        {l ? (
          <LinkDetails key={l.id} game={g} l={l} nodes={nodes} />
        ) : e && tab !== 'Routes' ? (
          <div className="circuit-info scroll" key={e.id}>
            <div className="section-title">
              <CircleDot className={hasIssue(e) ? 'warn' : 'ok'} />
              <h3>{status(g, e)}</h3>
            </div>
            <label className="field">
              Component or group name
              <input
                aria-label="Component name"
                maxLength={32}
                placeholder={label(e)}
                defaultValue={e.name}
                onChange={(ev) => {
                  e.name = ev.target.value
                  g.queueSave()
                  g.notify()
                }}
              />
            </label>
            {g.circuit.runs.get(e.id)?.map((r, i) => (
              <div key={i} className={'status ' + (r.issue ? 'warn' : 'ok')}>
                Lamp {i + 1}: {r.issue || `Running at ${Math.round(r.drive * 100)}%`}
              </div>
            ))}
            <div className="button-wrap mt-4">
              <button className="btn" onClick={() => g.inspect(e, 'world')}>
                <Scan /> Inspect
              </button>
              <button className="btn" onClick={() => locate(g, e)}>
                <Locate /> Locate
              </button>
              <button className="btn" onClick={() => g.setFault(e)}>
                <TriangleAlert /> {e.fault ? 'Clear fault' : 'Simulate fault'}
              </button>
            </div>
            <h4 className="mt-6">Connections</h4>
            {w.links
              .filter((l) => l.a === e.id || l.b === e.id)
              .map((l) => (
                <button className="link-row" key={l.id} onClick={() => chooseLink(l)}>
                  <Cable /> {ends(l.a === e.id ? l.b : l.a)}
                  {e.channels.length > 1 ? ' / Group ' + (1 + (l.a === e.id ? l.ac : l.bc)) : ''}
                </button>
              ))}
            <div className="button-wrap mt-4">
              <button className="btn" onClick={() => newLink(e)}>
                <Plus />
                Connect
              </button>
              <button onClick={() => g.startRoute(e)} className="btn">
                <Route />
                Route cable
              </button>
            </div>
          </div>
        ) : (
          <Empty>Select an installed component or route.</Empty>
        )}
      </div>
      <footer className="panel-foot">
        <span className="caption">
          Virtual connections only. Use a junction or switch to branch to multiple lights.
        </span>
        <div className="grow" />
        <button className="btn compact" onClick={() => g.equip(part('power'))}>
          <Zap />
          Pick up source
        </button>
      </footer>
    </Panel>
  )
}
