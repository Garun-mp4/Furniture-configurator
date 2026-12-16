import { ButtonIcon, useContent } from './BlockContent'
import { useState, useRef, useEffect, useMemo } from 'react'
import { ArrowUpRight, Rotate3d, DoorOpen, DoorClosed } from 'lucide-react'
import { trialCabinet, trialRange } from '../core/trial'
import { cost } from '../core/price'
import { fmt, rub } from '../core/model'
import { samples, finishes, type Sample } from '../rooms'
import type { ReactNode } from 'react'
import { mountPreview } from './viewer'

const { min, max, step, initial } = trialRange
export type TrialProps = {
  id: string
  href: (finish: Sample, width: number) => string
  price?: (finish: Sample, width: number) => ReactNode
  button?: string
  design?: boolean
}
export default function Trial({ href, price, button, design, id }: TrialProps) {
  const content = useContent()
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
    if (design) return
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
  }, [design])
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
              {design ? (
                <img src="/models/swing.webp" alt="Пример распашного шкафа" />
              ) : state === 'failed' ? (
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
            <button
              data-edit={open ? 'part:close:label' : 'part:open:label'}
              onClick={() => toggle(!open)}
            >
              <ButtonIcon slot="doors">{open ? <DoorClosed /> : <DoorOpen />}</ButtonIcon>
              {open ? content.label('close', 'Закрыть двери') : content.label('open', 'Открыть двери')}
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
        <label htmlFor={id}>
          <span data-edit="part:width:label">{content.label('width', 'Ширина')}</span>{' '}
          <strong>{fmt(width)} мм</strong>
        </label>
        <div className="width-slider">
          <div style={{ width: (100 * (width - min)) / (max - min) + '%' }} />
          <input
            id={id}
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
          <span data-edit="part:finish:label">{content.label('finish', 'Отделка')}</span>{' '}
          <strong>{finishes[finish]}</strong>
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
            <small data-edit="part:estimate:label">{content.label('estimate', 'Предварительно')}</small>
            <output htmlFor={id}>{price ? price(finish, width) : rub(cost(model).total)}</output>
          </div>
          <a
            data-edit="button"
            className="primary"
            href={href(finish, width)}
            target={price ? undefined : '_blank'}
            rel="noopener noreferrer"
          >
            {button || 'В конфигуратор'}{' '}
            <ButtonIcon>
              <ArrowUpRight />
            </ButtonIcon>
          </a>
        </div>
      </div>
    </>
  )
}
