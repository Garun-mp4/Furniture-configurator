import { useState, useRef } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Family } from '../core/products'
import { steps, faqs } from './copy'
import { rooms, finishes } from '../rooms'
const photo = (name: string) => '/interiors/' + name + '.webp'
type Panel = {
  contact?: () => void
  heading?: string
  rows?: string[][]
  button?: string
  prefix?: string
}
export const collections: { title: string; photo: string; types: Family[] }[] = [
  {
    title: 'Шкафы',
    photo: 'wardrobe',
    types: ['wardrobe'],
  },
  {
    title: 'Комоды и тумбы',
    photo: 'drawer',
    types: ['chest', 'night'],
  },
  {
    title: 'Столы',
    photo: 'desk',
    types: ['desk', 'dining'],
  },
  {
    title: 'Стеллажи и полки',
    photo: 'rack',
    types: ['rack', 'wall', 'shelf'],
  },
]

export const categories = collections.map((c) => c.title)
const plural = new Intl.PluralRules('ru')
export function count(n: number) {
  const form = plural.select(n)
  return n + ' ' + (form === 'one' ? 'модель' : form === 'few' ? 'модели' : 'моделей')
}
export function Collections({
  show,
  counts,
  title = 'Выберите мебель',
  button = 'Все модели',
}: {
  show: (i: number) => void
  counts: number[]
  title?: string
  button?: string
}) {
  return (
    <section className="catalog wrap section">
      <div className="heading" data-enter="">
        <h2>{title}</h2>
        <button className="more" onClick={() => show(-1)}>
          {button} <ChevronRight />
        </button>
      </div>
      <div className="collection" data-enter="group">
        {collections.map(
          ({ title, photo }, i) =>
            counts[i] > 0 && (
              <button key={title} onClick={() => show(i)} aria-haspopup="dialog">
                <div className="product-photo">
                  <img
                    src={'/interiors/' + photo + '.webp'}
                    loading="lazy"
                    alt=""
                    width="628"
                    height="628"
                  />
                </div>
                <strong>
                  {title}
                  <Plus aria-hidden />
                </strong>
                <small>{count(counts[i])}</small>
              </button>
            ),
        )}
      </div>
    </section>
  )
}

const pins = [
  [
    [0, 50, 45],
    [3, 76, 34],
    [1, 70, 72],
  ],
  [[0, 64, 43]],
  [
    [2, 64, 63],
    [3, 78, 32],
  ],
]
export function Ideas({
  show,
  href,
  title = 'Идеи для дома',
  button = 'Открыть пример в 3D',
  sameTab,
  entries,
}: {
  show: (i: number) => void
  href: (room: string) => string
  title?: string
  button?: string
  sameTab?: boolean
  entries?: { label: string; description: string }[]
}) {
  const [index, move] = useState(0)
  const start = useRef<[number, number]>([0, 0])
  const scene = rooms[index]
  const advance = (by: number) => move((i) => (i + by + rooms.length) % rooms.length)
  return (
    <section className="section wrap ideas" id={sameTab ? undefined : 'ideas'}>
      <div className="heading" data-enter="">
        <h2>{title}</h2>
        <div className="switcher" role="group" aria-label="Интерьеры">
          {rooms.map((r, i) => (
            <button key={r.id} aria-pressed={i === index} onClick={() => move(i)}>
              {entries?.[i]?.label || r.title}
            </button>
          ))}
        </div>
      </div>
      <div
        className="interior"
        data-enter=""
        role="group"
        aria-label="Галерея интерьеров"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            advance(e.key === 'ArrowRight' ? 1 : -1)
          }
        }}
      >
        <div
          className="scene"
          onTouchStart={(e) => {
            start.current = [e.touches[0].clientX, e.touches[0].clientY]
          }}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - start.current[0],
              dy = e.changedTouches[0].clientY - start.current[1]
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) advance(dx < 0 ? 1 : -1)
          }}
        >
          <div className="frame">
            {rooms.map((r, i) => (
              <img
                key={r.id}
                className={index === i ? 'current' : ''}
                aria-hidden={i !== index}
                alt={r.alt}
                loading="lazy"
                src={photo(r.id)}
              />
            ))}
            {pins[index].map(([cat, x, y]) => (
              <button
                key={scene.id + cat}
                aria-label={categories[cat]}
                className="pin"
                style={{ left: x + '%', top: y + '%' }}
                onClick={() => show(cat)}
              >
                <Plus />
                <span>{categories[cat]}</span>
              </button>
            ))}
          </div>
          <div className="arrows">
            <button onClick={() => advance(-1)} aria-label="Назад">
              <ChevronLeft />
            </button>
            <button onClick={() => advance(1)} aria-label="Вперёд">
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="scene-caption" aria-live="polite">
          <div key={scene.id}>
            <small>{finishes[scene.finish]}</small>
            <h3>{entries?.[index]?.label || scene.title}</h3>
            <p>{entries?.[index]?.description ?? scene.description}</p>
            <a
              className="more"
              href={href(scene.id)}
              target={sameTab ? undefined : '_blank'}
              rel="noopener noreferrer"
            >
              {button} <ArrowUpRight />
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
export function Order({
  contact,
  heading = 'Как заказать мебель',
  rows = steps,
  button = 'Обсудить проект',
  prefix = '',
}: Panel) {
  const [step, choose] = useState(0)
  return (
    <section id={prefix ? undefined : 'process'} className="process section">
      <div className="order wrap" data-enter="">
        <h2>{heading}</h2>
        <div className="album" role="img" aria-label={steps[step]?.[2]}>
          {rows.map((_, i) => (
            <div key={i} className={i === step ? 'shown' : ''}>
              <img src="/interiors/order.webp" loading="lazy" alt="" />
            </div>
          ))}
        </div>
        <div className="guide">
          {rows.map(([title, text], i) => (
            <div key={i} className={step === i ? 'open' : ''}>
              <button
                aria-pressed={step === i}
                aria-controls={prefix + 'step-' + i}
                onClick={() => choose(i)}
              >
                <span>0{i + 1}</span>
                {title}
                <ChevronRight />
              </button>
              <div className="answer" id={prefix + 'step-' + i} aria-hidden={step !== i}>
                <div>
                  <p>{text}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
        {contact && (
          <button className="primary" onClick={contact}>
            {button}
            <ArrowUpRight />
          </button>
        )}
      </div>
    </section>
  )
}
export function FAQ({
  contact,
  heading = 'Частые вопросы',
  rows = faqs,
  button = 'Задать свой вопрос',
  prefix = '',
}: Panel) {
  return (
    <section id={prefix ? undefined : 'faq'} className="faq wrap section" data-enter="">
      <h2>{heading}</h2>
      <div className="questions">
        {rows.map(([title, text], i) => (
          <details key={i} name={prefix + 'answers'}>
            <summary>
              {title}
              <Plus />
            </summary>
            <p>{text}</p>
          </details>
        ))}
      </div>
      {contact && (
        <button className="more" onClick={contact}>
          {button} <ChevronRight />
        </button>
      )}
    </section>
  )
}
