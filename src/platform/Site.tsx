import { useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Plus,
  Trash2,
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
  Layers,
  Monitor,
  Smartphone,
  Minimize2,
  Maximize2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Undo2,
  Redo2,
  ChevronDown,
  PanelLeft,
  PanelRight,
  Video,
} from 'lucide-react'
import { finishes, uid, type Finish } from '../core/model'
import { type Workplace } from './api'
import { SiteCanvas } from './SiteCanvas'
import { Field, Check, Select, Text, Modal } from './common'
import { SiteAsset, AssetDialog } from './SiteAsset'
import { InspectorColor } from './InspectorColor'
import { useDesignHistory } from './useDesignHistory'
import {
  block,
  contrast,
  defaultLabels,
  sectionLabels,
  type Block,
  type SectionKind,
  type ShopLabel,
} from './schema'
import { Preview } from './Preview'
import { Publish } from './Setup'
import './site.css'

export type Designer = Pick<Workplace, 'path' | 'draft' | 'edit' | 'go'> & {
  theme: string
  canUpload?: boolean
  widget?: boolean
  preview?: (data?: Partial<Designer['draft']>) => void
}
export function Site({ w }: { w: Workplace }) {
  return (
    <>
      <div className="pf-row between pf-design-note">
        <p>
          {w.data.company.theme === 'atelier' ? 'Atelier, индивидуальная тема. ' : ''}Дважды нажмите на
          текст, чтобы изменить его. Фото или видео можно перетащить на обложку.
        </p>
        <div className="pf-row">
          <Preview w={w} target="site" />
          <button onClick={() => document.getElementById('publish')?.scrollIntoView()}>
            К публикации
          </button>
        </div>
      </div>
      <Design w={{ ...w, theme: w.data.company.theme, canUpload: w.data.access.upload }} />
      <div id="publish">
        <Publish compact w={w} />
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
    <>
      <Group label="Шапка сайта" expanded>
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
          <SiteAsset w={w} kind="image" value={d.logo} label="Логотип" on={(logo) => w.edit({ logo })} />
          <SiteAsset
            w={w}
            kind="image"
            value={d.icon}
            label="Иконка вкладки"
            on={(icon) => w.edit({ icon })}
          />
        </div>
      </Group>
      <Group label="Шрифт и цвета" expanded>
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
        <Select
          label="Шрифт"
          value={d.font}
          on={(font) => w.edit({ font })}
          options={{ Inter: 'Inter', Georgia: 'Georgia', Arial: 'Arial' }}
        />
        {(['paper', 'ink', 'accent'] as const).map((k, i) => (
          <InspectorColor
            key={k}
            label={['Фон', 'Текст', 'Кнопки'][i]}
            value={d[k]}
            draft={d}
            preview={(v) => w.preview?.(v ? { [k]: v } : undefined)}
            change={(v) => w.edit({ [k]: v })}
          />
        ))}
        <p>
          Контраст текста {contrast(d.paper, d.ink).toFixed(1)} к 1 · кнопок{' '}
          {contrast(d.accent, '#ffffff').toFixed(1)} к 1
        </p>
        {Math.min(contrast(d.paper, d.ink), contrast(d.accent, '#ffffff')) < 4.5 && (
          <div className="pf-alert bad">
            Текст плохо читается. Подберите цвета с контрастом 4,5 к 1 или выше.
          </div>
        )}
      </Group>
      <Group label="Подвал">
        <Text label="Текст подвала" value={d.footer} on={(footer) => w.edit({ footer })} />
      </Group>
      <Group label="Подписи кнопок и подсказки">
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
      </Group>
    </>
  )
}
function Pages({ w }: { w: Designer }) {
  const d = w.draft
  return (
    <>
      <Group label="Поиск и соцсети" expanded>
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
        <SiteAsset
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
      </Group>
      <Group label="Страницы в подвале" hint={String(d.pages.length)} expanded>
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
      </Group>
    </>
  )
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
function preset(kind: SectionKind) {
  const b = block(kind)
  if (kind === 'hero' || kind === 'try') b.mode = 'interactive'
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
    ]
  if (kind === 'reviews' || kind === 'gallery') b.entries = [entry]
  if (kind === 'hero') {
    b.title = 'Мебель по вашим размерам'
    b.button = 'Примерить в 3D'
  }
  if (kind === 'story') {
    b.title = 'Как выбрать размер'
    b.subtitle = 'Измерьте ширину и высоту стены. Уточните, сколько места останется для открытых дверей.'
  }
  return b
}
function Library({ w, close, add }: { w: Designer; close: () => void; add: (b: Block) => void }) {
  return (
    <Modal title="Добавить блок" wide close={close}>
      <div className="pf-library">
        {(Object.keys(library) as SectionKind[])
          .filter((k) => (k !== 'atelier' || w.theme === 'atelier') && (!w.widget || k !== 'rooms'))
          .map((kind) => {
            const [Icon, description] = library[kind]
            return (
              <button key={kind} aria-label={sectionLabels[kind]} onClick={() => add(preset(kind))}>
                <Icon />
                <strong>{sectionLabels[kind]}</strong>
                <small>{description}</small>
              </button>
            )
          })}
      </div>
    </Modal>
  )
}

export function Design({ w: source }: { w: Designer }) {
  const { w, sample, undo, redo } = useDesignHistory(source)
  const [asset, request] = useState<{ id: string; kind: 'image' | 'video'; file?: File }>()
  const [mode, show] = useState('blocks')
  const rows = w.draft.blocks
  const [id, select] = useState(rows.find((b) => !b.hidden)?.id || rows[0]?.id)
  const [mobile, phone] = useState(() => innerWidth < 740)
  const [wide, expand] = useState(false)
  const [at, insert] = useState<number>()
  const [reveal, scroll] = useState(0)
  const [order, reorder] = useState(false)
  const i = Math.max(
    0,
    rows.findIndex((b) => b.id === id),
  )
  const current = rows[i]
  const target = rows.find((row) => row.id === asset?.id)
  const set = (blocks: Block[]) => w.edit({ blocks })
  const patch = (data: Partial<Block>) => set(rows.map((b) => (b === current ? { ...b, ...data } : b)))
  function focus(next: string) {
    if (next === 'brand') show('brand')
    else {
      select(next)
      show('blocks')
    }
    expand(false)
    reorder(false)
  }
  function jump(next: string) {
    focus(next)
    scroll((n) => n + 1)
  }
  function create(b: Block, position: number) {
    const copy = rows.slice()
    copy.splice(position, 0, b)
    set(copy)
    insert(undefined)
    jump(b.id)
  }
  function changeOrder(from: number, to: number) {
    set(move(rows, from, to))
    jump(rows[from].id)
  }
  return (
    <div
      className="pf-studio"
      data-wide={wide}
      onKeyDown={(e) => {
        if (
          !(e.ctrlKey || e.metaKey) ||
          e.altKey ||
          (e.target as HTMLElement).closest('input, textarea, select, dialog')
        )
          return
        if (e.code !== 'KeyZ' && e.code !== 'KeyY') return
        e.preventDefault()
        if (e.shiftKey || e.code === 'KeyY') redo?.()
        else undo?.()
      }}
    >
      <div className="pf-studio-tools">
        <button
          className="pf-primary"
          disabled={rows.length >= (w.widget ? 12 : 60)}
          onClick={() => insert(current ? i + 1 : 0)}
        >
          <Plus />
          Добавить блок
        </button>
        <button onClick={() => reorder(true)}>
          <Layers />
          Блоки · {rows.length}
        </button>
        <div className="pf-history">
          <button
            title="Отменить правку (Ctrl+Z)"
            aria-label="Отменить правку"
            disabled={!undo}
            onClick={undo}
          >
            <Undo2 />
          </button>
          <button
            title="Повторить правку (Ctrl+Shift+Z)"
            aria-label="Повторить правку"
            disabled={!redo}
            onClick={redo}
          >
            <Redo2 />
          </button>
        </div>
        <div className="pf-devices">
          <button
            title="Компьютер"
            aria-label="Компьютер"
            aria-pressed={!mobile}
            onClick={() => phone(false)}
          >
            <Monitor />
          </button>
          <button title="Телефон" aria-label="Телефон" aria-pressed={mobile} onClick={() => phone(true)}>
            <Smartphone />
          </button>
          <button
            title={wide ? 'Показать настройки' : 'Развернуть макет'}
            aria-label={wide ? 'Показать настройки' : 'Развернуть макет'}
            aria-pressed={wide}
            onClick={() => expand(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <div className="pf-stage">
        <SiteCanvas
          w={sample ? { ...w, draft: { ...w.draft, ...sample } } : w}
          asset={(id, kind, file) => {
            focus(id)
            request({ id, kind, file })
          }}
          text={(id, data) => set(rows.map((row) => (row.id === id ? { ...row, ...data } : row)))}
          mobile={mobile}
          selected={mode === 'blocks' ? current?.id : ''}
          pick={focus}
          insert={insert}
          reveal={reveal}
        />
        <aside className="pf-inspector" hidden={wide} aria-label="Настройки сайта">
          {!w.widget && (
            <div className="pf-segments pf-mode">
              {Object.entries({ blocks: 'Блок', brand: 'Стиль сайта', pages: 'Страницы' }).map(
                ([k, v]) => (
                  <button key={k} aria-pressed={mode === k} onClick={() => show(k)}>
                    {v}
                  </button>
                ),
              )}
            </div>
          )}
          <div className="pf-properties" key={mode + current?.id}>
            {mode === 'brand' ? (
              <BrandFields w={w} />
            ) : mode === 'pages' ? (
              <Pages w={w} />
            ) : current ? (
              <>
                <div className="pf-reorder">
                  <h2>{sectionLabels[current.kind]}</h2>
                  <button
                    title="Выше"
                    aria-label="Поднять блок"
                    disabled={!i}
                    onClick={() => changeOrder(i, i - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    title="Ниже"
                    aria-label="Опустить блок"
                    disabled={i === rows.length - 1}
                    onClick={() => changeOrder(i, i + 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    title="Скопировать"
                    aria-label="Копировать блок"
                    disabled={rows.length >= (w.widget ? 12 : 60)}
                    onClick={() => create({ ...structuredClone(current), id: uid(), menu: '' }, i + 1)}
                  >
                    <Copy />
                  </button>
                  <button
                    title={current.hidden ? 'Показать' : 'Скрыть'}
                    aria-label={current.hidden ? 'Показать блок' : 'Скрыть блок'}
                    onClick={() => patch({ hidden: !current.hidden })}
                  >
                    {current.hidden ? <EyeOff /> : <Eye />}
                  </button>
                  <button
                    className="pf-danger"
                    title="Удалить"
                    aria-label="Удалить блок"
                    onClick={() => {
                      if (!confirm('Убрать блок из черновика?')) return
                      const next = rows.filter((b) => b !== current)
                      set(next)
                      jump(next[Math.max(0, i - 1)]?.id)
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
                <BlockSettings w={w} b={current} patch={patch} />
              </>
            ) : (
              <button onClick={() => insert(0)}>Выбрать первый блок</button>
            )}
          </div>
        </aside>
      </div>
      {asset && target && (
        <AssetDialog
          w={w}
          kind={asset.kind}
          file={asset.file}
          label={
            asset.kind === 'video'
              ? 'Видео на обложке'
              : target.kind === 'hero'
                ? 'Фото на обложке'
                : 'Изображение'
          }
          value={asset.kind === 'image' && target.mode === 'video' ? target.poster : target.media}
          close={() => request(undefined)}
          on={(media) => {
            const mode = asset.kind === 'video' ? 'video' : 'photo'
            const next = target.kind === 'hero' ? switchMode(target, mode) : {}
            if (media !== target.media || next.mode)
              set(rows.map((row) => (row === target ? { ...row, ...next, media, frames: [] } : row)))
            request(undefined)
          }}
        />
      )}
      {at !== undefined && <Library w={w} close={() => insert(undefined)} add={(b) => create(b, at)} />}
      {order && (
        <Modal title="Блоки страницы" close={() => reorder(false)}>
          <div className="pf-stack pf-blocks">
            <button
              disabled={rows.length >= (w.widget ? 12 : 60)}
              onClick={() => {
                reorder(false)
                insert(0)
              }}
            >
              <Plus />
              Вставить в начало
            </button>
            {rows.map((b, n) => (
              <div key={b.id} className="pf-row">
                <button aria-pressed={current === b} onClick={() => jump(b.id)}>
                  <small>
                    {n + 1} · {sectionLabels[b.kind]}
                    {b.hidden ? ' · скрыт' : ''}
                  </small>
                  {b.title}
                </button>
                <button
                  aria-label={'Поднять ' + b.title}
                  disabled={!n}
                  onClick={() => set(move(rows, n, n - 1))}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label={'Опустить ' + b.title}
                  disabled={n === rows.length - 1}
                  onClick={() => set(move(rows, n, n + 1))}
                >
                  <ArrowDown />
                </button>
              </div>
            ))}
            <button
              disabled={rows.length >= (w.widget ? 12 : 60)}
              onClick={() => {
                reorder(false)
                insert(rows.length)
              }}
            >
              <Plus />
              Вставить в конец
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

type Settings = { w: Designer; b: Block; patch: (v: Partial<Block>) => void }
function Group({
  label,
  hint,
  expanded = false,
  children,
  className = '',
}: {
  label: string
  hint?: ReactNode
  expanded?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <details className={'pf-fold ' + className} open={expanded}>
      <summary
        onClick={(e) => {
          const group = e.currentTarget.parentElement as HTMLDetailsElement
          requestAnimationFrame(() => {
            const panel = group.closest('.pf-properties')
            if (!panel || !group.open) return
            const box = panel.getBoundingClientRect()
            const { top, bottom } = group.getBoundingClientRect()
            const sticky = panel.querySelector('.pf-reorder')?.clientHeight ?? 0
            panel.scrollTop += Math.max(0, Math.min(bottom - box.bottom + 8, top - box.top - sticky))
          })
        }}
      >
        <ChevronDown />
        {label}
        {hint && <small>{hint}</small>}
      </summary>
      <div className="pf-fold-body">{children}</div>
    </details>
  )
}

function switchMode(b: Block, mode: Block['mode']): Partial<Block> {
  if (b.mode === mode) return {}
  return {
    mode,
    media: mode === 'photo' ? b.poster : '',
    frames: [],
    poster: mode === 'video' && b.mode === 'photo' ? b.media : '',
    link: mode === 'interactive' ? '' : b.link,
    foreground: b.mode === 'interactive' || mode === 'interactive' ? undefined : b.foreground,
  }
}
function Layout({ w, b, patch }: Settings) {
  const hero = b.kind === 'hero'
  const video = hero && b.mode === 'video'
  const model = b.kind === 'try' || (hero && b.mode === 'interactive')
  const showMedia = hero ? !model : !['catalog', 'categories', 'try', 'faq'].includes(b.kind)
  return (
    <>
      <div className="pf-prop-row">
        <span>Выравнивание</span>
        <div className="pf-control pf-justify" role="group" aria-label="Выравнивание текста">
          {(
            [
              ['left', 'Слева', AlignLeft],
              ['center', 'По центру', AlignCenter],
              ['right', 'Справа', AlignRight],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              aria-pressed={(b.align || 'left') === v}
              title={label}
              aria-label={label}
              onClick={() => patch({ align: v })}
            >
              <Icon />
            </button>
          ))}
        </div>
      </div>
      {hero && (
        <div className="pf-prop-row pf-hero-mode">
          <span>Обложка</span>
          <div className="pf-control" role="group" aria-label="Первый экран">
            {(
              [
                ['interactive', '3D', Box],
                ['photo', 'Фото', ImageIcon],
                ['video', 'Видео', Video],
              ] as const
            ).map(([v, label, Icon]) => (
              <button
                key={v}
                aria-pressed={b.mode === v}
                onClick={() => {
                  if (b.mode !== v) patch(switchMode(b, v))
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {model && (
        <div className="pf-prop-row">
          <span title="На экранах компьютеров">
            Модель <Monitor />
          </span>
          <div className="pf-control" role="group" aria-label="Положение модели на компьютере">
            <button
              aria-pressed={!!b.reverse}
              aria-label="Модель слева"
              onClick={() => patch({ reverse: true })}
            >
              <PanelLeft /> Слева
            </button>
            <button
              aria-pressed={!b.reverse}
              aria-label="Модель справа"
              onClick={() => patch({ reverse: false })}
            >
              <PanelRight /> Справа
            </button>
          </div>
        </div>
      )}
      {!model && !hero && (
        <Select
          label="Оформление"
          value={b.look}
          on={(look) => patch({ look })}
          options={{ plain: 'На фоне страницы', accent: 'На подложке', split: 'Две колонки' }}
        />
      )}
      {showMedia && (
        <SiteAsset
          w={w}
          kind={video ? 'video' : 'image'}
          label={video ? 'Видео MP4' : b.kind === 'rooms' ? 'Фото комнаты' : 'Изображение'}
          value={b.media}
          on={(media) => {
            if (media !== b.media) patch({ media, ...(video ? { frames: [] } : {}) })
          }}
        />
      )}
      {video && (
        <>
          <SiteAsset
            w={w}
            kind="image"
            label="Постер ролика"
            value={b.poster}
            on={(poster) => patch({ poster })}
          />
          {!b.poster && <small>Выберите фото для тех, у кого видео не запускается автоматически.</small>}
        </>
      )}
      {hero && !model && (
        <label className="pf-shade">
          Затемнение
          <input
            type="range"
            min={0}
            max={90}
            aria-label="Затемнение фона, %"
            value={b.shade ?? 52}
            onChange={(e) => patch({ shade: +e.target.value })}
          />
          <output>{b.shade ?? 52}%</output>
        </label>
      )}
    </>
  )
}
function Colors({ w, b, patch }: Settings) {
  const photo = b.kind === 'hero' && b.mode !== 'interactive'
  const d = w.draft
  // Match the default 93% paper tint applied to the hero and inset sections in shop.css.
  const tint =
    b.kind === 'hero'
      ? '#876e50'
      : b.kind === 'try' || b.look === 'accent'
        ? b.foreground || d.ink
        : undefined
  const background = tint
    ? '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(
            parseInt(d.paper.slice(i, i + 2), 16) * 0.93 + parseInt(tint.slice(i, i + 2), 16) * 0.07,
          )
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : d.paper
  const values = {
    background: b.background || background,
    foreground: b.foreground || (photo ? '#ffffff' : d.ink),
    accent: b.accent || d.accent,
  }
  const keys = ['background', 'foreground', 'accent'] as const
  const custom = keys.some((k) => b[k] && !(photo && k === 'background'))
  return (
    <Group label="Цвета" className="pf-appearance" expanded hint={custom ? 'Свои' : 'По умолчанию'}>
      {keys.map((k, i) =>
        photo && k === 'background' ? null : (
          <InspectorColor
            key={k}
            label={['Фон блока', 'Текст', 'Акцент'][i]}
            draft={d}
            value={values[k]}
            change={(color) => patch({ [k]: color })}
            preview={(color) =>
              w.preview?.(
                color
                  ? { blocks: d.blocks.map((x) => (x === b ? { ...b, [k]: color } : x)) }
                  : undefined,
              )
            }
            reset={b[k] ? () => patch({ [k]: undefined }) : undefined}
          />
        ),
      )}
      {((!photo && contrast(values.background, values.foreground) < 4.5) ||
        contrast(values.accent, '#ffffff') < 4.5) && (
        <small className="pf-red">
          {contrast(values.accent, '#ffffff') < 4.5
            ? 'Белый текст кнопки плохо виден. Попробуйте более тёмный акцент.'
            : 'Текст и фон сливаются. Попробуйте более контрастные цвета.'}
        </small>
      )}
    </Group>
  )
}
function Buttons({ w, b, patch }: Settings) {
  const goods = ['catalog', 'categories'].includes(b.kind)
  const automatic = goods || ['hero', 'try', 'form', 'rooms', 'atelier'].includes(b.kind)
  const visible = !b.hideButton && (automatic || !!b.button || b.hideButton === false)
  const extra = b.second
  return (
    <Group
      className="pf-actions-editor"
      label={goods ? 'Карточка товара' : 'Кнопки'}
      hint={goods ? 'Подпись' : visible ? (extra ? 'Две' : 'Одна') : 'Нет'}
    >
      {!goods && (
        <Check
          checked={visible}
          on={(v) =>
            patch({
              hideButton: !v,
              button: v && !automatic && !b.button ? w.draft.cta : b.button,
              ...(!v ? { second: undefined, outline: false, link: '' } : {}),
            })
          }
        >
          Показать кнопку
        </Check>
      )}
      {(visible || goods) && (
        <>
          <Field
            label="Подпись кнопки"
            value={b.button}
            on={(button) => patch({ button })}
            maxLength={160}
            placeholder={w.draft.cta}
          />
          {!goods && (
            <>
              {b.kind !== 'try' && !(b.kind === 'hero' && b.mode === 'interactive') && (
                <Field
                  type="url"
                  label="Внешняя ссылка для кнопки"
                  maxLength={300}
                  value={b.link}
                  on={(link) => patch({ link })}
                  placeholder="https://…"
                  help="Оставьте пустой, чтобы открыть конфигуратор."
                />
              )}
              {extra ? (
                <>
                  <Field
                    label="Вторая кнопка"
                    value={extra.label}
                    maxLength={160}
                    on={(label) => patch({ second: { ...extra, label } })}
                  />
                  <Select
                    label="Куда ведёт вторая кнопка"
                    value={extra.target}
                    on={(target) => patch({ second: { ...extra, target } })}
                    options={{
                      catalog: 'К каталогу',
                      contacts: 'К контактам',
                      editor: 'В конфигуратор',
                      form: 'В форму без 3D',
                      phone: 'Позвонить',
                    }}
                  />
                  <button onClick={() => patch({ second: undefined })}>Убрать вторую кнопку</button>
                </>
              ) : (
                <button
                  onClick={() =>
                    patch({
                      second: w.draft.blocks.some(
                        (x) => !x.hidden && ['catalog', 'categories'].includes(x.kind),
                      )
                        ? { label: 'Смотреть каталог', target: 'catalog' }
                        : { label: 'Позвонить', target: 'phone' },
                    })
                  }
                >
                  <Plus />
                  Добавить вторую кнопку
                </button>
              )}
              <Check checked={!!b.outline} on={(outline) => patch({ outline })}>
                {extra ? 'Выделить вторую кнопку' : 'Первая кнопка с обводкой'}
              </Check>
            </>
          )}
        </>
      )}
      {(b.button.length > 36 || (b.second?.label.length ?? 0) > 36) && (
        <small>Проверьте длину подписей на телефоне.</small>
      )}
    </Group>
  )
}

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
  const updateProduct = (id: string) =>
    patch({ products: id ? [id] : [], width: 0, finish: undefined, variant: undefined, frames: [] })
  const variant = product?.variants.find((v) => v.id === b.variant)
  return (
    <section className="pf-block-settings">
      {b.hidden && (
        <button className="pf-show-hidden" onClick={() => patch({ hidden: false })}>
          <EyeOff /> Скрыт на сайте · Показать
        </button>
      )}
      <div className="pf-fold-body">
        <Field
          label="Заголовок секции"
          maxLength={160}
          value={b.title}
          on={(title) => patch({ title })}
        />
        <Text
          label="Описание секции"
          rows={2}
          value={b.subtitle}
          on={(subtitle) => patch({ subtitle })}
        />
        <Layout w={w} b={b} patch={patch} />
      </div>
      {entries && (
        <Group
          label={
            b.kind === 'rooms'
              ? 'Метки на фотографии'
              : b.kind === 'faq'
                ? 'Вопросы и ответы'
                : 'Карточки секции'
          }
          hint={String(b.entries.length)}
          expanded
        >
          <Entries w={w} b={b} patch={patch} />
        </Group>
      )}
      <Colors w={w} b={b} patch={patch} />
      <Buttons w={w} b={b} patch={patch} />
      {!w.widget && (
        <Group label="Меню" hint={b.menu || 'Скрыто'}>
          <Field
            label="Ссылка в меню"
            placeholder="Без пункта меню"
            value={b.menu}
            maxLength={160}
            on={(menu) => patch({ menu })}
            help="Оставьте поле пустым, чтобы убрать ссылку из шапки сайта."
          />
          {b.menu.length > 20 && <small>Длинная подпись может не поместиться на телефоне.</small>}
        </Group>
      )}
      <Group
        label={many ? (b.kind === 'rooms' ? 'Состав комнаты' : 'Товары') : 'Изделие'}
        hint={
          many
            ? b.products.length
              ? String(b.products.length)
              : 'Весь каталог'
            : product?.name || 'Выбрать'
        }
      >
        {many ? (
          <>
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
                    patch({
                      products: v ? [...b.products, p.id] : b.products.filter((id) => id !== p.id),
                    })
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
        {(b.kind === 'try' || (hero && b.mode === 'interactive')) && products.length > 1 && (
          <details>
            <summary>Переключение моделей</summary>
            <p>Покупатель сможет выбрать другую модель прямо в блоке.</p>
            {products
              .filter((p) => p.id !== first?.id)
              .map((p) => (
                <Check
                  key={p.id}
                  checked={b.products.includes(p.id)}
                  on={(v) =>
                    patch({
                      products: v
                        ? [...(b.products.length ? b.products : [first.id]), p.id]
                        : b.products.filter((id) => id !== p.id),
                    })
                  }
                >
                  {available[p.id]}
                </Check>
              ))}
          </details>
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
                    on={(variant) =>
                      patch({ variant: variant || undefined, finish: undefined, width: 0 })
                    }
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
      </Group>
      {video && first && (
        <Group label="Отделки в ролике" hint={String(b.frames.length)}>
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
        </Group>
      )}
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
      {room && b.media && (
        <>
          <p>
            Выберите метку, затем нажмите на нужное место фотографии или введите координаты в процентах.
          </p>
          <div
            className="pf-marker-map"
            onClick={(e) => {
              if (active < 0 || e.target !== e.currentTarget.querySelector('img')) return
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
          <div className="pf-card pf-entry" key={i}>
            <div className="pf-row">
              <button aria-expanded={active === i} onClick={() => pick(active === i ? -1 : i)}>
                <ChevronDown />
                <span>
                  {room ? 'Метка ' : ''}
                  {i + 1} · {entry.label || (room ? 'Выберите товар' : 'Без названия')}
                </span>
              </button>
              <button
                aria-label="Поднять карточку"
                disabled={!i}
                onClick={() => {
                  patch({ entries: move(b.entries, i, i - 1) })
                  pick(i - 1)
                }}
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
            {active === i && (
              <div className="pf-stack">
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
                      <SiteAsset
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
