import {
  X,
  ArrowLeft,
  Backpack,
  Bolt,
  Boxes,
  Box,
  Cable,
  CirclePower,
  CircuitBoard,
  Construction,
  Cylinder,
  Drill,
  Lightbulb,
  LampCeiling,
  Magnet,
  Network,
  Settings2,
  ShieldCheck,
  Sofa,
  ToggleRight,
  Unplug,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Kind } from '../game/catalog'
import type { Session } from '../game/session'

export const icons: Record<Kind | 'stash', LucideIcon> = {
  fixture: LampCeiling,
  tube: Lightbulb,
  magnetic: Magnet,
  electronic: CircuitBoard,
  glow: Cylinder,
  starter: Zap,
  safety: ShieldCheck,
  switch: ToggleRight,
  dimmer: Settings2,
  wire: Cable,
  conduit: Unplug,
  junction: Network,
  power: CirclePower,
  mount: Bolt,
  hardware: Drill,
  structure: Construction,
  furniture: Sofa,
  stash: Backpack,
}
export function Panel({
  game: g,
  title,
  icon: Icon = Box,
  children,
  actions,
  back,
  className = '',
}: {
  game: Session
  title: string
  icon?: LucideIcon
  children: ReactNode
  actions?: ReactNode
  back?: () => void
  className?: string
}) {
  return (
    <div
      className="overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) g.cancel()
      }}
    >
      <section className={'panel ' + className} role="dialog" aria-label={title} aria-modal="true">
        <header className="panel-head">
          {back ? (
            <button className="icon-button" onClick={back} aria-label="Back">
              <ArrowLeft />
            </button>
          ) : (
            <Icon className="brand-ink" />
          )}
          <h2>{title}</h2>
          <div className="grow" />
          {actions}
          <button onClick={() => g.show(null)} className="icon-button" aria-label="Close">
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty-message">
      <Boxes />
      {children}
    </div>
  )
}
export function Range({
  name,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  label,
  onInput,
}: {
  name: string
  value: number
  min?: number
  max?: number
  step?: number
  label?: string
  onInput: (v: number) => void
}) {
  return (
    <label className="range-input">
      <span>
        {name}
        <strong>{label || `${Math.round(value * 100)}%`}</strong>
      </span>
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onInput(Number(e.target.value))}
      />
    </label>
  )
}
export function Check({
  name,
  value,
  onChange,
}: {
  name: string
  value: boolean
  onChange: (enabled: boolean) => void
}) {
  return (
    <button className="check" role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      {name}
      <span />
    </button>
  )
}
