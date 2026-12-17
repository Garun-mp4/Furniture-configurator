import { useState, useRef } from 'react'
import {
  Sparkles,
  LoaderCircle,
  Copy,
  Trash2,
  Plus,
  Lightbulb,
  Sun,
  Moon,
  SlidersHorizontal,
  Power,
  RotateCcw,
} from 'lucide-react'
import { useStore, get, commit, begin, finish, note } from '../core/store'
import { type Lighting, type Lamp, type Point } from '../core/model'
import { addLamp, fits, lighting, preset, windows } from '../core/lighting'
import { recommend } from '../core/recommend'
import { extent, edge, at } from '../core/outline'
import { footprint } from '../core/placement'
import './lighting.css'

const names = { ceiling: 'Потолочный', spot: 'Спот', lamp: 'Лампа' }
function Range({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = '%',
  update,
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  update: (v: number) => void
}) {
  return (
    <label className="light-range">
      <span>{label}</span>
      <output>
        {value}
        {unit}
      </output>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={(e) => {
          begin()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onLostPointerCapture={finish}
        onBlur={finish}
        onChange={(e) => update(e.target.valueAsNumber)}
      />
    </label>
  )
}
export function LightingPanel() {
  const p = useStore((s) => s.p)
  const recommending = useStore((s) => s.recommending)
  const light = lighting(p),
    { lamps } = light,
    r = p.room,
    box = extent(r.vertices)
  const [index, select] = useState(0),
    [kind, choose] = useState<Lamp['kind']>('ceiling')
  const [previous, remember] = useState<Lighting>()
  const [error, warn] = useState('')
  const drag = useRef<number | undefined>(undefined)
  const current = lamps[index]
  const points = (a: Point[]) => a.map((v) => v.x + ',' + v.z).join(' ')
  function save(value: Lighting) {
    commit({ ...get().p, lighting: value })
  }
  function edit(patch: Partial<Lighting>) {
    save({ ...lighting(get().p), mode: 'manual', manual: undefined, ...patch })
  }
  function adjust(patch: Partial<Lamp>, i = index) {
    const list = lighting(get().p).lamps
    edit({ lamps: list.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  }
  function add(copy?: Lamp) {
    const l = addLamp(p, lamps, copy?.kind ?? kind, copy)
    if (!l) return warn('Для лампы нет свободного места.')
    warn('')
    select(lamps.length)
    edit({ lamps: [...lamps, copy ? l : { ...l, kelvin: light.kelvin }] })
  }
  function apply(mode: Lighting['mode']) {
    remember(mode === 'auto' ? (light.mode === 'auto' ? previous : light) : undefined)
    select(0)
    warn('')
    if (mode === 'auto') recommend()
    else save(preset(p, mode))
  }
  const radius = Math.max(box.w, box.d) * 0.052
  const sun = windows(r).length > 0
  const end = () => {
    if (drag.current !== undefined) {
      drag.current = undefined
      finish()
    }
  }
  return (
    <div className="lighting">
      <button
        className="light-auto"
        aria-label="Рекомендуемое"
        aria-pressed={light.mode === 'auto'}
        aria-busy={recommending}
        disabled={recommending}
        onClick={() => apply('auto')}
      >
        {recommending ? <LoaderCircle aria-hidden /> : <Sparkles aria-hidden />}
        {recommending ? 'Подбираем свет…' : 'Рекомендуемое'}
      </button>
      {previous && light.mode === 'auto' && (
        <button
          className="light-restore"
          onClick={() => {
            save(previous)
            remember(undefined)
          }}
        >
          <RotateCcw />
          Вернуть прежний свет
        </button>
      )}
      <div className="light-modes">
        {(
          [
            ['day', 'День', Sun],
            ['evening', 'Вечер', Moon],
            ['manual', 'Мой свет', SlidersHorizontal],
          ] as const
        ).map(([m, title, Icon]) => (
          <button key={m} aria-pressed={m === light.mode} onClick={() => apply(m)}>
            <Icon />
            {title}
          </button>
        ))}
      </div>
      {sun && light.outside !== 'night' && (
        <Range label="Дневной свет" value={light.daylight} update={(daylight) => edit({ daylight })} />
      )}
      {lamps.length > 0 && (
        <>
          <Range label="Яркость ламп" value={light.power} update={(power) => edit({ power })} />
          <Range
            label="Контраст света"
            value={light.contrast ?? 0}
            update={(contrast) => edit({ contrast })}
          />
          <Range
            label="Температура"
            min={2200}
            max={7000}
            step={100}
            unit=" K"
            value={light.kelvin}
            update={(kelvin) => edit({ kelvin, lamps: lamps.map((l) => ({ ...l, kelvin })) })}
          />
        </>
      )}
      {sun && (
        <label className="light-row">
          За окном
          <select
            value={light.outside}
            onChange={(e) => {
              const outside = e.target.value as Lighting['outside']
              if (outside === 'night') edit({ outside, daylight: 0, power: Math.max(light.power, 80) })
              else save({ ...light, outside, daylight: light.outside === 'night' ? 84 : light.daylight })
            }}
          >
            <option value="brooklyn">Нью-Йорк · Бруклин</option>
            <option value="lake">Горное озеро</option>
            <option value="forest">Сосновый лес</option>
            <option value="city">Улица у парка</option>
            <option value="night">Ночной город</option>
          </select>
        </label>
      )}
      <h3>Светильники</h3>
      <div className="light-row">
        <select
          aria-label="Тип светильника"
          value={kind}
          onChange={(e) => choose(e.target.value as Lamp['kind'])}
        >
          {Object.entries(names).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
        <button disabled={lamps.length >= 12} onClick={() => add()}>
          <Plus />
          Добавить
        </button>
      </div>
      {error && <small role="status">{error}</small>}
      {lamps.length > 0 ? (
        <>
          <svg
            className="light-map"
            aria-label="План освещения"
            viewBox={[
              box.left - radius * 2,
              box.back - radius * 2,
              box.w + 4 * radius,
              box.d + 4 * radius,
            ].join(' ')}
            onPointerMove={(e) => {
              const i = drag.current
              if (i === undefined) return
              const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                e.currentTarget.getScreenCTM()!.inverse(),
              )
              const next = { ...lamps[i], x: Math.round(q.x), z: Math.round(q.y) }
              if (fits(p, next)) adjust(next, i)
            }}
            onLostPointerCapture={end}
            onPointerCancel={end}
          >
            <polygon
              points={points(r.vertices)}
              fill="white"
              stroke="#86868b"
              strokeWidth={radius * 0.19}
            />
            {r.openings.map((o) => {
              const a = edge(r, o.wall)
              return (
                a && (
                  <polyline
                    key={o.id}
                    points={points([at(a, o.offset), at(a, o.offset + o.w)])}
                    fill="none"
                    stroke={o.type === 'window' ? '#69b7ee' : 'white'}
                    strokeWidth={radius * 0.31}
                  />
                )
              )
            })}
            {[...r.obstacles, ...p.items].map((o) => (
              <polygon
                key={o.id}
                points={points(footprint(o))}
                fill="#e1e2e6"
                stroke="white"
                strokeWidth={radius * 0.08}
              />
            ))}
            {lamps.map((l, i) => (
              <g
                key={i}
                transform={'translate(' + l.x + ' ' + l.z + ')'}
                onPointerDown={(e) => {
                  e.preventDefault()
                  select(i)
                  begin()
                  drag.current = i
                  e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
                }}
              >
                <circle r={radius * 1.6} fill="transparent" />
                <circle
                  r={radius}
                  fill={!l.enabled ? '#86868b' : index === i ? 'var(--accent)' : '#343439'}
                  stroke="white"
                  strokeWidth={radius * 0.12}
                />
                <text textAnchor="middle" fill="white" y={radius * 0.37} fontSize={radius * 1.1}>
                  {i + 1}
                </text>
              </g>
            ))}
          </svg>
          <small>Перетащите номер на плане, чтобы переместить светильник.</small>
          {lamps.map((l, i) => (
            <div className="light-item" key={i}>
              <button onClick={() => select(i)} aria-pressed={index === i}>
                <Lightbulb />
                {i + 1}. {names[l.kind]}
              </button>
              <button
                aria-pressed={l.enabled}
                title={(l.enabled ? 'Выключить' : 'Включить') + ' светильник ' + (i + 1)}
                onClick={() => adjust({ enabled: !l.enabled }, i)}
              >
                <Power />
              </button>
              {!fits(p, l) && (
                <small>
                  Вне комнаты или внутри мебели.{' '}
                  <button
                    onClick={() => {
                      const pos = addLamp(p, lamps, l.kind)
                      if (pos) adjust({ x: pos.x, z: pos.z, y: pos.y }, i)
                      else note('Нет свободного места')
                    }}
                  >
                    Переставить
                  </button>
                </small>
              )}
            </div>
          ))}
          {lamps.filter((l) => l.kind === 'spot').length > 1 && (
            <Range
              label="Все споты"
              value={Math.round(
                lamps.filter((l) => l.kind === 'spot').reduce((s, l) => s + l.power, 0) /
                  lamps.filter((l) => l.kind === 'spot').length,
              )}
              update={(power) =>
                edit({ lamps: lamps.map((l) => (l.kind === 'spot' ? { ...l, power } : l)) })
              }
            />
          )}
          {current && (
            <section>
              <div className="light-row">
                <strong>
                  {names[current.kind]} {index + 1}
                </strong>
                <button
                  title="Дублировать светильник"
                  disabled={lamps.length >= 12}
                  onClick={() => add(current)}
                >
                  <Copy />
                </button>
                <button
                  title="Удалить светильник"
                  onClick={() => {
                    select(Math.max(0, index - 1))
                    edit({ lamps: lamps.filter((_, i) => i !== index) })
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <Range
                label="Высота"
                value={current.y}
                unit=" мм"
                min={80}
                max={r.h}
                step={10}
                update={(y) => adjust({ y })}
              />
              <Range label="Яркость" value={current.power} update={(power) => adjust({ power })} />
              <Range
                label="Цвет лампы"
                value={current.kelvin}
                min={2200}
                max={7000}
                step={100}
                unit=" K"
                update={(kelvin) => adjust({ kelvin })}
              />
              {current.kind === 'spot' && (
                <Range
                  label="Направление"
                  value={current.angle}
                  unit="°"
                  max={360}
                  update={(angle) => adjust({ angle })}
                />
              )}
            </section>
          )}
        </>
      ) : (
        <small>Добавьте лампу или выберите «Рекомендуемое».</small>
      )}
    </div>
  )
}
