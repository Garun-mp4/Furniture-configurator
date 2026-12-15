import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Box, Menu, Phone, Rotate3d, X } from 'lucide-react'
import { api, message } from './api'
import { Feedback, Field, Select } from './common'
import {
  defaultLabels,
  labelAmount,
  type Block,
  type PublicProduct,
  type Showroom,
  type Quote,
} from './schema'
import { catalog, normalize } from '../core/catalog'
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
  if (
    location.pathname.endsWith('/edit') ||
    location.pathname.endsWith('/embed') ||
    location.pathname.endsWith('/form') ||
    (key && params.has('edit'))
  ) {
    const { openEditor } = await import('./Editor')
    await openEditor(root, s)
    connectWidget(s)
    return
  }
  if (!location.pathname.endsWith('/privacy')) track(s, 'visit')
  await import('./platform.css')
  await import('./shop.css')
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
      {!ready && <img src={img} alt="Превью изделия" />}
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
            <button onClick={() => doors(!open)}>{open ? labels(s).close : labels(s).open}</button>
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
  const params = new URLSearchParams()
  if (b.finish) params.set('finish', b.finish)
  if (b.width) params.set('w', String(b.width))
  if (b.variant) params.set('variant', b.variant)
  const [item, select] = useState(() => picked(s, p, params))
  const [quote, update] = useState<Quote>(),
    [error, fail] = useState('')
  useEffect(() => {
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
    <div className="pf-shop-try">
      <div className="pf-stack">
        <div className="pf-kicker">
          {p.category} · {variant?.sku || p.sku}
        </div>
        {b.kind === 'hero' ? <h1>{b.title || p.name}</h1> : <h2>{b.title || p.name}</h2>}
        <p>{b.subtitle || p.description}</p>
        <b>
          {p.name} · <span>{[item.w, item.h, item.d].join(' × ')}&nbsp;мм</span>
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
            values={p.finishes.filter((f) => !item.asset || p.slots.some((s) => s.finishes.includes(f)))}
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
                {labels(s).width} · {item.w} мм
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
          <a className="pf-btn pf-primary" href={editorUrl(s, p, item)}>
            <Box />
            {b.button || s.site.cta}
          </a>
          <strong>{quote ? labelAmount(quote.items[0].amount) : error ? '' : 'Расчёт…'}</strong>
        </div>
        <Feedback error={error} />
      </div>
      <Turntable item={item} s={s} img={item.asset ? s.media(item.asset, 'poster') : photo(s, p)} />
    </div>
  )
}
function Goods({ s, b }: { s: Store; b: Block }) {
  const [q, set] = useState(''),
    [category, choose] = useState('')
  const offers = s.site.products.filter((p) => !b.products.length || b.products.includes(p.id))
  const list = offers.filter(
    (p) =>
      (!category || p.category === category) &&
      [p.name, p.sku, p.category].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <div className="pf-stack">
      <h2>{b.title}</h2>
      {b.subtitle && <p>{b.subtitle}</p>}
      <div className="pf-row">
        <button aria-pressed={!category} onClick={() => choose('')}>
          {labels(s).all}
        </button>
        {Array.from(new Set(offers.map((p) => p.category))).map((c) => (
          <button key={c} aria-pressed={c === category} onClick={() => choose(c)}>
            {c}
          </button>
        ))}
        {offers.length > 3 && <Field type="search" label={labels(s).search} value={q} on={set} />}
      </div>
      <div className="pf-goods">
        {list.map((p) => (
          <a href={editorUrl(s, p)} key={p.id} className="pf-good">
            <img loading="lazy" src={photo(s, p)} alt={p.name} />
            <div>
              <small>
                {p.category} · {p.sku}
              </small>
              <h3>{p.name}</h3>
              <span>{p.description}</span>
              <div className="pf-row between">
                <strong>{labelAmount(p.base)}</strong>
                <span>
                  {b.button || s.site.cta} <ArrowUpRight />
                </span>
              </div>
            </div>
          </a>
        ))}
      </div>
      {!list.length && <p>{labels(s).nothing}</p>}
    </div>
  )
}
function Hero({ s, p, b }: { s: Store; p: PublicProduct; b: Block }) {
  const vid = useRef<HTMLVideoElement>(null)
  const video = b.mode === 'video'
  const [mat, select] = useState(b.finish || b.frames[0]?.finish || p.finishes[0])
  const [play, playing] = useState(false)
  const poster = video ? s.media(b.poster) : b.media ? s.media(b.media) : photo(s, p)
  const params = new URLSearchParams({ finish: mat })
  if (b.variant) params.set('variant', b.variant)
  if (b.width) params.set('w', String(b.width))
  return (
    <div className="pf-shop-hero">
      {video ? (
        <video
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
        <img src={poster} alt={p.name} />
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
          <a href={b.link || editorUrl(s, p, picked(s, p, params))} className="pf-btn pf-primary">
            <Box />
            {b.button || s.site.cta}
          </a>
          {video && (
            <button
              onClick={() => {
                const v = vid.current!
                if (play) v.pause()
                else v.play().catch(() => playing(false))
              }}
            >
              {play ? labels(s).pause : labels(s).play}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
function Part({ b, s }: { b: Block; s: Store }) {
  const p = s.site.products.find((p) => p.id === b.products[0]) || s.site.products[0]
  if (!p) return null
  if (b.kind === 'hero')
    return b.mode === 'interactive' ? <Try s={s} p={p} b={b} /> : <Hero s={s} p={p} b={b} />
  if (b.kind === 'catalog' || b.kind === 'categories') return <Goods s={s} b={b} />
  if (b.kind === 'try') return <Try s={s} p={p} b={b} />
  if (['faq', 'reviews', 'benefits', 'steps', 'gallery'].includes(b.kind) && !b.entries.length)
    return null
  const url =
    b.link ||
    editorUrl(s, b.kind === 'rooms' ? undefined : p, undefined, b.kind === 'rooms' ? b.id : undefined)
  return (
    <div className="pf-stack">
      {b.title && <h2>{b.title}</h2>}
      {b.subtitle && <p className="pf-prose">{b.subtitle}</p>}
      {b.media && (
        <div className="pf-pins">
          <img loading="lazy" src={s.media(b.media)} alt={b.title} />
          {b.kind === 'rooms' &&
            b.entries.map((entry) => {
              const product = s.site.products.find((p) => p.id === entry.product)
              return (
                product && (
                  <a
                    key={entry.product + entry.x}
                    style={{ left: entry.x + '%', top: entry.y + '%' }}
                    href={editorUrl(s, product)}
                  >
                    {entry.label || product.name}
                  </a>
                )
              )
            })}
        </div>
      )}
      {b.kind === 'contacts' && (
        <div className="pf-row">
          <a href={'tel:' + s.site.phone}>
            <Phone /> {s.site.phone}
          </a>
          <a href={'mailto:' + s.site.email}>{s.site.email}</a>
          {s.site.address}
          {s.site.chat && (
            <a href={s.site.chat} rel="noopener noreferrer" target="_blank">
              {labels(s).contact}
            </a>
          )}
        </div>
      )}
      {b.kind === 'form' && !s.site.accepting && !s.site.preview && (
        <p>Приём проектов временно приостановлен. Можно посмотреть каталог и сохранить проект.</p>
      )}
      {b.kind === 'faq'
        ? b.entries.map((e, i) => (
            <details key={i}>
              <summary>{e.label}</summary>
              <p>{e.description}</p>
            </details>
          ))
        : b.kind !== 'rooms' &&
          !!b.entries.length && (
            <div className="pf-grid">
              {b.entries.map((e, i) => {
                const product = s.site.products.find((p) => p.id === e.product)
                return (
                  <article key={i} className="pf-stack">
                    {e.image && <img loading="lazy" src={s.media(e.image)} alt={e.label} />}
                    {b.kind === 'steps' && <small>0{i + 1}</small>}
                    <h3>{e.label}</h3>
                    <p>{e.description}</p>
                    {product && (
                      <a href={editorUrl(s, product)}>
                        {product.name} <ArrowUpRight />
                      </a>
                    )}
                  </article>
                )
              })}
            </div>
          )}
      {(b.button || ['rooms', 'form', 'atelier'].includes(b.kind)) && (
        <div>
          <a className="pf-btn pf-primary" href={url}>
            {b.button || s.site.cta}
            <ArrowUpRight />
          </a>
        </div>
      )}
    </div>
  )
}
export function Shop({ store: s }: { store: Store }) {
  const site = s.site
  const [menu, toggle] = useState(false)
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
  const style = {
    '--brand': site.accent,
    '--ink': site.ink,
    '--paper': site.paper,
    fontFamily: site.font === 'Inter' ? 'Inter Variable, Arial, sans-serif' : site.font,
  } as CSSProperties
  const home = s.base || '/'
  return (
    <div className={'pf pf-shop ' + (site.theme === 'atelier' ? 'pf-atelier' : '')} style={style}>
      {site.preview && <div className="pf-preview">Предпросмотр · заявки и SMS отключены</div>}
      <header>
        <div className="pf-row between">
          <a className="pf-shop-brand" href={s.key ? '/preview#' + s.key : home}>
            {site.logo && <img alt="" src={s.media(site.logo)} />}
            {site.name}
          </a>
          <nav id="shop-menu" data-open={menu}>
            {site.blocks
              .filter((b) => b.menu)
              .map((b) => (
                <a
                  key={b.id}
                  href={s.key ? '/preview#' + s.key : home + '#' + b.id}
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
          <a className="pf-btn pf-primary" href={editorUrl(s)}>
            {site.cta}
          </a>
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
      <main>
        {policy || page ? (
          <section className="pf-stack pf-content-page">
            <h1>{page?.title || labels(s).privacyTitle}</h1>
            <div className="pf-prose">{page?.body || site.privacy}</div>
            {policy && !s.key && !site.preview && <SubjectRequest shop={site.slug} />}
          </section>
        ) : (
          site.blocks.map((b) => (
            <section key={b.id} id={b.id} data-kind={b.kind} data-look={b.look}>
              <Part s={s} b={b} />
            </section>
          ))
        )}
      </main>
      <footer>
        <div className="pf-row between">
          <strong>{site.name}</strong>
          <a href={'tel:' + site.phone}>{site.phone}</a>
          <a href={s.key ? '/preview?page=privacy#' + s.key : s.base + '/privacy'}>
            {labels(s).privacy}
          </a>
          {site.pages.map((page) => (
            <a
              href={s.key ? '/preview?page=' + page.id + '#' + s.key : s.base + '/page/' + page.id}
              key={page.id}
            >
              {page.title}
            </a>
          ))}
        </div>
        {site.footer && <p>{site.footer}</p>}
      </footer>
    </div>
  )
}
