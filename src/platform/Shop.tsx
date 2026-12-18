import { BlockContent, ButtonIcon, GraphicImage } from '../landing/BlockContent'
import { ShowcaseBlock, ContactLinks } from './ShowcaseBlock'
import { Modal as ContactDialog } from '../landing/ShowDialog'
import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Rotate3d,
  X,
} from 'lucide-react'
import { api, message } from './api'
import { Feedback, Field, Select } from './common'
import {
  defaultLabels,
  sectionLabels,
  labelAmount,
  layoutColors,
  withCover,
  type Block,
  type PublicProduct,
  type Showroom,
  type Quote,
} from './schema'
import { catalog, normalize } from '../core/catalog'
import { Contacts } from './Intake'
import { palette } from './products'
import { finishes, type Finish, type Item } from '../core/model'
import { axisNames, axes, dimension, productItem, roomWith } from './products'
import { editorUrl, photo, picked, storefront, type Store } from './shopContext'
import { connectWidget } from './widget'
import { track, tracking } from './tracking'
import { SubjectRequest } from './subject'

export async function openShop(root: HTMLElement, slug?: string) {
  const key = slug ? undefined : location.hash.slice(1)
  const data = await api<Showroom>(
    slug ? 'store/' + slug + '/site' : 'preview',
    slug ? undefined : { key },
  )
  const s = storefront(data, key)
  document.title = data.title || data.name
  if (data.icon) {
    const link = document.createElement('link')
    link.rel = 'icon'
    link.href = s.media(data.icon)
    document.head.append(link)
  }
  const params = new URLSearchParams(location.search)
  if (slug && params.has('continue')) {
    const { OpenCopy } = await import('./Continue')
    const { bindDrafts } = await import('../core/drafts')
    const { blankProject, checkProject } = await import('./products')
    bindDrafts(data.company, blankProject(data), (p) =>
      checkProject(p, data.company, data.products, data.models),
    )
    createRoot(root).render(<OpenCopy s={s} />)
    return
  }
  const embed = location.pathname.endsWith('/embed')
  const widget = (embed || key) && params.get('widget')
  if (widget) {
    const layout = data.widgets?.find((w) => w.id === widget && w.enabled)
    if (!layout) throw Error('Виджет отключён. Свяжитесь с компанией, чтобы получить ссылку на расчёт.')
    s.widget = true
    s.site = { ...data, blocks: layout.blocks }
    if (!key) s.handoff = tracking(s).session
    connectWidget(s)
  }
  if (
    location.pathname.endsWith('/edit') ||
    (embed && !widget) ||
    location.pathname.endsWith('/form') ||
    (key && params.has('edit'))
  ) {
    const { openEditor } = await import('./Editor')
    await openEditor(root, s)
    connectWidget(s)
    return
  }
  if (s.widget && !key) {
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      seen.disconnect()
      track(
        s,
        'visit',
        s.site.blocks.find((b) => b.kind === 'try')?.products[0] || s.site.products[0]?.id,
      )
    })
    seen.observe(root)
  } else if (!location.pathname.endsWith('/privacy')) track(s, 'visit')
  createRoot(root).render(<Shop store={s} />)
}

function labels(s: Store) {
  return {
    ...defaultLabels,
    ...Object.fromEntries(Object.entries(s.site.labels || {}).filter(([, v]) => v)),
  } as typeof defaultLabels
}
function Turntable({ item, img, s }: { item: Item; img: string; s: Store }) {
  const wrapper = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const instance = useRef<ReturnType<typeof import('../landing/viewer').mountPreview> | undefined>(
    undefined,
  )
  const [ready, set] = useState(false),
    [active, enable] = useState(false),
    [open, doors] = useState(false)
  const prev = useRef(0)
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => enable(e.isIntersecting), { rootMargin: '250px' })
    observer.observe(wrapper.current!)
    return () => observer.disconnect()
  }, [])
  const value = useRef(item)
  value.current = item
  useEffect(() => {
    if (!active) return
    let cancelled = false
    const element = canvas.current!
    const lost = () => set(false)
    element.addEventListener('webglcontextlost', lost)
    import('../landing/viewer')
      .then(({ mountPreview }) => {
        if (cancelled) return
        const renderer = mountPreview(
          element,
          document.createElement('div'),
          () => set(true),
          true,
          s,
          () => set(false),
        )
        instance.current = renderer
        renderer.update({ ...value.current, y: 0 }, false)
      })
      .catch(() => set(false))
    return () => {
      cancelled = true
      instance.current?.dispose()
      instance.current = undefined
      set(false)
      element.removeEventListener('webglcontextlost', lost)
    }
  }, [active])
  useEffect(() => instance.current?.update({ ...item, y: 0 }, open), [item, open])
  return (
    <div ref={wrapper} className="pf-turn">
      {(!ready || s.design) && (
        <img style={{ display: ready ? 'none' : undefined }} src={img} alt="Превью изделия" />
      )}
      <canvas
        ref={canvas}
        tabIndex={ready ? 0 : -1}
        aria-label="Вращайте модель пальцем или стрелками"
        style={{ opacity: ready ? 1 : 0 }}
        onPointerDown={(e) => {
          prev.current = e.clientX
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            instance.current?.rotate((e.clientX - prev.current) / 90)
            prev.current = e.clientX
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
            instance.current?.rotate(e.key === 'ArrowRight' ? 0.2 : -0.2)
        }}
      />
      {ready && (
        <div className="pf-row">
          <button aria-label={labels(s).rotate} onClick={() => instance.current?.rotate(0.7)}>
            <Rotate3d />
          </button>
          {item.mode !== 'none' && (
            <button data-edit={open ? 'label:close' : 'label:open'} onClick={() => doors(!open)}>
              {open ? labels(s).close : labels(s).open}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
function Swatches({
  values,
  current,
  choose,
}: {
  values: Finish[]
  current?: Finish
  choose: (f: Finish) => void
}) {
  return (
    <div className="pf-row pf-swatches">
      {values.map((f) => (
        <button
          key={f}
          title={finishes[f][0]}
          aria-label={finishes[f][0]}
          aria-pressed={current === f}
          className="pf-swatch"
          onClick={() => choose(f)}
          style={{ '--finish': finishes[f][1] } as CSSProperties}
        />
      ))}
      <span>{current ? finishes[current][0] : 'Исходный материал'}</span>
    </div>
  )
}
function Try({ s, p, b }: { s: Store; p: PublicProduct; b: Block }) {
  const [id, choose] = useState(p.id)
  const options = s.site.products.filter((v) => b.products.includes(v.id))
  const current = options.find((v) => v.id === id) || p
  return (
    <TryProduct
      key={current.id}
      s={s}
      p={current}
      b={current === p ? b : { ...b, finish: undefined, width: 0, variant: undefined }}
      chooser={
        options.length > 1 && (
          <Select
            label="Модель"
            value={current.id}
            on={choose}
            options={Object.fromEntries(options.map((v) => [v.id, v.name + ' · ' + v.sku]))}
          />
        )
      }
    />
  )
}
function TryProduct({
  s,
  p,
  b,
  chooser,
}: {
  s: Store
  p: PublicProduct
  b: Block
  chooser: React.ReactNode
}) {
  const params = new URLSearchParams()
  if (b.finish) params.set('finish', b.finish)
  if (b.width) params.set('w', String(b.width))
  if (b.variant) params.set('variant', b.variant)
  const [item, select] = useState(() => picked(s, p, params))
  const [quote, update] = useState<Quote>(),
    [error, fail] = useState('')
  useEffect(() => {
    if (s.design) return
    update(undefined)
    fail('')
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const r = await s.estimate(roomWith(s.site, [item]), controller.signal)
        if (!controller.signal.aborted) update(r.quote)
      } catch (e) {
        if (!controller.signal.aborted) fail(message(e))
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [item])
  const isStatic = item.asset || catalog[item.sku].fixed
  const variant = p.variants.find((v) => v.id === item.variant)
  return (
    <div
      className="pf-shop-try"
      inert={s.design}
      onChangeCapture={() => track(s, 'interact', p.id)}
      onPointerDownCapture={(e) => {
        if ((e.target as Element).closest('canvas,button,input,select')) track(s, 'interact', p.id)
      }}
      onKeyDownCapture={(e) => {
        if (e.key !== 'Tab') track(s, 'interact', p.id)
      }}
    >
      <div className="pf-stack">
        <div className="pf-kicker">
          <span data-edit="part:category:label">{b.parts?.category?.label || p.category}</span> ·{' '}
          {variant?.sku || p.sku}
        </div>
        {b.kind === 'hero' ? <h1>{b.title || p.name}</h1> : <h2>{b.title || p.name}</h2>}
        <p>{b.subtitle || p.description}</p>
        {chooser}
        <b>
          <span data-edit="part:model:label">{b.parts?.model?.label || p.name}</span> ·{' '}
          <span>{[item.w, item.h, item.d].join(' × ')}&nbsp;мм</span>
        </b>
        {!!p.variants.length && (
          <Select
            label={labels(s).variant}
            value={item.variant || ''}
            options={Object.fromEntries(p.variants.map((v) => [v.id, v.name]))}
            on={(v) => select(productItem(p, s.site.models, v))}
          />
        )}
        {!variant?.finish && (!item.asset || p.slots.length > 0) && (
          <Swatches
            current={item.asset && !Object.keys(item.slots || {}).length ? undefined : item.body}
            values={palette(p, 'bodyFinishes').filter(
              (f) => !item.asset || p.slots.some((s) => s.finishes.includes(f)),
            )}
            choose={(f) => {
              const next = productItem(p, s.site.models, item.variant, f)
              select(
                isStatic
                  ? next
                  : normalize({
                      ...item,
                      body: f,
                      front: f,
                      doors: item.doors.map((d) => ({ ...d, mat: f })),
                    }),
              )
            }}
          />
        )}
        {item.asset && !variant?.finish && !!Object.keys(item.slots || {}).length && (
          <button onClick={() => select(productItem(p, s.site.models, item.variant))}>
            Исходный материал
          </button>
        )}
        {!isStatic &&
          !s.site.limited &&
          dimension(p, 'w', item.variant).max > dimension(p, 'w', item.variant).min && (
            <label className="pf-field">
              <span>
                <span data-edit="label:width">{labels(s).width}</span> · {item.w} мм
              </span>
              <input
                type="range"
                min={dimension(p, 'w', item.variant).min}
                max={dimension(p, 'w', item.variant).max}
                step={dimension(p, 'w', item.variant).step}
                value={item.w}
                onChange={(e) => select(normalize({ ...item, w: +e.target.value }))}
              />
            </label>
          )}
        <div className="pf-row">
          <Actions s={s} b={b} href={editorUrl(s, p, item)} />
          {!s.key && !s.design && (
            <a href={editorUrl(s, p, item).replace('/edit?', '/form?')} {...openOutsideWidget(s)}>
              Быстрый расчёт
            </a>
          )}
          <strong>
            {s.design
              ? labelAmount(p.base)
              : quote
                ? labelAmount(quote.items[0].amount)
                : error
                  ? ''
                  : 'Расчёт…'}
          </strong>
        </div>
        <Feedback error={error} />
      </div>
      {s.thumbnail ? (
        <div className="pf-turn">
          <img src={photo(s, p)} alt={p.name} />
        </div>
      ) : (
        <Turntable item={item} s={s} img={item.asset ? s.media(item.asset, 'poster') : photo(s, p)} />
      )}
    </div>
  )
}
function openOutsideWidget(s: Store) {
  return s.widget && !s.design && !s.key ? { target: '_blank', rel: 'noopener noreferrer' } : {}
}
function ShelfControls({ row, count }: { row: React.RefObject<HTMLDivElement | null>; count: number }) {
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const el = row.current
    if (!el) return
    const update = () => {
      const start = el.scrollLeft < 1
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
      setEdges((old) => (old.start === start && old.end === end ? old : { start, end }))
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    update()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [row, count])
  function move(direction: number) {
    const el = row.current
    if (!el || el.childElementCount < 2) return
    const step =
      el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left
    el.scrollBy({
      left: direction * step,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  if (edges.start && edges.end) return null
  return (
    <div className="pf-row pf-shelf-nav">
      <button
        type="button"
        aria-label="Предыдущий товар"
        disabled={edges.start}
        onClick={() => move(-1)}
      >
        <ArrowLeft />
      </button>
      <button type="button" aria-label="Следующий товар" disabled={edges.end} onClick={() => move(1)}>
        <ArrowRight />
      </button>
    </div>
  )
}
function Goods({ s, b }: { s: Store; b: Block }) {
  const [q, set] = useState(''),
    [category, choose] = useState('')
  const row = useRef<HTMLDivElement>(null)
  const offers = s.site.products.filter((p) => !b.products.length || b.products.includes(p.id))
  const filters = new Map<string, string>()
  for (const p of offers) if (!filters.has(p.category)) filters.set(p.category, 'filter-' + p.id)
  const groupKey = (name: string) => filters.get(name)!
  const filterName = (name: string) => b.parts?.[groupKey(name)]?.label || name
  const list = offers.filter(
    (p) =>
      (!category || p.category === category) &&
      [p.name, p.sku, p.category, b.parts?.['item-' + p.id]?.label, filterName(p.category)]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()),
  )
  const good = (p: PublicProduct) => {
    const key = 'item-' + p.id,
      part = b.parts?.[key]
    return (
      <a {...openOutsideWidget(s)} href={editorUrl(s, p)} key={p.id} data-card={key} className="pf-good">
        <img
          data-edit={'part:' + key + ':image'}
          loading="lazy"
          src={part?.image ? s.media(part.image) : photo(s, p)}
          alt=""
        />
        <div>
          <h3 data-edit={'part:' + key + ':label'}>{part?.label || p.name}</h3>
          {(part?.description ?? p.description) && (
            <span data-edit={'part:' + key + ':description'}>{part?.description ?? p.description}</span>
          )}
          {p.sku && <small>{p.sku}</small>}
          <div className="pf-row between">
            <strong>{labelAmount(p.base)}</strong>
            <span data-edit="button">
              {b.button || s.site.cta}{' '}
              <ButtonIcon>
                <ArrowUpRight />
              </ButtonIcon>
            </span>
          </div>
        </div>
      </a>
    )
  }
  return (
    <div className="pf-stack" inert={s.design}>
      <h2>{b.title}</h2>
      {b.subtitle && <p>{b.subtitle}</p>}
      <div className="pf-row">
        <button data-edit="label:all" aria-pressed={!category} onClick={() => choose('')}>
          {labels(s).all}
        </button>
        {Array.from(new Set(offers.map((p) => p.category))).map((c) => (
          <button
            data-edit={'part:' + groupKey(c) + ':label'}
            key={c}
            aria-pressed={c === category}
            onClick={() => choose(c)}
          >
            {filterName(c)}
          </button>
        ))}
        {offers.length > 3 && <Field type="search" label={labels(s).search} value={q} on={set} />}
      </div>
      <div ref={row} className="pf-goods">
        {b.kind === 'categories' && b.layout === 'feature'
          ? Array.from(new Set(list.map((p) => p.category))).map((c) => (
              <div key={c} className="pf-department">
                <h3 data-edit={'part:' + groupKey(c) + ':label'}>{filterName(c)}</h3>
                <div className="pf-goods">{list.filter((p) => p.category === c).map(good)}</div>
              </div>
            ))
          : list.map(good)}
      </div>
      {b.kind === 'categories' && b.layout === 'compact' && list.length > 1 && (
        <ShelfControls row={row} count={list.length} />
      )}
      {!list.length && <p>{labels(s).nothing}</p>}
    </div>
  )
}
function Actions({ s, b, href }: { s: Store; b: Block; href: string }) {
  const extra = b.hideButton ? undefined : b.second
  const destination = s.site.blocks.find(
    (x) =>
      !x.hidden &&
      (x.kind === extra?.target || (extra?.target === 'catalog' && x.kind === 'categories')),
  )
  const editor = b.link ? editorUrl(s) : href
  function formUrl() {
    const u = new URL(editor, location.href)
    if (s.key) u.searchParams.set('simple', '1')
    else u.pathname = s.base + '/form'
    return u.pathname + u.search + u.hash
  }
  const url =
    extra?.target === 'phone'
      ? 'tel:' + s.site.phone
      : extra?.target === 'form'
        ? formUrl()
        : extra?.target === 'editor'
          ? editor
          : '#' + (destination?.id || '')
  const direct = b.kind === 'hero' || b.kind === 'try'
  return (
    <>
      {!b.hideButton && (
        <a
          {...openOutsideWidget(s)}
          data-edit="button"
          className={'pf-btn ' + (b.outline ? 'pf-outline' : 'pf-primary')}
          href={href}
        >
          {direct && <ButtonIcon>{!b.link ? <Box /> : undefined}</ButtonIcon>}
          {b.button || s.site.cta}
          {!direct && (
            <ButtonIcon>
              <ArrowUpRight />
            </ButtonIcon>
          )}
        </a>
      )}
      {extra && (
        <a
          data-edit="second"
          className={'pf-btn ' + (b.outline ? 'pf-primary' : 'pf-outline')}
          href={url}
          {...(['editor', 'form'].includes(extra.target) ? openOutsideWidget(s) : {})}
          onClick={
            destination
              ? (e) => {
                  e.preventDefault()
                  e.currentTarget.ownerDocument.getElementById(destination.id)?.scrollIntoView()
                }
              : undefined
          }
        >
          <ButtonIcon slot="second" />
          {extra.label}
        </a>
      )}
    </>
  )
}
function Hero({ s, p, b }: { s: Store; p: PublicProduct; b: Block }) {
  const vid = useRef<HTMLVideoElement>(null)
  const video = b.mode === 'video'
  const [mat, select] = useState(b.finish || b.frames[0]?.finish || p.finishes[0])
  const [play, playing] = useState(false)
  const poster = video ? s.media(b.poster) : b.media ? s.media(b.media) : b.noPhoto ? '' : photo(s, p)
  const params = new URLSearchParams({ finish: mat })
  if (b.variant) params.set('variant', b.variant)
  if (b.width) params.set('w', String(b.width))
  return (
    <div className="pf-shop-hero" inert={s.design}>
      {video && b.media ? (
        <video
          data-edit="video"
          ref={vid}
          poster={poster}
          muted
          loop
          playsInline
          autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches}
          preload="metadata"
          src={s.media(b.media)}
          onPlaying={() => playing(true)}
          onPause={() => playing(false)}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime
            const f = b.frames.filter((x) => x.time <= t).at(-1)
            if (f) select(f.finish)
          }}
        />
      ) : (
        poster && <img data-edit="media" src={poster} alt={b.media || video ? '' : p.name} />
      )}
      <div className="pf-stack">
        <h1>{b.title}</h1>
        <p>{b.subtitle}</p>
        {video && !!b.frames.length && (
          <Swatches
            current={mat}
            values={[...new Set(b.frames.map((x) => x.finish))]}
            choose={(f) => {
              const el = vid.current!
              el.pause()
              el.currentTime = b.frames.find((x) => x.finish === f)!.time
              select(f)
            }}
          />
        )}
        <div className="pf-row">
          <Actions s={s} b={b} href={s.design ? '#' : b.link || editorUrl(s, p, picked(s, p, params))} />
          {video && b.media && (
            <button
              onClick={() => {
                const v = vid.current!
                if (play) v.pause()
                else v.play().catch(() => playing(false))
              }}
            >
              <span data-edit={play ? 'label:pause' : 'label:play'}>
                {play ? labels(s).pause : labels(s).play}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
export function Part({ b, s }: { b: Block; s: Store }) {
  return (
    <BlockContent.Provider value={{ block: b, media: s.media, design: s.design }}>
      <BlockBody b={b} s={s} />
    </BlockContent.Provider>
  )
}
function BlockBody({ b, s }: { b: Block; s: Store }) {
  const p = s.site.products.find((p) => p.id === b.products[0]) || s.site.products[0]
  if (b.showcase) return <ShowcaseBlock b={b} s={s} />
  if (!p) return null
  if (
    s.design &&
    b.kind !== 'hero' &&
    ['faq', 'reviews', 'benefits', 'steps', 'gallery'].includes(b.kind) &&
    !b.entries.length
  )
    return (
      <div className="pf-empty-section">
        <h2>{b.title}</h2>Добавьте карточки, чтобы показать блок на сайте
      </div>
    )
  if (b.kind === 'hero')
    return b.mode === 'interactive' ? (
      <Try s={s} p={p} b={b} />
    ) : (
      <Hero s={s} p={p} b={withCover(b, s.site.products)} />
    )
  if (b.kind === 'catalog' || b.kind === 'categories') return <Goods s={s} b={b} />
  if (b.kind === 'try') return <Try s={s} p={p} b={b} />
  if (['faq', 'reviews', 'benefits', 'steps', 'gallery'].includes(b.kind) && !b.entries.length)
    return null
  const url =
    b.link ||
    editorUrl(s, b.kind === 'rooms' ? undefined : p, undefined, b.kind === 'rooms' ? b.id : undefined)
  return (
    <div className="pf-stack" inert={s.design}>
      {b.title && <h2>{b.title}</h2>}
      {b.subtitle && <p className="pf-prose">{b.subtitle}</p>}
      {s.design && !b.media && b.layout && ['story', 'rooms', 'atelier'].includes(b.kind) && (
        <div className="pf-pins pf-photo-slot">Перетащите фото сюда</div>
      )}
      {b.media && (
        <div className="pf-pins">
          <img data-edit="media" loading="lazy" src={s.media(b.media)} alt={b.title} />
          {b.kind === 'rooms' &&
            b.entries.map((entry, i) => {
              const product = s.site.products.find((p) => p.id === entry.product)
              return (
                product && (
                  <a
                    key={i}
                    data-edit={'entry:' + i + ':label'}
                    aria-label={entry.label || product.name}
                    style={{ left: entry.x + '%', top: entry.y + '%' }}
                    href={editorUrl(s, product)}
                  >
                    {b.layout === 'compact' ? i + 1 : entry.label || product.name}
                  </a>
                )
              )
            })}
        </div>
      )}
      {b.kind === 'rooms' && b.layout === 'compact' && b.media && (
        <div className="pf-row pf-pin-list">
          {b.entries.map((entry, i) => {
            const item = s.site.products.find((p) => p.id === entry.product)
            return (
              item && (
                <a data-edit={'entry:' + i + ':label'} key={i} href={editorUrl(s, item)}>
                  <b>{i + 1}</b>
                  {entry.label || item.name}
                </a>
              )
            )
          })}
        </div>
      )}
      {b.kind === 'contacts' && (
        <div className="pf-row pf-contacts">
          {s.site.phone && (
            <a data-edit="phone" href={'tel:' + s.site.phone}>
              <Phone /> {s.site.phone}
            </a>
          )}
          {s.site.email && (
            <a data-edit="email" href={'mailto:' + s.site.email}>
              {b.layout === 'feature' && <Mail />}
              {s.site.email}
            </a>
          )}
          {s.site.address && (
            <span data-edit="address">
              {b.layout === 'feature' && <MapPin />}
              {s.site.address}
            </span>
          )}
          {[s.site.chat, s.site.secondChat].map(
            (chat) =>
              chat && (
                <a
                  data-edit={s.site.secondChat ? undefined : 'label:contact'}
                  key={chat}
                  href={chat}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {b.layout === 'feature' && <MessageCircle />}
                  {s.site.secondChat
                    ? chat.startsWith('https://wa.me/')
                      ? 'WhatsApp'
                      : 'Telegram'
                    : labels(s).contact}
                </a>
              ),
          )}
        </div>
      )}
      {b.kind === 'form' && !s.site.accepting && !s.site.preview && (
        <p>Приём проектов временно приостановлен. Можно посмотреть каталог и сохранить проект.</p>
      )}
      {b.kind === 'faq' ? (
        <div className="pf-questions">
          {b.entries.map((e, i) => (
            <details key={i} open={s.design || b.layout === 'compact'}>
              <summary data-edit={'entry:' + i + ':label'}>{e.label}</summary>
              <p data-edit={'entry:' + i + ':description'}>{e.description}</p>
            </details>
          ))}
        </div>
      ) : (
        b.kind !== 'rooms' &&
        !!b.entries.length && (
          <div className="pf-grid">
            {b.entries.map((e, i) => {
              const product = s.site.products.find((p) => p.id === e.product)
              return (
                <article data-card={'entry-' + i} key={i} className="pf-stack">
                  {e.image && (
                    <img
                      data-edit={'entry:' + i + ':image'}
                      loading="lazy"
                      src={s.media(e.image)}
                      alt={e.label}
                    />
                  )}
                  {b.kind === 'steps' && <small>{String(i + 1).padStart(2, '0')}</small>}
                  {b.kind === 'reviews' && b.layout ? (
                    <>
                      <blockquote data-edit={'entry:' + i + ':description'}>
                        {e.description || (s.design && 'Здесь появится текст отзыва покупателя.')}
                      </blockquote>
                      <h3 data-edit={'entry:' + i + ':label'}>
                        {e.label || (s.design && 'Имя покупателя')}
                      </h3>
                    </>
                  ) : (
                    <>
                      <h3 data-edit={'entry:' + i + ':label'}>{e.label}</h3>
                      <p data-edit={'entry:' + i + ':description'}>{e.description}</p>
                    </>
                  )}
                  {s.design && !e.image && b.kind === 'gallery' && (
                    <div data-edit={'entry:' + i + ':image'} className="pf-photo-slot">
                      Выберите фото и товар в карточке
                    </div>
                  )}
                  {s.design && b.kind === 'reviews' && !b.layout && !e.description && (
                    <small>Добавьте отзыв в карточке</small>
                  )}
                  {product && (
                    <a {...openOutsideWidget(s)} href={editorUrl(s, product)}>
                      <span data-edit={'part:item-' + product.id + ':label'}>
                        {b.parts?.['item-' + product.id]?.label || product.name}
                      </span>{' '}
                      <ButtonIcon slot={'item-' + product.id}>
                        <ArrowUpRight />
                      </ButtonIcon>
                    </a>
                  )}
                </article>
              )
            })}
          </div>
        )
      )}
      {!b.hideButton &&
        (b.button ||
          b.hideButton === false ||
          b.second ||
          ['rooms', 'form', 'atelier'].includes(b.kind)) && (
          <div className="pf-row">
            <Actions s={s} b={b} href={url} />
          </div>
        )}
    </div>
  )
}
type CanvasControls = {
  editor: ReactNode
  header: (node: Element) => void
  selected: string
  overlay: (b: Block, index: number) => ReactNode
  insert: (position: number) => void
}
export function blockStyle(input: Block) {
  const colors = layoutColors(input)
  const b = {
    ...input,
    background: input.background || colors?.background,
    foreground: input.foreground || colors?.foreground,
  }
  return {
    '--brand': b.accent,
    '--ink': b.foreground,
    '--paper': b.background,
    '--section-bg': b.background,
    '--section-ink': b.foreground,
    '--shade':
      b.mode === 'photo' && !b.media && b.noPhoto
        ? 0
        : b.shade === undefined
          ? undefined
          : b.shade / 100,
    textAlign: b.align,

    color: b.foreground,
    '--justify': b.align === 'right' ? 'flex-end' : b.align === 'center' ? 'center' : 'flex-start',
  } as CSSProperties
}
export function shopStyle(site: Showroom) {
  return {
    '--brand': site.accent,
    '--ink': site.ink,
    '--paper': site.paper,
    fontFamily: site.font === 'Inter' ? 'Inter Variable, Arial, sans-serif' : site.font,
  } as CSSProperties
}
export function Shop({ store: s, canvas }: { store: Store; canvas?: CanvasControls }) {
  const site = s.site
  const [menu, toggle] = useState(false)
  const [contacts, showContacts] = useState(false)
  const contactCta =
    site.contactCta && (site.phone || site.email || site.chat || site.secondChat || site.address)
  const fragment = !!s.widget
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!menu) return
    document.querySelector<HTMLElement>('#shop-menu a')?.focus()
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        toggle(false)
        menuButton.current?.focus()
      }
    }
    function outside(e: Event) {
      if (e.target instanceof Node && !menuButton.current?.closest('header')?.contains(e.target))
        toggle(false)
    }
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [menu])
  const previewPage = s.key ? new URLSearchParams(location.search).get('page') : null
  const policy = location.pathname.endsWith('/privacy') || previewPage === 'privacy'
  const page = site.pages.find(
    (p) => location.pathname.endsWith('/page/' + p.id) || previewPage === p.id,
  )
  const style = shopStyle(site)
  useEffect(() => {
    const id = s.key && new URLSearchParams(location.search).get('section')
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [s.key])
  const home = s.base || '/'
  return (
    <div
      className={
        'pf pf-shop ' + (canvas ? 'pf-canvas ' : '') + (site.theme === 'atelier' ? 'pf-atelier' : '')
      }
      data-widget={fragment}
      data-base={site.contactCta}
      style={style}
    >
      {canvas?.editor}
      {!site.preview && !site.accepting && !canvas && <Contacts site={site} />}
      {site.preview && !canvas && (window.self === window.top || site.examples) && (
        <div className="pf-preview">
          {site.examples
            ? 'Пример каталога · товары и цены условные'
            : 'Предпросмотр · заявки и SMS отключены'}
        </div>
      )}
      {!fragment && (
        <header
          onClickCapture={
            canvas
              ? (e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  canvas.header(e.target as Element)
                }
              : undefined
          }
        >
          <div className="pf-row between">
            <a data-site="name" className="pf-shop-brand" href={s.key ? '/preview#' + s.key : home}>
              {site.logo ? (
                <img data-site="logo" alt="" src={s.media(site.logo)} />
              ) : (
                site.contactCta && <img data-site="logo" alt="" src="/mark.svg" />
              )}
              {site.name}
            </a>
            <nav id="shop-menu" data-open={menu}>
              {site.blocks
                .filter((b) => b.menu && !b.hidden)
                .map((b) => (
                  <a
                    data-site={'menu:' + b.id}
                    key={b.id}
                    href={s.key ? '/preview?section=' + b.id + '#' + s.key : home + '#' + b.id}
                    onClick={(e) => {
                      toggle(false)
                      if (s.key && !page && !policy) {
                        e.preventDefault()
                        document.getElementById(b.id)?.scrollIntoView()
                      }
                    }}
                  >
                    {b.menu}
                  </a>
                ))}
            </nav>
            {contactCta ? (
              <button
                data-site="cta"
                className="pf-btn pf-primary"
                onClick={() => {
                  toggle(false)
                  showContacts(true)
                }}
              >
                {site.cta}{' '}
                <GraphicImage value={site.headerIcon} media={s.media} field="headerIcon">
                  <ArrowUpRight />
                </GraphicImage>
              </button>
            ) : (
              <a data-site="cta" className="pf-btn pf-primary" href={editorUrl(s)}>
                <GraphicImage value={site.headerIcon} media={s.media} field="headerIcon" />
                {site.contactCta && site.cta === 'Связаться' ? 'Открыть в 3D' : site.cta}
              </a>
            )}
            <button
              ref={menuButton}
              aria-controls="shop-menu"
              className="pf-shop-menu"
              aria-label={labels(s).menu}
              aria-expanded={menu}
              onClick={() => toggle(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </header>
      )}
      {contacts && (
        <div className="pf-showcase">
          <ContactDialog kind="contact-modal" close={() => showContacts(false)}>
            <h2 id="modal-title">Связаться с нами</h2>
            <ContactLinks site={site} />
          </ContactDialog>
        </div>
      )}
      <main>
        {policy || page ? (
          <section className="pf-stack pf-content-page">
            <h1>{page?.title || labels(s).privacyTitle}</h1>
            <div className="pf-prose">{page?.body || site.privacy}</div>
            {policy && !s.key && !site.preview && <SubjectRequest shop={site.slug} />}
          </section>
        ) : (
          site.blocks.map((b, index) => (
            <section
              key={b.id}
              id={b.id}
              data-kind={b.kind}
              data-showcase={b.showcase}
              data-layout={b.layout}
              data-look={b.look}
              data-align={b.align}
              data-reverse={b.reverse}
              data-paint={!!(b.background || layoutColors(b))}
              style={blockStyle(b)}
              data-active={canvas && canvas.selected === b.id}
            >
              {canvas?.overlay(b, index)}
              {canvas && b.hidden ? (
                <div className="pf-concealed">{b.title || sectionLabels[b.kind]} · скрыт</div>
              ) : (
                <Part
                  key={canvas ? [b.products[0], b.variant, b.finish, b.width].join(':') : undefined}
                  s={s}
                  b={b}
                />
              )}
              {canvas && site.blocks.length < (s.widget ? 12 : 60) && (
                <button
                  className="pf-insert"
                  aria-label={'Добавить после блока ' + (index + 1)}
                  onClick={() => canvas.insert(index + 1)}
                >
                  +
                </button>
              )}
            </section>
          ))
        )}
      </main>
      {!fragment && (
        <footer
          onClickCapture={
            canvas
              ? (e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  canvas.header(e.target as Element)
                }
              : undefined
          }
        >
          <div className="pf-row between">
            <strong data-site="name">{site.name}</strong>
            {site.phone && (
              <a data-site="phone" href={'tel:' + site.phone}>
                {site.phone}
              </a>
            )}
            <a
              data-site="label:privacy"
              href={s.key ? '/preview?page=privacy#' + s.key : s.base + '/privacy'}
            >
              {labels(s).privacy}
            </a>
            {site.pages.map((page) => (
              <a
                data-site={'page:' + page.id}
                href={s.key ? '/preview?page=' + page.id + '#' + s.key : s.base + '/page/' + page.id}
                key={page.id}
              >
                {page.title}
              </a>
            ))}
          </div>
          {site.footer && <p data-site="footer">{site.footer}</p>}
        </footer>
      )}
    </div>
  )
}
