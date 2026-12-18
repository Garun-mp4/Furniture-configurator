import { useState, type ReactNode } from 'react'
import { Minus, Plus, Check } from 'lucide-react'
import { clamp, finishes, finishKeys, type Finish, fmt } from '../core/model'
import { begin, note } from '../core/store'
import { commerce } from '../core/commerce'

type Field = {
  label: string
  v: number
  min: number
  max: number
  on: (v: number) => void
  unit?: string
  step?: number
  slider?: boolean
}
export function Field({ label, v, min, max, on, unit = 'мм', step = 1, slider = true }: Field) {
  const [draft, setDraft] = useState<string>()
  function commit() {
    if (draft !== undefined && draft !== '') {
      const n = +draft
      if (n < min || n > max) note('Допустимо от ' + fmt(min) + ' до ' + fmt(max) + ' ' + unit)
      if (Number.isFinite(n)) {
        const steps = clamp(Math.round((n - min) / step), 0, Math.floor((max - min) / step))
        const value = min + steps * step
        if (value !== v) on(value)
      }
    }
    setDraft(undefined)
  }
  return (
    <div className="row field">
      <div>
        <span>{label}</span>
        {slider && max > min && (
          <input
            aria-label={label + ' · ползунок'}
            type="range"
            min={min}
            max={max}
            step={step}
            value={v}
            onPointerDown={begin}
            onChange={(e) => on(+e.target.value)}
          />
        )}
      </div>
      <label className="number">
        <input
          aria-label={label}
          type="number"
          inputMode="numeric"
          step={step}
          min={min}
          max={max}
          value={draft ?? Math.round(v)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={commit}
          onChange={(e) => setDraft(e.target.value)}
        />
        {unit}
      </label>
    </div>
  )
}
export function Count({ label, v, min, max, on }: Field) {
  return (
    <div className="row">
      {label}
      <div className="count">
        <button aria-label={'Уменьшить · ' + label} disabled={v <= min} onClick={() => on(v - 1)}>
          <Minus />
        </button>
        {v}
        <button aria-label={'Увеличить · ' + label} disabled={v >= max} onClick={() => on(v + 1)}>
          <Plus />
        </button>
      </div>
    </div>
  )
}
export function Switch({ label, v, on }: { label: string; v: boolean; on: (v: boolean) => void }) {
  return (
    <button className="row switch" role="switch" aria-checked={v} onClick={() => on(!v)}>
      {label}
      <i />
    </button>
  )
}
export function Seg({
  labels,
  index,
  on,
  style = '',
}: {
  labels: ReactNode[]
  index: number
  on: (i: number) => void
  style?: string
}) {
  return (
    <div className={'seg ' + style}>
      {labels.map((v, i) => (
        <button key={i} aria-pressed={i === index} onClick={() => on(i)}>
          {v}
        </button>
      ))}
    </div>
  )
}
export function Select<T extends string>({
  label,
  v,
  options,
  on,
}: {
  label: string
  v: T
  options: Record<T, string>
  on: (v: T) => void
}) {
  return (
    <label className="row">
      {label}
      <select aria-label={label} value={v} onChange={(e) => on(e.target.value as T)}>
        {Object.entries(options).map(([k, text]) => (
          <option key={k} value={k}>
            {String(text)}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Palette({
  choices = finishKeys,
  label,
  v,
  on,
  solid = false,
}: {
  label: string
  v: Finish
  on: (f: Finish) => void
  solid?: boolean
  choices?: Finish[]
}) {
  return (
    <section>
      <div className="row">
        <strong>{label}</strong>
        <small>{finishes[v][0]}</small>
      </div>
      <div className="palette">
        {choices
          .filter((k) => !solid || !['glass', 'mirror', 'steel'].includes(k))
          .map((k) => (
            <button
              key={k}
              onClick={() => on(k)}
              aria-label={label + ' · ' + finishes[k][0]}
              title={finishes[k][0]}
              aria-pressed={k === v}
              style={{ backgroundColor: finishes[k][1] }}
              className={['ash', 'oak', 'walnut', 'wenge'].includes(k) ? 'wood' : k}
            >
              {v === k && <Check />}
            </button>
          ))}
      </div>
    </section>
  )
}
export function Thumb({ sku }: { sku: string }) {
  return <img className="thumb" src={commerce?.list[sku]?.photo || '/models/' + sku + '.webp'} alt="" />
}
