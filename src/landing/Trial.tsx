import { useState, useRef, useEffect, useMemo } from 'react'
import { ArrowUpRight, Rotate3d, DoorOpen, DoorClosed } from 'lucide-react'
import { trialCabinet, trialRange } from '../core/trial'
import { cost } from '../core/price'
import { fmt, rub } from '../core/model'
import { samples, finishes, type Sample } from '../rooms'
import { configurator } from '../contact'
import { mountPreview } from './viewer'

const { min, max, step, initial } = trialRange
export default function Trial() {
  const [width, resize] = useState(initial)
  const [finish, select] = useState<Sample>('ash')
  const [open, toggle] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const model = useMemo(() => trialCabinet(width, finish), [width, finish])
  const preview = useRef<ReturnType<typeof mountPreview> | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const rule = useRef<HTMLDivElement>(null)
  const from = useRef(0)
  useEffect(() => {
    const el = canvas.current!
    function lost() {
      preview.current?.dispose()
      preview.current = null
      setState('failed')
    }
    try {
      preview.current = mountPreview(el, rule.current!, () => setState('ready'))
    } catch {
      lost()
    }
    el.addEventListener('webglcontextlost', lost)
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      preview.current?.dispose()
    }
  }, [])
  useEffect(() => preview.current?.update(model, open), [model, open])
  return (
    <>
      <div className={'trial-image ' + state}>
        <div className="turntable" title="Потяните, чтобы повернуть шкаф">
          <canvas
            ref={canvas}
            tabIndex={state === 'ready' ? 0 : -1}
            aria-label="Шкаф в 3D. Вращайте перетаскиванием или стрелками влево и вправо."
            onPointerDown={(e) => {
              if (e.isPrimary) {
                from.current = e.clientX
                e.currentTarget.setPointerCapture(e.pointerId)
              }
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              preview.current?.rotate(((e.clientX - from.current) / e.currentTarget.clientWidth) * 3)
              from.current = e.clientX
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                preview.current?.rotate(e.key === 'ArrowRight' ? 0.2 : -0.2)
              }
            }}
          />
          <div ref={rule} className="measure" aria-hidden="true">
            <span>{fmt(width)} мм</span>
          </div>
          {state !== 'ready' && (
            <div className="fallback" role="status">
              {state === 'failed' ? (
                <>
                  <img src="/models/swing.webp" alt="Пример распашного шкафа" />
                  Для просмотра в 3D нужен WebGL 2. Расчёт доступен.
                </>
              ) : (
                'Загружаем шкаф…'
              )}
            </div>
          )}
        </div>
        {state === 'ready' && (
          <div className="turn-controls">
            <button onClick={() => toggle(!open)}>
              {open ? <DoorClosed /> : <DoorOpen />}
              {open ? 'Закрыть двери' : 'Открыть двери'}
            </button>
            <button
              aria-label="Повернуть шкаф"
              title="Повернуть шкаф"
              onClick={() => preview.current?.turn()}
            >
              <Rotate3d />
            </button>
          </div>
        )}
      </div>
      <div className="adjust">
        <label htmlFor="trial-width">
          Ширина <strong>{fmt(width)} мм</strong>
        </label>
        <div className="width-slider">
          <div style={{ width: (100 * (width - min)) / (max - min) + '%' }} />
          <input
            id="trial-width"
            type="range"
            min={min}
            max={max}
            step={step}
            value={width}
            aria-valuetext={fmt(width) + ' миллиметров'}
            onChange={(e) => resize(e.currentTarget.valueAsNumber)}
          />
        </div>
        <div className="material-label">
          Отделка <strong>{finishes[finish]}</strong>
        </div>
        <div className="samples" role="group" aria-label="Отделка шкафа">
          {samples.map((id) => (
            <button
              key={id}
              title={finishes[id]}
              aria-label={finishes[id]}
              aria-pressed={finish === id}
              onClick={() => select(id)}
            >
              <span className={id} />
            </button>
          ))}
        </div>
        <div className="trial-cost">
          <div>
            <small>Предварительно</small>
            <output htmlFor="trial-width">{rub(cost(model).total)}</output>
          </div>
          <a
            className="primary"
            href={configurator + '?room=cabinet&finish=' + finish + '&width=' + width}
            target="_blank"
            rel="noopener noreferrer"
          >
            В конфигуратор <ArrowUpRight />
          </a>
        </div>
      </div>
    </>
  )
}
