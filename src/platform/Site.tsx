import { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { finishes, uid, type Finish } from '../core/model'
import { type Workplace } from './api'
import { Field, Check, Select, Text } from './common'
import { AssetField } from './Media'
import {
  block,
  contrast,
  defaultLabels,
  sectionLabels,
  type Block,
  type SectionKind,
  type ShopLabel,
} from './schema'
import { Publish } from './Setup'
import './site.css'

export type Designer = Pick<Workplace, 'path' | 'draft' | 'edit' | 'go'> & { theme: string }
export function Site({ w }: { w: Workplace }) {
  return (
    <>
      <div className="pf-row between">
        <p>
          Черновик ·{' '}
          {w.data.company.theme === 'atelier'
            ? 'Atelier, индивидуальная тема'
            : 'Стандартная тема Forma'}
          . Изменения станут видны после публикации.
        </p>
        <button onClick={() => document.getElementById('publish')?.scrollIntoView()}>
          К предпросмотру и публикации
        </button>
      </div>
      <Design w={{ ...w, theme: w.data.company.theme }} />
      <div id="publish">
        <Publish w={w} />
      </div>
    </>
  )
}
function move<T>(rows: T[], from: number, to: number) {
  const copy = rows.slice()
  copy.splice(to, 0, copy.splice(from, 1)[0])
  return copy
}
function BrandFields({ w }: { w: Designer }) {
  const d = w.draft
  return (
    <div className="pf-stack">
      <div className="pf-card pf-stack">
        <h2>Фирменный стиль</h2>
        <div className="pf-split">
          <Field
            label="Название в шапке"
            maxLength={90}
            value={d.name}
            on={(name) => w.edit({ name })}
          />
          <Field label="Главная кнопка" maxLength={160} value={d.cta} on={(cta) => w.edit({ cta })} />
        </div>
        <div className="pf-split">
          <AssetField
            w={w}
            kind="image"
            value={d.logo}
            label="Логотип"
            on={(logo) => w.edit({ logo })}
          />
          <AssetField
            w={w}
            kind="image"
            value={d.icon}
            label="Иконка вкладки"
            on={(icon) => w.edit({ icon })}
          />
        </div>
        <div
          className="pf-style-sample"
          style={{
            background: d.paper,
            color: d.ink,
            fontFamily: d.font === 'Inter' ? 'Inter Variable' : d.font,
          }}
        >
          <strong>{d.name}</strong>
          <span style={{ background: d.accent, color: 'white' }}>{d.cta}</span>
        </div>
        <div className="pf-toolbar">
          <Select
            label="Шрифт"
            value={d.font}
            on={(font) => w.edit({ font })}
            options={{ Inter: 'Inter', Georgia: 'Georgia', Arial: 'Arial' }}
          />
          {(['paper', 'ink', 'accent'] as const).map((k, i) => (
            <Field
              key={k}
              label={['Фон', 'Текст', 'Кнопки'][i]}
              type="color"
              value={d[k]}
              on={(v) => w.edit({ [k]: v })}
            />
          ))}
        </div>
        <p>
          Контраст текста {contrast(d.paper, d.ink).toFixed(1)} к 1 · кнопок{' '}
          {contrast(d.accent, '#ffffff').toFixed(1)} к 1
        </p>
        {Math.min(contrast(d.paper, d.ink), contrast(d.accent, '#ffffff')) < 4.5 && (
          <div className="pf-alert bad">
            Текст плохо читается. Подберите цвета с контрастом 4,5 к 1 или выше.
          </div>
        )}
        <Text label="Текст подвала" value={d.footer} on={(footer) => w.edit({ footer })} />
      </div>
      <details className="pf-card">
        <summary>Подписи кнопок и подсказки</summary>
        <div className="pf-grid">
          {(Object.keys(defaultLabels) as ShopLabel[]).map((k) => (
            <Field
              key={k}
              maxLength={160}
              label={defaultLabels[k]}
              value={d.labels?.[k] || ''}
              placeholder={defaultLabels[k]}
              on={(v) => w.edit({ labels: { ...d.labels, [k]: v } })}
            />
          ))}
        </div>
      </details>
    </div>
  )
}
function Pages({ w }: { w: Designer }) {
  const d = w.draft
  return (
    <div className="pf-stack">
      <section className="pf-card pf-stack">
        <h2>Поиск и соцсети</h2>
        <Field
          label="Заголовок страницы"
          value={d.title}
          maxLength={160}
          placeholder={d.name}
          on={(title) => w.edit({ title })}
        />
        <Text
          label="Описание для поиска"
          value={d.description}
          maxLength={380}
          on={(description) => w.edit({ description })}
        />
        <AssetField
          w={w}
          label="Обложка для соцсетей"
          kind="image"
          value={d.cover}
          on={(cover) => w.edit({ cover })}
        />
        <p>
          В поиске доступны опубликованные страницы. Черновики, личные кабинеты и проекты закрыты от
          индексации.
        </p>
      </section>
      <div className="pf-card pf-stack">
        <h2>Страницы в подвале</h2>
        <p>
          Только текст, без скриптов и HTML. Политику и согласие покупателя можно изменить в настройках
          витрины.
        </p>
        {d.pages.map((page, i) => {
          const patch = (delta: Partial<typeof page>) =>
            w.edit({ pages: d.pages.map((v) => (v === page ? { ...page, ...delta } : v)) })
          return (
            <div className="pf-stack pf-card" key={page.id}>
              <div className="pf-toolbar">
                <Field
                  label="Название страницы"
                  maxLength={160}
                  value={page.title}
                  on={(title) => patch({ title })}
                />
                <button
                  disabled={!i}
                  aria-label="Поднять страницу"
                  onClick={() => w.edit({ pages: move(d.pages, i, i - 1) })}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label="Удалить страницу"
                  onClick={() => {
                    if (confirm('Убрать страницу из следующей версии?'))
                      w.edit({ pages: d.pages.filter((x) => x !== page) })
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <Text
                label="Текст страницы"
                rows={6}
                value={page.body}
                on={(body) => patch({ body })}
                maxLength={30000}
              />
              <small>/page/{page.id}</small>
            </div>
          )
        })}
        <button
          disabled={d.pages.length >= 30}
          onClick={() =>
            w.edit({ pages: [...d.pages, { id: uid(), title: 'Новая страница', body: '' }] })
          }
        >
          <Plus />
          Добавить страницу
        </button>
      </div>
    </div>
  )
}
export function Design({ w }: { w: Designer }) {
  const [mode, show] = useState('blocks'),
    [kind, choose] = useState<SectionKind>('story')
  const rows = w.draft.blocks
  const [id, select] = useState(rows[0]?.id)
  const current = rows.find((b) => b.id === id)
  const set = (blocks: Block[]) => w.edit({ blocks })
  const patch = (data: Partial<Block>) => set(rows.map((b) => (b.id === id ? { ...b, ...data } : b)))
  const focus = (id: string) => {
    select(id)
    if (innerWidth < 900)
      requestAnimationFrame(() => document.querySelector('.pf-block-settings')?.scrollIntoView())
  }
  const create = (b: Block, at: number) => {
    const copy = rows.slice()
    copy.splice(at, 0, b)
    set(copy)
    focus(b.id)
  }
  const kinds = Object.fromEntries(
    Object.entries(sectionLabels).filter(([k]) => k !== 'atelier' || w.theme === 'atelier'),
  )
  return (
    <>
      <div className="pf-segments">
        {Object.entries({ blocks: 'Секции', brand: 'Стиль', pages: 'Страницы и поиск' }).map(
          ([v, title]) => (
            <button key={v} aria-pressed={mode === v} onClick={() => show(v)}>
              {title}
            </button>
          ),
        )}
      </div>
      {mode === 'brand' ? (
        <BrandFields w={w} />
      ) : mode === 'pages' ? (
        <Pages w={w} />
      ) : (
        <div className="pf-page-builder">
          <section className="pf-card pf-stack">
            <h2>Порядок секций</h2>
            <div className="pf-toolbar">
              <Select<string>
                label="Тип секции"
                options={kinds}
                value={kind}
                on={(v) => choose(v as SectionKind)}
              />
              <button
                aria-label="Добавить секцию"
                className="pf-primary"
                disabled={rows.length >= 60}
                onClick={() =>
                  create(
                    {
                      ...block(kind),
                      ...(kind === 'hero' || kind === 'try' ? { mode: 'interactive' as const } : {}),
                    },
                    rows.length,
                  )
                }
              >
                <Plus />
              </button>
            </div>
            <div className="pf-block-list">
              {rows.map((b, i) => (
                <div key={b.id} className="pf-block-tab" data-active={b.id === id}>
                  <button className="pf-link" onClick={() => focus(b.id)} aria-pressed={b.id === id}>
                    <small>
                      {i + 1} · {sectionLabels[b.kind]} {b.hidden ? '· скрыт' : ''}
                    </small>
                    {b.title || 'Без заголовка'}
                  </button>
                  <div className="pf-row">
                    <button
                      aria-label={'Поднять ' + b.title}
                      disabled={!i}
                      onClick={() => set(move(rows, i, i - 1))}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      aria-label={'Опустить ' + b.title}
                      disabled={i === rows.length - 1}
                      onClick={() => set(move(rows, i, i + 1))}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      aria-label={(b.hidden ? 'Показать ' : 'Скрыть ') + b.title}
                      onClick={() => set(rows.map((r) => (r === b ? { ...r, hidden: !r.hidden } : r)))}
                    >
                      {b.hidden ? <EyeOff /> : <Eye />}
                    </button>
                    <button
                      aria-label={'Копировать ' + b.title}
                      disabled={rows.length >= 60}
                      onClick={() => create({ ...structuredClone(b), id: uid(), menu: '' }, i + 1)}
                    >
                      <Copy />
                    </button>
                    <button
                      aria-label={'Удалить ' + b.title}
                      onClick={() => {
                        if (confirm('Убрать секцию из черновика?')) {
                          const next = rows.filter((r) => b !== r)
                          set(next)
                          if (b.id === id) select(next[Math.max(i - 1, 0)]?.id)
                        }
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
          {current ? (
            <BlockSettings key={id} w={w} b={current} patch={patch} />
          ) : (
            <p>Выберите или добавьте секцию</p>
          )}
        </div>
      )}
    </>
  )
}

type Settings = { w: Designer; b: Block; patch: (v: Partial<Block>) => void }
function BlockSettings({ w, b, patch }: Settings) {
  const products = w.draft.products.filter((p) => p.status === 'available')
  const hero = b.kind === 'hero',
    interactive = b.kind === 'try' || hero
  const many = ['catalog', 'categories', 'rooms'].includes(b.kind)
  const entries = [
    'rooms',
    'gallery',
    'story',
    'benefits',
    'reviews',
    'faq',
    'steps',
    'atelier',
  ].includes(b.kind)
  const first = products.find((p) => p.id === b.products[0]) || products[0]
  const available = Object.fromEntries(products.map((p) => [p.id, p.name + ' · ' + p.sku]))
  const finishesList = Object.fromEntries((first?.finishes || []).map((f) => [f, finishes[f][0]]))
  const all = b.products.length ? b.products[0] : ''
  const video = hero && b.mode === 'video'
  const product = all && !available[all] ? undefined : first
  const showMedia =
    (hero && b.mode !== 'interactive') ||
    (!interactive && !many && b.kind !== 'faq') ||
    b.kind === 'rooms'
  const updateProduct = (id: string) =>
    patch({ products: id ? [id] : [], width: 0, finish: undefined, variant: undefined, frames: [] })
  const variant = product?.variants.find((v) => v.id === b.variant)
  const title = sectionLabels[b.kind]
  return (
    <section className="pf-card pf-stack pf-block-settings">
      <div className="pf-row between">
        <h2>{title}</h2>
        <Check checked={!b.hidden} on={(v) => patch({ hidden: !v })}>
          Показывать
        </Check>
      </div>
      <div className="pf-split">
        <Field
          label="Ссылка в меню"
          placeholder="Без пункта меню"
          value={b.menu}
          maxLength={160}
          on={(menu) => patch({ menu })}
        />
        <Select
          label="Оформление"
          value={b.look}
          on={(look) => patch({ look })}
          options={{ plain: 'На фоне страницы', accent: 'На подложке', split: 'Две колонки' }}
        />
      </div>
      <Field label="Заголовок секции" maxLength={160} value={b.title} on={(title) => patch({ title })} />
      <Text label="Описание секции" value={b.subtitle} on={(subtitle) => patch({ subtitle })} />
      <Field
        label="Подпись кнопки"
        value={b.button}
        on={(button) => patch({ button })}
        maxLength={160}
        placeholder={interactive || many || b.kind === 'form' ? w.draft.cta : 'Без кнопки'}
      />
      {(b.menu.length > 20 || b.button.length > 36) && (
        <p className="pf-alert">Длинная подпись может не поместиться на телефоне.</p>
      )}
      {hero && (
        <Select
          label="Первый экран"
          value={b.mode}
          options={{
            photo: 'Фотография',
            video: 'Видео с постером',
            interactive: 'Интерактивное изделие',
          }}
          on={(mode) => patch({ mode, media: '', frames: [], poster: '', link: '' })}
        />
      )}
      {((!interactive && !['catalog', 'categories'].includes(b.kind)) ||
        (hero && b.mode !== 'interactive')) && (
        <Field
          type="url"
          label="Внешняя ссылка для кнопки"
          maxLength={300}
          value={b.link}
          on={(link) => patch({ link })}
          placeholder="https://…"
          help="Если оставить пустой, откроется редактор Forma с выбранным товаром."
        />
      )}
      {showMedia && (
        <AssetField
          w={w}
          kind={video ? 'video' : 'image'}
          label={video ? 'Видео MP4' : b.kind === 'rooms' ? 'Фото комнаты' : 'Изображение'}
          value={b.media}
          on={(media) => patch({ media })}
        />
      )}
      {video && (
        <AssetField
          w={w}
          kind="image"
          label="Постер ролика"
          value={b.poster}
          on={(poster) => patch({ poster })}
        />
      )}
      {many ? (
        <>
          <h3>{b.kind === 'rooms' ? 'Состав комнаты' : 'Показывать изделия'}</h3>
          <small>
            {b.kind === 'rooms'
              ? 'Товары будут расставлены с учётом их размеров. На фотографии можно расставить метки.'
              : 'Пустой список включает весь доступный каталог.'}
          </small>
          {b.products
            .filter((id) => !available[id])
            .map((id) => (
              <button key={id} onClick={() => patch({ products: b.products.filter((p) => p !== id) })}>
                Убрать недоступный товар {id.slice(0, 8)}
              </button>
            ))}
          <div className="pf-stack">
            {products.map((p) => (
              <Check
                key={p.id}
                checked={b.products.includes(p.id)}
                on={(v) =>
                  patch({ products: v ? [...b.products, p.id] : b.products.filter((id) => id !== p.id) })
                }
              >
                {available[p.id]}
              </Check>
            ))}
          </div>
        </>
      ) : (
        <Select
          label="Основное изделие"
          value={all}
          on={updateProduct}
          options={{
            '': 'Первый доступный товар',
            ...(all && !available[all] ? { [all]: 'Недоступен · выберите замену' } : {}),
            ...available,
          }}
        />
      )}
      {interactive && (
        <>
          <div className="pf-row">
            <button onClick={() => w.go('catalog')}>Выбрать конструкцию</button>
            <button onClick={() => w.go('media')}>Загрузить GLB</button>
          </div>
          {product && (
            <div className="pf-grid">
              {product.variants.length > 0 && (
                <Select
                  label="Стартовый вариант"
                  value={b.variant || ''}
                  options={{
                    '': 'По умолчанию',
                    ...Object.fromEntries(
                      product.variants
                        .filter((v) => v.enabled)
                        .map((v) => [v.id, v.sku + ' · ' + v.name]),
                    ),
                  }}
                  on={(variant) => patch({ variant: variant || undefined, finish: undefined, width: 0 })}
                />
              )}
              {!variant?.finish && (!video || !b.frames.length) && (
                <Select<string>
                  label="Стартовая отделка"
                  value={b.finish || ''}
                  on={(f) => patch({ finish: f ? (f as Finish) : undefined })}
                  options={{ '': 'Как в каталоге', ...finishesList }}
                />
              )}
              {!variant?.w && product.template !== 'glb' && product.w.max > product.w.min && (
                <Field
                  type="number"
                  label="Ширина на старте, мм"
                  min={product.w.min}
                  max={product.w.max}
                  step={product.w.step}
                  value={b.width || ''}
                  placeholder={String(product.w.value)}
                  on={(v) => patch({ width: +v })}
                  help={product.w.min + '–' + product.w.max + ' · шаг ' + product.w.step}
                />
              )}
            </div>
          )}
        </>
      )}
      {video && first && (
        <>
          <h3>Отделки в ролике</h3>
          <p>
            Оставьте пустым для обычного ролика. Для демонстрации материалов укажите время каждого
            перехода по возрастанию. Первый кадр начинается с нуля.
          </p>
          {b.media && (
            <video
              controls
              playsInline
              muted
              preload="metadata"
              style={{ width: '100%' }}
              src={'/api/' + w.path + '/media/' + b.media + '/web'}
            />
          )}
          {b.frames.map((f, i) => {
            const set = (v: Partial<typeof f>) =>
              patch({ frames: b.frames.map((r, j) => (i === j ? { ...f, ...v } : r)) })
            return (
              <div key={i} className="pf-toolbar">
                <Field
                  label="Время, с"
                  type="number"
                  min={0}
                  step=".01"
                  value={f.time}
                  on={(v) => set({ time: +v })}
                />
                <Select<Finish>
                  label="Материал в кадре"
                  value={f.finish}
                  on={(finish) => set({ finish })}
                  options={finishesList as Record<Finish, string>}
                />
                <button
                  aria-label="Убрать кадр"
                  onClick={() => patch({ frames: b.frames.filter((r) => r !== f) })}
                >
                  <Trash2 />
                </button>
              </div>
            )
          })}
          <button
            disabled={b.frames.length >= 20 || !!variant?.finish}
            onClick={() =>
              patch({
                finish: undefined,
                frames: [
                  ...b.frames,
                  {
                    time: b.frames.length ? b.frames.at(-1)!.time + 1 : 0,
                    finish: first.finishes[b.frames.length % first.finishes.length],
                  },
                ],
              })
            }
          >
            <Plus />
            Добавить кадр
          </button>
        </>
      )}
      {entries && <Entries w={w} b={b} patch={patch} />}
    </section>
  )
}
function Entries({ w, b, patch }: Settings) {
  const room = b.kind === 'rooms'
  const options = Object.fromEntries(
    w.draft.products
      .filter((p) => p.status === 'available' && (!room || b.products.includes(p.id)))
      .map((p) => [p.id, p.name + ' · ' + p.sku]),
  )
  const [active, pick] = useState(0)
  return (
    <>
      <h3>{room ? 'Метки на фотографии' : b.kind === 'faq' ? 'Вопросы и ответы' : 'Карточки секции'}</h3>
      {room && b.media && (
        <>
          <p>
            Выберите метку, затем нажмите на нужное место фотографии или введите координаты в процентах.
          </p>
          <div
            className="pf-marker-map"
            onClick={(e) => {
              if (e.target !== e.currentTarget.querySelector('img')) return
              const rect = e.currentTarget.getBoundingClientRect()
              patch({
                entries: b.entries.map((r, i) =>
                  active === i
                    ? {
                        ...r,
                        x: Math.round(((e.clientX - rect.x) * 100) / rect.width),
                        y: Math.round(((e.clientY - rect.y) * 100) / rect.height),
                      }
                    : r,
                ),
              })
            }}
          >
            <img src={'/api/' + w.path + '/media/' + b.media + '/web'} alt="Размещение меток" />
            {b.entries.map((r, i) => (
              <button
                key={i}
                aria-pressed={i === active}
                onClick={() => pick(i)}
                style={{ left: r.x + '%', top: r.y + '%' }}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </>
      )}
      {b.entries.map((entry, i) => {
        const edit = (delta: Partial<typeof entry>) =>
          patch({ entries: b.entries.map((r, j) => (j === i ? { ...entry, ...delta } : r)) })
        return (
          <div className="pf-card pf-stack" key={i}>
            <div className="pf-row between">
              {room ? (
                <button aria-pressed={active === i} onClick={() => pick(i)}>
                  Метка {i + 1}
                </button>
              ) : (
                <b>№ {i + 1}</b>
              )}
              <div className="pf-row">
                <button
                  aria-label="Поднять карточку"
                  disabled={!i}
                  onClick={() => patch({ entries: move(b.entries, i, i - 1) })}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label="Удалить карточку"
                  onClick={() => {
                    patch({ entries: b.entries.filter((r) => r !== entry) })
                    pick(0)
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <Field
              label={b.kind === 'faq' ? 'Вопрос' : b.kind === 'reviews' ? 'Автор' : 'Подпись'}
              value={entry.label}
              maxLength={160}
              on={(label) => edit({ label })}
            />
            {room ? (
              <div className="pf-split">
                {(['x', 'y'] as const).map((axis) => (
                  <Field
                    type="number"
                    key={axis}
                    min={0}
                    max={100}
                    label={axis === 'x' ? 'Слева, %' : 'Сверху, %'}
                    value={entry[axis]}
                    on={(v) => edit({ [axis]: +v })}
                  />
                ))}
              </div>
            ) : (
              <Text
                label={b.kind === 'faq' ? 'Ответ' : 'Текст карточки'}
                rows={2}
                value={entry.description}
                on={(description) => edit({ description })}
              />
            )}
            {b.kind !== 'faq' && (
              <>
                {!room && (
                  <AssetField
                    w={w}
                    kind="image"
                    label="Фотография карточки"
                    value={entry.image}
                    on={(image) => edit({ image })}
                  />
                )}
                <Select
                  label="Связанный товар"
                  value={entry.product}
                  on={(product) => edit({ product })}
                  options={{
                    '': 'Не выбрано',
                    ...(entry.product && !options[entry.product]
                      ? { [entry.product]: 'Недоступен' }
                      : {}),
                    ...options,
                  }}
                />
              </>
            )}
          </div>
        )
      })}
      <button
        disabled={b.entries.length >= 50}
        onClick={() => {
          pick(b.entries.length)
          patch({
            entries: [
              ...b.entries,
              { label: '', description: '', product: '', image: '', x: 50, y: 50 },
            ],
          })
        }}
      >
        <Plus />
        {room ? 'Добавить метку' : 'Добавить карточку'}
      </button>
    </>
  )
}
