import { useState, useRef, useEffect, type ReactNode } from 'react'
import { ArrowUpRight, ArrowDownUp, X } from 'lucide-react'
import { categories, count } from './Sections'
export function Modal({
  children,
  close,
  kind,
}: {
  children: ReactNode
  close: () => void
  kind: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={kind}
      aria-labelledby="modal-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <button onClick={close} className="close" aria-label="Закрыть">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}

type Model = {
  id: string
  group: number
  fixed?: boolean
  name: string
  w: number
  h: number
  d: number
  href: string
  image: string
}
export function ModelList({
  category,
  models,
  prices,
  sameTab,
}: {
  category: number
  models: Model[]
  prices?: Record<string, number | null>
  sameTab?: boolean
}) {
  const [group, choose] = useState(category)
  const [sort, order] = useState('')
  const [custom, adjustable] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.scrollTo(0, 0)
    const bar = tabs.current!
    const tab = bar.querySelector<HTMLElement>('[aria-pressed=true]')!
    bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2
  }, [group, custom, sort])
  const filtered = models.filter((m) => (group === -1 || group === m.group) && (!custom || !m.fixed))
  if (sort === 'width') filtered.sort((a, b) => a.w - b.w)
  if (sort === 'cost' && prices)
    filtered.sort((a, b) => (prices[a.id] ?? Infinity) - (prices[b.id] ?? Infinity))
  return (
    <>
      <h2 id="modal-title">Каталог мебели</h2>
      <div ref={tabs} className="switcher groups" role="group" aria-label="Категории">
        {['Все', ...categories].map((name, i) => (
          <button
            key={name}
            hidden={sameTab && i > 0 && !models.some((m) => m.group === i - 1)}
            onClick={() => choose(i - 1)}
            aria-pressed={group === i - 1}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="model-tools">
        <label>
          <input
            type="checkbox"
            checked={custom}
            onChange={(e) => adjustable(e.currentTarget.checked)}
          />
          Можно менять размеры
        </label>
        <label>
          <ArrowDownUp />
          <select value={sort} aria-label="Сортировка" onChange={(e) => order(e.target.value)}>
            <option value="">По умолчанию</option>
            <option value="cost">Сначала дешевле</option>
            <option value="width">По ширине</option>
          </select>
        </label>
      </div>
      <div ref={list} className="model-scroll">
        <div className="models" key={group}>
          {filtered.map((m) => (
            <a
              key={m.id}
              href={m.href}
              target={sameTab ? undefined : '_blank'}
              rel="noopener noreferrer"
            >
              <div className="product-render">
                <img src={m.image} width="300" height="300" alt="" />
              </div>
              <strong>
                {m.name}
                <ArrowUpRight aria-hidden />
              </strong>
              <small>{m.fixed ? 'Готовая модель' : 'По вашим размерам'}</small>
              <small>{[m.w, m.h, m.d].join(' × ')} мм</small>
              {prices && (
                <b>
                  {prices[m.id] === null ? 'По запросу' : prices[m.id]?.toLocaleString('ru-RU') + ' ₽'}
                </b>
              )}
            </a>
          ))}
        </div>
      </div>
      <div className="model-note">
        <span aria-live="polite">{count(filtered.length)}</span>
        <span>
          Ширина × высота × глубина.{!sameTab && ' Цены для этих размеров рассчитаны по демотарифам.'}
        </span>
      </div>
    </>
  )
}
