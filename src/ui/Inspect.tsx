import { useState } from 'react'
import {
  ArrowLeft,
  Backpack,
  Check,
  ChevronRight,
  Eye,
  GitCompare,
  Hand,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  Unplug,
} from 'lucide-react'
import {
  groups,
  isBallast,
  isBuilding,
  isNode,
  isStarter,
  length,
  part,
  specs,
  tubeDiam,
  compacts,
  CFL_DIAM,
  usesStarter,
  type Part,
  type Spec,
  type Vec,
} from '../game/catalog'
import { condition } from '../game/power'
import { isControl, type Session } from '../game/session'
import type { View } from '../engine/electrics'
import { Panel, Range } from './Panel'
import { Viewer } from './Viewer'

export function info(s: Spec, object: Part) {
  const entries: Record<string, string> = { Type: groups[s.kind], Manufacturer: s.make, Model: s.model }
  if (isBallast(s) || isStarter(s) || s.kind === 'power') entries['Rated voltage'] = '220-240 V'
  if (s.kind === 'fixture') {
    entries['Housing'] = (s.cover ? 'Enclosed' : 'Open') + ' / ' + Math.round(s.width! * 1000) + ' mm wide'
    entries['Format'] = s.ft + ' ft'
    entries['Lamp bays'] = `${s.lamps} x ${s.tube}, ${s.watts} W`
    entries['Tubes fitted'] = `${object.parts.filter((p) => specs[p.sku].kind === 'tube').length} / ${s.lamps}`
  } else if (isBallast(s)) {
    entries['Lamp rating'] = `${s.lamps} x ${s.watts} W`
    entries['Compatibility'] = `${s.tube} / ${s.ft} ft`
    entries['Starting method'] = s.start!
    entries['Operation'] = s.kind === 'magnetic' ? '50/60 Hz choke' : 'High frequency'
    entries['Starter'] = usesStarter(s) ? 'Required' : 'Not used'
    entries['Dimming'] = s.dim ? 'Continuous' : 'Fixed output'
  } else if (isStarter(s)) {
    entries['Lamp rating'] = s.minW + ' to ' + s.watts + ' W'
    entries['Compatibility'] = 'Magnetic preheat'
    entries['Ignition'] =
      s.kind === 'starter' ? 'Solid state' : s.kind === 'safety' ? 'Protected glow' : 'Glow discharge'
  } else if (s.kind === 'tube' && s.compact) {
    /*
     * A compact is described by its cap and its developed arc, not by a length in feet — it has
     * neither. The developed length is the interesting figure to a fitter, because it is what
     * decides the arc voltage, and it is far longer than the lamp looks.
     */
    const c = compacts[s.compact]
    entries['Lamp'] = `${c.name} (${c.shape === 'circline' ? 'ring' : 'compact'})`
    entries['Cap'] = s.cap ?? c.cap
    entries['Arc current'] = `${Math.round((s.current ?? 0) * 1000)} mA`
    entries['Developed arc'] = `${Math.round(c.tubeLen * 1000)} mm`
    entries['Envelope'] = `${Math.round(c.size * 1000)} mm`
    entries['Tube'] = `${Math.round(CFL_DIAM * 1000)} mm glass`
    entries['Color'] = s.tint!
    entries['Phosphor'] = s.phosphor!
    entries['Color rendering'] = 'CRI 82'
    if (s.lineage?.hours) entries['Rated life'] = `${Math.round(s.lineage.hours / 1000)} kh`
  } else if (s.kind === 'tube') {
    entries['Lamp'] = `${s.tube} / ${s.watts} W`
    if (s.brand) {
      // The maker's engineering signature, in the words the simulator actually uses.
      entries['Design'] = s.brand.note
      entries['Arc current'] = `${Math.round((s.current ?? 0) * 1000)} mA`
      entries['Rated life'] = `${Math.round(((s.phosphor === 'Triphosphor' ? 22000 : 10000) * s.brand.life) / 1000)} kh`
    }
    entries['Length'] = `${s.ft} ft (${Math.round(length(s) * 1000)} mm)`
    entries['Diameter'] = (tubeDiam[s.tube!] * 1000).toFixed(1) + ' mm'
    entries['Color'] = s.tint!
    entries['Phosphor'] = s.phosphor!
    entries['Color rendering'] =
      s.phosphor === 'Specialty' ? 'Decorative' : s.phosphor === 'Triphosphor' ? 'CRI 85' : 'CRI 62'
  } else if (s.width) entries['Diameter'] = Math.round(s.width * 1000) + ' mm'
  else if (s.kind === 'switch' || s.kind === 'dimmer') {
    entries['Groups'] = String(s.channels)
    entries['Control'] = s.kind === 'dimmer' ? 'Dimmable ballasts' : 'On / off'
  }
  if (!isBuilding(s)) entries.Condition = condition(object)
  return entries
}
function Size({ e, onChange }: { e: Part; onChange: () => void }) {
  const size = e.size || specs[e.sku].size!
  return (
    <div className="size-fields">
      {['Width', 'Height', 'Depth'].map((key, i) => (
        <label key={key}>
          {key} (m)
          <input
            type="number"
            min={0.01}
            max={40}
            step={0.05}
            defaultValue={size[i]}
            onBlur={(ev) => {
              const v = Math.min(40, Math.max(0.01, Number(ev.target.value) || size[i]))
              ev.target.value = String(v)
              if (v !== size[i]) {
                e.size = size.slice() as Vec
                e.size[i] = v
                onChange()
              }
            }}
          />
        </label>
      ))}
    </div>
  )
}
function InspectionSlot({ game: g, e, compare = false }: { game: Session; e: Part; compare?: boolean }) {
  const s = specs[e.sku]
  const [mode, setMode] = useState<View>('assembled'),
    [zoom, setZoom] = useState(1),
    [reset, redraw] = useState(0)
  const set = (value: number) => setZoom(Math.max(0.55, Math.min(value, 24)))
  const root = !compare && g.owner
  const choose = (p: Part) => {
    if (!compare) g.inspect(p, g.inspectedFrom, e)
  }
  const states: View[] = s.internal
    ? [
        'assembled',
        'open',
        ...(s.kind === 'fixture' || s.kind === 'tube' || isBallast(s) || isStarter(s) ? ['exploded' as const] : []),
      ]
    : ['assembled']
  const world = g.inspectedFrom === 'world',
    eInGame = g.inspectedFrom !== 'catalog'
  const data = info(s, e)
  const runs = g.circuit.runs.get(e.id)
  const editable = !compare && eInGame && (isBallast(s) || isStarter(s) || s.kind === 'tube')
  return (
    <section className="inspect-slot">
      <div className="studio">
        <div className="studio-actions">
          {states.length > 1 && (
            <div className="tabs">
              {states.map((v) => (
                <button
                  key={v}
                  className={mode === v ? 'chosen' : ''}
                  onClick={() => {
                    setMode(v)
                    set(1)
                  }}
                >
                  {v === 'assembled'
                    ? 'Assembled'
                    : v === 'exploded'
                      ? 'Exploded'
                      : s.kind === 'fixture'
                        ? 'Open'
                        : 'Internals'}
                </button>
              ))}
            </div>
          )}
        </div>
        <Viewer
          object={e}
          mode={mode}
          zoom={zoom}
          key={e.id + mode + reset}
          className="inspection-view"
          onZoom={set}
          onPick={!compare ? choose : undefined}
        />
        <div className="studio-footer">
          <span>
            Drag to rotate <i /> Shift + drag to pan
          </span>
          <div className="tabs">
            <button onClick={() => set(zoom / 1.35)} title="Zoom out">
              <Minus />
            </button>
            <button
              onClick={() => {
                set(1)
                redraw(reset + 1)
              }}
              title="Reset view"
            >
              <RotateCcw />
            </button>
            <button title="Zoom in" onClick={() => set(zoom * 1.35)}>
              <Plus />
            </button>
          </div>
        </div>
      </div>
      <aside className="inspection-data scroll">
        {root && (
          <button onClick={() => g.inspect(root, g.inspectedFrom)} className="back-link">
            <ArrowLeft /> {specs[root.sku].name}
          </button>
        )}
        <h3>{e.name || s.name}</h3>
        {runs &&
          runs.map((r, i) => {
            // A lamp that fits but does not suit its gear still runs: show the mismatch, not just
            // the output percentage, so the stress test has something to read.
            const warn = !!r.issue || (r.fit && r.fit !== 'good')
            return (
              <div className={'status ' + (warn ? 'warn' : 'ok')} key={i}>
                Lamp {i + 1}: {r.issue || r.why || `${Math.round(r.drive * 100)}% output`}
              </div>
            )
          })}
        <dl>
          {Object.entries(data).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {isBuilding(s) && !compare && (
          <Size
            e={e}
            onChange={() => {
              redraw(reset + 1)
              g.changed()
            }}
          />
        )}
        {editable && (
          <div className="flex flex-col gap-4 my-5">
            <Range
              name="Simulated wear"
              value={e.age}
              onInput={(v) => {
                e.age = v
                g.changed()
              }}
            />
            <button className="btn" onClick={() => g.setFault(e)}>
              {e.fault ? 'Clear fault' : 'Simulate fault'}
            </button>
          </div>
        )}
        {e.parts.length > 0 && !compare && (
          <div className="components">
            <h4>Components</h4>
            {e.parts
              .slice()
              .sort((a, b) => Number(specs[a.sku].kind === 'hardware') - Number(specs[b.sku].kind === 'hardware'))
              .map((p) => (
                <button key={p.id} onClick={() => choose(p)}>
                  <span>
                    {specs[p.sku].name} {e.parts.filter((k) => k.sku === p.sku).length > 1 ? (p.slot || 0) + 1 : ''}
                  </span>
                  {condition(p) !== 'Good' && <small>{condition(p)}</small>}
                  <ChevronRight />
                </button>
              ))}
          </div>
        )}
        {!compare && world && isControl(e) && (
          <button
            className="btn w-full mt-4"
            onClick={() => {
              g.show(null)
              g.operate({ object: e, n: [0, 0, 1], p: e.p, distance: 0, channel: 0 })
            }}
          >
            Operate {s.kind === 'power' ? 'source' : s.kind}
          </button>
        )}
        {!compare && world && isNode(s) && (
          <button className="btn w-full mt-2" onClick={() => g.startRoute(e)}>
            <Unplug /> Start cable here
          </button>
        )}
        {!compare && world && s.internal && !root && (
          <button
            className="btn w-full mt-2"
            onClick={() => {
              g.toggleCase(e)
              g.show(null)
            }}
          >
            <Eye />
            {e.open ? 'Close housing' : 'Open in world'}
          </button>
        )}
      </aside>
    </section>
  )
}
export function Inspect({ game: g }: { game: Session }) {
  const e = g.focus!,
    compare = g.comparison && g.comparison.id !== e.id ? g.comparison : null
  const world = g.inspectedFrom === 'world',
    carried = g.inspectedFrom === 'carried',
    s = specs[e.sku]
  const pick = () => {
    if (world) g.grab(g.owner || e, g.owner ? e : undefined)
    else if (g.owner && g.inspectedFrom === 'catalog') g.equip(part(e.sku))
    else if (g.owner) g.splitHeldPart(g.owner, e, true)
    else if (carried) g.show(null)
    else g.equip(e)
  }
  const store = () => {
    if (world) g.dismantle(g.owner || e, g.owner ? e : undefined)
    else if (g.owner) g.splitHeldPart(g.owner, e, false)
    else {
      g.show(null)
      g.store()
    }
  }
  return (
    <Panel
      game={g}
      title={compare ? 'Compare parts' : 'Inspection'}
      icon={Scan}
      className={'inspect-panel' + (compare ? ' compare' : '')}
      back={g.prev ? () => g.cancel() : undefined}
    >
      <div className="inspections">
        {compare && <InspectionSlot key={compare.id} game={g} e={compare} compare />}
        <InspectionSlot key={e.id} game={g} e={e} />
      </div>
      <footer className="panel-foot">
        <button
          className="btn quiet"
          onClick={() => {
            if (g.comparison) {
              g.comparison = null
              g.notify()
              return
            }
            g.comparison = e
            g.category = s.kind
            g.show('inventory')
          }}
        >
          <GitCompare />
          {g.comparison ? 'Clear comparison' : 'Compare'}
        </button>
        <div className="grow" />
        {(world || carried) && (
          <button className="btn" onClick={store}>
            <Backpack />
            Store
          </button>
        )}
        <button className="btn affirm" onClick={pick}>
          {carried && !g.owner ? <Check /> : <Hand />}
          {carried && !g.owner ? 'Return' : (world || carried) && g.owner ? 'Remove part' : 'Pick up'}
        </button>
      </footer>
    </Panel>
  )
}
