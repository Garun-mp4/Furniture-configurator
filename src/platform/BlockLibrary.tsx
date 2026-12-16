import { showcaseBlock, showcaseNames, type ShowcaseKind } from './showcase'
import { useState, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Plus,
  Layers,
  Image as ImageIcon,
  LayoutGrid,
  ListFilter,
  Box,
  Armchair,
  Images,
  ListChecks,
  Type,
  ListOrdered,
  MessageSquare,
  CircleHelp,
  Calculator,
  Phone,
  Palette,
} from 'lucide-react'
import { block, layoutColors, sectionLabels, interiors, type Block, type SectionKind } from './schema'
import { Modal } from './common'
import { Part, blockStyle, shopStyle } from './Shop'
import type { Store } from './shopContext'
import { DraftBoundary } from './SiteCanvas'

type Style = NonNullable<Block['layout']>
type Layouts = Record<Style, [string, string]>
const formats: Record<SectionKind, Layouts> = {
  hero: {
    classic: ['Панорама', 'Заголовок поверх фотографии или видео. Подойдёт для общего плана интерьера.'],
    feature: ['Разворот', 'Текст рядом с фото. Мебель остаётся в кадре целиком.'],
    compact: ['Обложка журнала', 'Подпись у нижнего края оставляет центр кадра открытым.'],
  },
  catalog: {
    classic: ['Витрина', 'Сравнение моделей и цен в несколько колонок.'],
    feature: ['Бестселлер', 'Первый товар крупным планом, остальные собраны под ним.'],
    compact: ['Прайс-лист', 'Цена и описание в одном ряду. Для большого ассортимента.'],
  },
  categories: {
    classic: ['Коллекция', 'Равные карточки для одной подборки мебели.'],
    feature: ['По разделам', 'Свой заголовок и ряд товаров для каждой категории.'],
    compact: ['Полка', 'Горизонтальная лента для быстрого просмотра подборки.'],
  },
  try: {
    classic: ['Рядом с моделью', 'Настройки и результат видны одновременно.'],
    feature: ['Студия', 'Крупная модель на отдельном подиуме и узкая панель настроек.'],
    compact: ['Демонстрация', 'Широкая сцена сверху, параметры собраны под ней.'],
  },
  rooms: {
    classic: ['Весь интерьер', 'Широкое фото с метками товаров.'],
    feature: ['Планировка', 'Фото рядом с описанием комнаты и кнопкой примерки.'],
    compact: ['Экспликация', 'Пронумерованные метки и список предметов под фото.'],
  },
  gallery: {
    classic: ['Фотосетка', 'Одинаковый формат для серии работ.'],
    feature: ['Главный проект', 'Первая работа занимает большую часть подборки.'],
    compact: ['Фотоальбом', 'Фотографии с подписями сбоку для подробного рассказа.'],
  },
  benefits: {
    classic: ['Три опоры', 'Короткие тезисы в ряд без лишнего декора.'],
    feature: ['Акценты', 'Крупные номера выделяют каждое преимущество.'],
    compact: ['Список с отметками', 'Компактные строки для длинного перечня услуг.'],
  },
  story: {
    classic: ['Фоторепортаж', 'Сначала рассказ, затем фотография во всю ширину.'],
    feature: ['Портрет', 'Вертикальная фотография слева, история справа.'],
    compact: ['Врезка', 'Небольшое фото справа от текста с акцентной чертой.'],
  },
  steps: {
    classic: ['Маршрут', 'Линия связывает последовательные этапы.'],
    feature: ['Хронология', 'Вертикальная шкала для подробного описания процесса.'],
    compact: ['Инструкция', 'Номер, действие и пояснение в одной строке.'],
  },
  reviews: {
    classic: ['Цитаты', 'Отзывы покупателей в несколько колонок.'],
    feature: ['Главный отзыв', 'Первая цитата крупным шрифтом над остальными.'],
    compact: ['Письма', 'Имя автора слева, текст отзыва справа.'],
  },
  faq: {
    classic: ['Аккордеон', 'Покупатель раскрывает нужный ответ.'],
    feature: ['Справочник', 'Вопросы в два столбца. Ответы открываются по нажатию.'],
    compact: ['Памятка', 'Ответы видны сразу. Удобно для коротких пояснений.'],
  },
  form: {
    classic: ['Приглашение', 'Одна заметная кнопка под описанием расчёта.'],
    feature: ['Баннер', 'Текст слева, действие справа на контрастной подложке.'],
    compact: ['Короткая строка', 'Узкая полоса между разделами каталога.'],
  },
  contacts: {
    classic: ['Строка связи', 'Телефон, почта и адрес в одну строку.'],
    feature: ['Каналы связи', 'Телефон, почта и адрес с крупными значками.'],
    compact: ['Визитка', 'Заголовок рядом с контактами в столбик.'],
  },
  atelier: {
    classic: ['Афиша', 'Широкая фотография коллекции с подписью.'],
    feature: ['Мастерская', 'Снимок слева, рассказ об авторе справа.'],
    compact: ['Деталь', 'Фрагмент изделия рядом с коротким описанием.'],
  },
}
export function layoutOptions(kind: SectionKind) {
  return Object.fromEntries(Object.entries(formats[kind]).map(([id, [label]]) => [id, label])) as Record<
    Style,
    string
  >
}

const library: Record<SectionKind, [typeof ImageIcon, string]> = {
  hero: [ImageIcon, 'Фото, видео или модель в 3D'],
  catalog: [LayoutGrid, 'Товары с ценами и фильтрами'],
  categories: [ListFilter, 'Подборка товаров'],
  try: [Box, 'Размеры, отделка и цена'],
  rooms: [Armchair, 'Интерьер с метками товаров'],
  gallery: [Images, 'Фотографии работ с товарами'],
  benefits: [ListChecks, 'Почему выбирают вашу мастерскую'],
  story: [Type, 'Рассказ о компании или услуге'],
  steps: [ListOrdered, 'Как проходит заказ'],
  reviews: [MessageSquare, 'Мнения покупателей'],
  faq: [CircleHelp, 'Вопросы с раскрывающимися ответами'],
  form: [Calculator, 'Переход к расчёту проекта'],
  contacts: [Phone, 'Телефон, почта и адрес'],
  atelier: [Palette, 'Индивидуальное оформление'],
}
export function preset(kind: SectionKind, layout: Style, model = false) {
  const b = block(kind)
  b.layout = layout
  if (model || kind === 'try') b.mode = 'interactive'
  const entry = { label: '', description: '', image: '', product: '', x: 50, y: 50 }
  if (kind === 'steps')
    b.entries = ['Подберите мебель', 'Укажите размеры и отделку', 'Отправьте проект на расчёт'].map(
      (label) => ({ ...entry, label }),
    )
  if (kind === 'benefits')
    b.entries = ['Примерка в 3D', 'Выбор отделки', 'Предварительная смета'].map((label) => ({
      ...entry,
      label,
    }))
  if (kind === 'faq')
    b.entries = [
      {
        ...entry,
        label: 'Как получить точную стоимость?',
        description: 'Соберите проект, откройте смету и отправьте заявку на расчёт.',
      },
      {
        ...entry,
        label: 'Как выбрать размер?',
        description: 'Измерьте ширину и высоту стены. Оставьте место для открывания дверей.',
      },
      { ...entry, label: 'Как выбрать цвет?', description: 'Сравните варианты отделки в 3D.' },
    ]
  if (kind === 'reviews') b.entries = Array.from({ length: 3 }, () => ({ ...entry }))
  if (kind === 'hero') {
    b.title = 'Мебель по вашим размерам'
    b.button = 'Примерить в 3D'
  }
  if (kind === 'story') {
    b.title = 'Как выбрать размер'
    b.subtitle = 'Измерьте ширину и высоту стены. Уточните, сколько места останется для открытых дверей.'
  }
  if (kind === 'form') {
    b.title = 'Сколько будет стоить ваша мебель?'
    b.button = 'Рассчитать проект'
    if (layout !== 'compact')
      b.subtitle = 'Подберите размеры и отделку в 3D и отправьте проект на расчёт.'
    if (layout === 'classic') {
      b.align = 'center'
      b.look = 'accent'
    }
  }
  if (kind === 'hero' && !model) {
    b.media = 'living'
    b.subtitle = 'Выберите модель и посмотрите, как она впишется в вашу комнату.'
    if (layout === 'classic') b.align = 'center'
  }
  if (kind === 'story' || kind === 'atelier') b.media = 'detail'
  if (kind === 'gallery') {
    b.title = 'Идеи для интерьера'
    b.entries = (['living', 'desk', 'sleep'] as const).map((image) => ({
      ...entry,
      image,
      label: interiors[image],
    }))
  }
  if (kind === 'rooms') {
    b.media = 'living'
    b.title = 'Мебель в интерьере'
    b.button = 'Открыть комнату в 3D'
  }
  if (kind === 'contacts') b.title = 'Свяжитесь с нами'
  if (kind === 'try') b.title = 'Подберите размер и отделку'
  return b
}

function Thumbnail({ block, store }: { block: Block; store: Store }) {
  const { kind, layout } = block
  const ref = useRef<HTMLSpanElement>(null)
  const [body, mount] = useState<HTMLElement>()
  const [visible, show] = useState(false)
  const b = block
  useLayoutEffect(() => {
    const page = body?.firstElementChild as HTMLElement | undefined
    if (!page) return
    const fit = new ResizeObserver(() => {
      page.style.transformOrigin = 'top center'
      page.style.transform = 'scale(' + Math.min(1, 600 / page.offsetHeight) + ')'
    })
    fit.observe(page)
    return () => fit.disconnect()
  }, [body])
  useLayoutEffect(() => {
    const el = ref.current!
    const lazy = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          show(true)
          lazy.disconnect()
        }
      },
      { rootMargin: '320px' },
    )
    lazy.observe(el)
    const size = new ResizeObserver(() => el.style.setProperty('--mini', String(el.clientWidth / 1120)))
    size.observe(el)
    return () => {
      lazy.disconnect()
      size.disconnect()
    }
  }, [])
  return (
    <span ref={ref} className="pf-mini" inert aria-hidden>
      {visible && (
        <iframe
          tabIndex={-1}
          title="Пример блока"
          srcDoc="<!doctype html><html lang='ru'><body></body></html>"
          onLoad={(e) => {
            const doc = e.currentTarget.contentDocument!
            for (const sheet of document.querySelectorAll('link[rel=stylesheet],style'))
              doc.head.append(sheet.cloneNode(true))
            doc.documentElement.style.overflow = 'hidden'
            doc.body.style.background = store.site.paper
            mount(doc.body)
          }}
        />
      )}
      {body &&
        createPortal(
          <div
            className={'pf pf-shop ' + (store.site.theme === 'atelier' ? 'pf-atelier' : '')}
            style={
              {
                ...shopStyle(store.site),
                minHeight: 600,
                display: 'grid',
                alignContent: 'center',
              } as CSSProperties
            }
          >
            <main>
              <section
                data-kind={kind}
                data-showcase={b.showcase}
                data-layout={layout}
                data-look={b.look}
                data-paint={!!(b.background || layoutColors(b))}
                data-align={b.align}
                style={{ ...blockStyle(b), marginBlock: 0 }}
              >
                <DraftBoundary>
                  <Part b={b} s={{ ...store, thumbnail: true }} />
                </DraftBoundary>
              </section>
            </main>
          </div>,
          body,
        )}
    </span>
  )
}
function variants(kind: SectionKind) {
  return (Object.keys(formats[kind]) as Style[])
    .map((layout) => ({ layout, model: false }))
    .concat(kind === 'hero' ? [{ layout: 'classic', model: true }] : [])
}
export function Library({
  store,
  showcase,
  close,
  add,
}: {
  store: Store
  showcase?: boolean
  close: () => void
  add: (b: Block) => void
}) {
  const count = (kind: SectionKind) =>
    variants(kind).length + Number(!!showcase && Object.hasOwn(showcaseNames, kind))
  const options = (kind: SectionKind) => {
    const standard = variants(kind).map(({ layout, model }) => ({
      id: model ? '3d' : layout,
      block: preset(kind, layout, model),
      name: model ? 'Живая модель' : formats[kind][layout][0],
      why: model ? 'На первом экране можно вращать мебель и менять отделку.' : formats[kind][layout][1],
    }))
    if (showcase && Object.hasOwn(showcaseNames, kind)) {
      const key = kind as ShowcaseKind
      standard.push({
        id: 'showcase',
        block: showcaseBlock(key),
        name: showcaseNames[key],
        why:
          kind === 'hero'
            ? 'Четыре отделки. В 3D откроется гостиная из ролика в выбранном цвете.'
            : 'Из базового сайта · ' + library[kind][1],
      })
    }
    return standard
  }
  const [category, choose] = useState<SectionKind | 'all'>()
  const kinds = (Object.keys(library) as SectionKind[]).filter(
    (k) => (k !== 'atelier' || store.site.theme === 'atelier') && (!store.widget || k !== 'rooms'),
  )
  const nav = useRef<HTMLDivElement>(null)
  const last = useRef<string>('')
  useLayoutEffect(() => {
    const el = nav.current!
    el.closest('dialog')!.scrollTop = 0
    if (category) el.querySelector('button')?.focus()
    else if (last.current)
      el.querySelector<HTMLButtonElement>('[data-choice="' + last.current + '"]')?.focus()
  }, [category])
  return (
    <Modal title="Добавить блок" wide close={close}>
      <div ref={nav} className="pf-patterns">
        {!category ? (
          <div className="pf-pattern-categories">
            <button
              className="pf-tile pf-all-blocks"
              data-choice="all"
              aria-label="Все блоки"
              onClick={() => choose('all')}
            >
              <Layers />
              <strong>
                Все блоки{' '}
                <span className="pf-pattern-count">
                  {kinds.reduce((total, k) => total + count(k), 0)}
                </span>
              </strong>
              <small>Посмотреть все макеты</small>
            </button>
            {kinds.map((kind) => {
              const [Icon, detail] = library[kind]
              return (
                <button
                  key={kind}
                  className="pf-tile"
                  data-choice={kind}
                  aria-label={sectionLabels[kind]}
                  onClick={() => choose(kind)}
                >
                  <Icon />
                  <strong>
                    {sectionLabels[kind]} <span className="pf-pattern-count">{count(kind)}</span>
                  </strong>
                  <small>{detail}</small>
                </button>
              )
            })}
          </div>
        ) : (
          <>
            <div className="pf-pattern-nav">
              <button
                onClick={() => {
                  last.current = category
                  choose(undefined)
                }}
              >
                <ArrowLeft />
                Категории
              </button>
              <strong>{category === 'all' ? 'Все блоки' : sectionLabels[category]}</strong>
              <small>Выберите макет для вставки</small>
            </div>
            <div className="pf-pattern-scroll" key={category}>
              {(category === 'all' ? kinds : [category]).map((kind) => (
                <section key={kind}>
                  {category === 'all' && <h3>{sectionLabels[kind]}</h3>}
                  <div className="pf-choices">
                    {options(kind).map(({ id, block, name, why }) => {
                      return (
                        <button
                          className="pf-tile"
                          key={id}
                          aria-label={'Добавить · ' + name}
                          onClick={() => add(block)}
                        >
                          <Thumbnail block={block} store={store} />
                          <strong>
                            {name}
                            <Plus />
                          </strong>
                          <small>{why}</small>
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
