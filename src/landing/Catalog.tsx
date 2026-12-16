import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight, Plus, ArrowDownUp } from 'lucide-react'
import { catalog, type Family } from '../core/products'
import { configurator } from '../contact'

const collections: { title: string; photo: string; types: Family[] }[] = [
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

const models = Object.entries(catalog).map(([id, value]) => ({
  id,
  ...value,
  group: collections.findIndex((c) => c.types.includes(value.family)),
}))
export const categories = collections.map((c) => c.title)
const plural = new Intl.PluralRules('ru')
function count(n: number) {
  const form = plural.select(n)
  return n + ' ' + (form === 'one' ? 'модель' : form === 'few' ? 'модели' : 'моделей')
}
export function Collections({ show }: { show: (i: number) => void }) {
  return (
    <section id="catalog" className="wrap section">
      <div className="heading" data-enter="">
        <h2>Выберите мебель</h2>
        <button className="more" onClick={() => show(-1)}>
          Все модели <ChevronRight />
        </button>
      </div>
      <div className="collection" data-enter="group">
        {collections.map(({ title, photo }, i) => (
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
            <small>{count(models.filter((m) => m.group === i).length)}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

export function Models({ category }: { category: number }) {
  const [group, choose] = useState(category)
  const [sort, order] = useState('')
  const [custom, adjustable] = useState(false)
  const [prices, setPrices] = useState<Record<string, number>>()
  const list = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    // Leave the editor's pricing module out of the landing page's initial payload.
    import('./prices').then(({ defaultPrices }) => {
      if (active) setPrices(defaultPrices)
    })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    list.current?.scrollTo(0, 0)
    const bar = tabs.current!
    const tab = bar.querySelector<HTMLElement>('[aria-pressed=true]')!
    bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2
  }, [group, custom, sort])
  const filtered = models.filter((m) => (group === -1 || group === m.group) && (!custom || !m.fixed))
  if (sort === 'width') filtered.sort((a, b) => a.w - b.w)
  if (sort === 'cost' && prices) filtered.sort((a, b) => prices[a.id] - prices[b.id])
  return (
    <>
      <h2 id="modal-title">Каталог мебели</h2>
      <div ref={tabs} className="switcher groups" role="group" aria-label="Категории">
        {['Все', ...categories].map((name, i) => (
          <button key={name} onClick={() => choose(i - 1)} aria-pressed={group === i - 1}>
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
              href={configurator + '?model=' + m.id}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="product-render">
                <img src={'/models/' + m.id + '.webp'} width="300" height="300" alt="" />
              </div>
              <strong>
                {m.name}
                <ArrowUpRight aria-hidden />
              </strong>
              <small>{m.fixed ? 'Готовая модель' : 'По вашим размерам'}</small>
              <small>{[m.w, m.h, m.d].join(' × ')} мм</small>
              {prices && <b>{prices[m.id].toLocaleString('ru-RU')} ₽</b>}
            </a>
          ))}
        </div>
      </div>
      <div className="model-note">
        <span aria-live="polite">{count(filtered.length)}</span>
        <span>Ширина × высота × глубина. Цены для этих размеров рассчитаны по демотарифам.</span>
      </div>
    </>
  )
}
