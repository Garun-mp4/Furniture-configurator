import { useState } from 'react'
import './dashboard.css'

export function percent(n: number, total: number) {
  return total
    ? (n / total).toLocaleString('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
    : '—'
}
export function Meter({ value, max, limit = false }: { value: number; max: number; limit?: boolean }) {
  if (max <= 0) return null
  const pct = Math.min(100, Math.max(0, (value * 100) / max))
  return (
    <span
      className="pf-meter"
      aria-hidden
      data-state={limit ? (pct >= 100 ? 'full' : pct >= 80 ? 'near' : 'ok') : undefined}
    >
      <i style={{ width: pct + '%' }} />
      {limit && <b />}
    </span>
  )
}
export function Breakdown({
  parts,
}: {
  parts: { label: string; value: number; color: string; open?: () => void }[]
}) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  if (!total) return <p>Пока нет данных</p>
  return (
    <div className="pf-breakdown">
      <div aria-hidden>
        {parts.map((p) => (
          <i key={p.label} style={{ width: (p.value / total) * 100 + '%', background: p.color }} />
        ))}
      </div>
      {parts.map(({ label, value, color, open }) => {
        const row = (
          <>
            <i style={{ background: color }} />
            {label}
            <b>{value}</b>
            <small>{percent(value, total)}</small>
          </>
        )
        return open ? (
          <button key={label} onClick={open}>
            {row}
          </button>
        ) : (
          <span key={label}>{row}</span>
        )
      })}
    </div>
  )
}
export function Trend({ points, name }: { points: { label: string; value: number }[]; name: string }) {
  const [selected, select] = useState<number>()
  if (!points.length) return <p>Нет наблюдений</p>
  const last = points.length - 1
  const index = Math.min(selected ?? last, last)
  const point = points[index]
  const peak = Math.max(1, ...points.map((p) => p.value))
  return (
    <div className="pf-trend">
      <div className="pf-row between">
        <small>{point.label}</small>
        <b>
          {name} · {point.value}
        </b>
      </div>
      <div
        className="pf-trend-plot"
        onPointerLeave={() => select(undefined)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          select(
            Math.max(
              0,
              Math.min(last, Math.floor(((e.clientX - box.left) * points.length) / box.width)),
            ),
          )
        }}
      >
        {points.map((p, i) => (
          <i key={i} data-active={index === i} style={{ height: (p.value / peak) * 100 + '%' }} />
        ))}
        <input
          aria-label={name + ' по дням'}
          type="range"
          min={0}
          max={last}
          value={index}
          aria-valuetext={point.label + ' · ' + point.value}
          onChange={(e) => select(Number(e.target.value))}
          onBlur={() => select(undefined)}
        />
      </div>
      <div className="pf-row between">
        <small>{points[0].label}</small>
        {!!last && <small>{points[last].label}</small>}
      </div>
    </div>
  )
}
