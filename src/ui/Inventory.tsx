import { useMemo, useState } from 'react'
import { Backpack, Check, Eye, Hand, Search, Trash2, X } from 'lucide-react'
import {
  catalog,
  detail,
  fit,
  groups,
  isBallast,
  isInsert,
  part,
  profiles,
  rated,
  specs,
  type Kind,
  type Part,
  type Tube,
} from '../game/catalog'
import { condition } from '../game/power'
import type { Session } from '../game/session'
import { Empty, Panel, icons } from './Panel'
import { Viewer } from './Viewer'

export function Inventory({ game: g }: { game: Session }) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState<Tube | ''>(''),
    [ft, setFt] = useState(0)
  const fixture = g.target?.object && specs[g.target.object.sku].kind === 'fixture' ? g.target.object : null
  const [match, setMatch] = useState(false)
  const [deleting, del] = useState<string | null>(null)
  const category = g.category,
    stored = category === 'stash'
  const search = query.trim().toLowerCase()
  const models = useMemo(() => {
    const items = stored
      ? g.w.stash.slice().reverse()
      : catalog
          .filter((s) => search || s.kind === category)
          .flatMap((s) => {
            /*
             * A compact is filtered by what it *is*, never by a linear gauge or a length in feet:
             * it has neither, so asking for "T8, 4 ft" must not silently drop every PLC and
             * circline out of the shop. A compact survives the length filter and is excluded only
             * when the player has explicitly asked for a linear size.
             */
            if (s.compact) return ft ? [] : [s]
            if (s.kind === 'tube' && ((type && s.tube !== type) || (ft && s.ft !== ft))) return []
            if (isBallast(s) || s.kind === 'fixture') {
              // Compact gear and housings have no size row either, so pass them through whole.
              if (s.compact) return ft ? [] : [s]
              const profile = match && fixture && isBallast(s) ? specs[fixture.sku] : s
              const t = type || profile.tube!,
                size = ft || profile.ft!
              if (!profiles[t]?.[size]) return []
              return [rated(s, t, size)]
            }
            return [s]
          })
          // Branded lamps first, so a shelf of tubes reads as the makers' ranges rather than
          // starting with the unbranded reference line.
          .sort((a, b) => Number(!!b.brand) - Number(!!a.brand) || (a.brand ? a.make.localeCompare(b.make) : 0))
          .map((s) => part(s.sku))
    return items.filter((e) => {
      const s = specs[e.sku]
      // "Fits target" shows what can physically go in. Ratings are not a filter: mismatches are
      // the point of the stress test, and they are reported when the part is installed.
      if (match && fixture && (!isInsert(s) || fit(fixture, s).error)) return false
      return (
        !search ||
        `${s.name} ${s.make} ${s.model} ${s.style} ${s.start || ''} ${s.phosphor || ''} ${groups[s.kind]} ${detail(s)} ${s.dim ? 'dimmable' : ''} ${s.watts || ''}w ${s.ft || ''}ft`
          .toLowerCase()
          .includes(search)
      )
    })
  }, [search, category, stored, type, ft, g.w.stash, g.revision, match, fixture])
  function choose(kind: Kind | 'stash') {
    setQuery('')
    setType('')
    setFt(0)
    g.category = kind
    g.notify()
    if (!['electronic', 'magnetic', 'tube', 'glow', 'safety', 'starter', 'hardware'].includes(kind)) setMatch(false)
  }
  function remove(e: Part) {
    if (deleting !== e.id) {
      del(e.id)
      return
    }
    g.mark()
    g.w.stash = g.w.stash.filter((p) => p !== e)
    g.w.links = g.w.links.filter((l) => l.a !== e.id && l.b !== e.id)
    del(null)
    g.changed()
  }
  const labels = { ...groups, stash: 'Stored items' }
  const lengths = !search && ['tube', 'fixture', 'electronic', 'magnetic'].includes(category)
  return (
    <Panel
      game={g}
      title="Inventory"
      icon={Backpack}
      className="inventory-panel"
      actions={
        <label className="search">
          <Search />
          <input
            placeholder="Search components"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      }
    >
      <div className="inventory-main">
        <nav className="categories scroll" aria-label="Component categories">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
            const Icon = icons[key]
            return (
              <button key={key} className={category === key ? 'chosen' : ''} onClick={() => choose(key)}>
                <Icon />
                {labels[key]}
                {key === 'stash' && <small>{g.w.stash.length}</small>}
              </button>
            )
          })}
        </nav>
        <div className="inventory-content">
          {g.comparison && (
            <div className="notice">
              <span>
                Compare with <b>{specs[g.comparison.sku].name}</b>. Inspect a second part.
              </span>
              <button
                onClick={() => {
                  g.comparison = null
                  g.notify()
                }}
              >
                <X />
              </button>
            </div>
          )}
          <div className="inv-toolbar">
            <h3>
              {search ? 'Results' : labels[category]} <small>{models.length}</small>
            </h3>
            {lengths && (
              <>
                <select
                  aria-label="Tube profile"
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value as Tube)
                    if (ft === 8 && e.target.value === 'T5') setFt(0)
                  }}
                >
                  <option value="">{category === 'tube' ? 'All types' : 'Profile'}</option>
                  {Object.keys(profiles).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <select aria-label="Length" value={ft} onChange={(e) => setFt(Number(e.target.value))}>
                  <option value={0}>{category === 'tube' ? 'All lengths' : 'Length'}</option>
                  {[2, 4, 5, 8].map((n) => (
                    <option disabled={type === 'T5' && n === 8} key={n} value={n}>
                      {n} ft
                    </option>
                  ))}
                </select>
              </>
            )}
            {fixture && category !== 'fixture' && (
              <button
                className={'btn compact ' + (match ? 'affirm' : '')}
                onClick={() => {
                  setMatch(!match)
                  setFt(0)
                  setType('')
                }}
              >
                {match && <Check />} Fits target
              </button>
            )}
          </div>
          <div className="scroll inventory-scroller" key={category + ft + type + match + search}>
            <div className="inv-grid">
              {models.map((e) => {
                const s = specs[e.sku],
                  look = () => g.inspect(e, stored ? 'stash' : 'catalog')
                return (
                  <div className="product" key={stored ? e.id : e.sku}>
                    <button className="product-main" onClick={look} title={`Inspect ${s.name}`}>
                      <Viewer object={e} small className="thumb" />
                      <strong>{e.name || s.name}</strong>
                      {s.brand && <span className="maker">{s.make} · {s.brand.code}</span>}
                      <span>{detail(s)}</span>
                      {s.phosphor && (
                        <span className="coating">
                          <i style={{ background: s.color }} />
                          {s.phosphor}
                        </span>
                      )}
                      {stored && (
                        <span>
                          {condition(e)}
                          {e.parts.length ? ' / ' + e.parts.length + ' parts' : ''}
                        </span>
                      )}
                    </button>
                    <div className="product-actions">
                      <button onClick={look} title="Inspect" aria-label={`Inspect ${s.name}`}>
                        <Eye />
                      </button>
                      {stored && (
                        <button
                          className={deleting === e.id ? 'destructive' : ''}
                          onClick={() => remove(e)}
                          title="Discard"
                        >
                          <Trash2 />
                          {deleting === e.id ? '?' : ''}
                        </button>
                      )}
                      <button onClick={() => g.equip(e)}>
                        <Hand /> Pick up
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
            {!models.length && (
              <Empty>
                {stored && !search
                  ? 'Stow items with Q to keep them here.'
                  : match
                    ? 'No matching parts. Turn off Fits target to browse all.'
                    : 'No matching components.'}
              </Empty>
            )}
          </div>
        </div>
      </div>
    </Panel>
  )
}
