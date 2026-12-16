import { ButtonIcon, useContent } from './BlockContent'
import { useState, useRef, useEffect, Suspense, lazy } from 'react'
import { Box, Layers3, Scan, ArrowUpRight, PanelsTopLeft, ZoomIn, ZoomOut } from 'lucide-react'
import type { TrialProps } from './Trial'
const Trial = lazy(() => import('./Trial'))

const previews = [
  ['plan', 'План сверху', 'Нарисуйте комнату по своим размерам. Добавьте ниши, окна и двери.', Scan],
  ['room', 'Комната в 3D', 'Расставьте мебель и проверьте, где останется место для прохода.', Box],
  [
    'inside',
    'Наполнение',
    'Выберите материал дверей, добавьте полки и ящики. Сумма обновится сразу.',
    Layers3,
  ],
] as const

export function Studio({
  tour,
  trial,
  heading,
  description,
}: {
  tour: () => void
  trial: TrialProps
  heading?: string
  description?: string
}) {
  const content = useContent()
  const section = useRef<HTMLElement>(null)
  const [load, mount] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          mount(true)
          observer.disconnect()
        }
      },
      { rootMargin: '90px 0px' },
    )
    observer.observe(section.current!)
    return () => observer.disconnect()
  }, [])
  const waiting = (
    <>
      <div className="trial-image">
        <div className="fallback" role="status">
          Загружаем шкаф…
        </div>
      </div>
      <div className="adjust" aria-hidden="true" />
    </>
  )
  const title = (
    <div className="studio-title" data-enter="">
      <h2>{heading ?? <>Примерьте шкаф в&nbsp;3D</>}</h2>
      <p>
        {description ?? (
          <>
            Поверните шкаф, подберите ширину и&nbsp;отделку. В&nbsp;конфигураторе можно изменить
            наполнение и&nbsp;расставить остальную мебель.
          </>
        )}
      </p>
    </div>
  )
  return (
    <section id={trial.price ? undefined : 'studio'} ref={section} className="studio">
      <div className="wrap trial">
        {title}
        <Suspense fallback={waiting}>{load || trial.design ? <Trial {...trial} /> : waiting}</Suspense>
        <button data-edit="part:tour:label" className="tour more" onClick={tour}>
          {content.label('tour', 'Обзор конфигуратора')}{' '}
          <ButtonIcon slot="tour">
            <PanelsTopLeft />
          </ButtonIcon>
        </button>
      </div>
    </section>
  )
}

export function Tour({ href, sameTab }: { href: string; sameTab?: boolean }) {
  const [view, setView] = useState(1)
  const [zoom, setZoom] = useState(false)
  const scroll = useRef<HTMLButtonElement>(null)
  const [pic, title, caption] = previews[view]
  useEffect(() => {
    const el = scroll.current!
    el.scrollTo((el.scrollWidth - el.clientWidth) / 2, (el.scrollHeight - el.clientHeight) / 2)
  }, [zoom, view])
  return (
    <>
      <h2 id="modal-title">Планирование комнаты</h2>
      <div className="switcher" role="group" aria-label="Возможности конфигуратора">
        {previews.map(([key, text, , Icon], i) => (
          <button key={key} aria-pressed={i === view} onClick={() => setView(i)}>
            <Icon />
            {text}
          </button>
        ))}
      </div>
      <div className="tour-image">
        <button
          ref={scroll}
          aria-label={zoom ? 'Уменьшить превью' : 'Увеличить превью'}
          className={'screen' + (zoom ? ' zoom' : '')}
          onClick={() => setZoom(!zoom)}
        >
          <img key={pic} src={'/interiors/preview-' + pic + '.webp'} alt={title} />
        </button>
        <span>{zoom ? <ZoomOut /> : <ZoomIn />}</span>
      </div>
      <div className="tour-summary">
        <p aria-live="polite">{caption}</p>
        <a
          className="primary"
          href={href}
          target={sameTab ? undefined : '_blank'}
          rel="noopener noreferrer"
        >
          Открыть конфигуратор <ArrowUpRight />
        </a>
      </div>
    </>
  )
}
