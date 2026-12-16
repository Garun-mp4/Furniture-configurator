import { Component, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Shop } from './Shop'
import { storefront } from './shopContext'
import { starter, type Showroom } from './schema'
import { useAssets } from './Uploads'
import type { Designer } from './Site'
import './shop.css'

const samples = ['swing', 'desk', 'chest'].map((template) => ({
  ...starter(template),
  status: 'available' as const,
}))

// A product can be incomplete while the owner edits its dimensions or replaces a model.
class DraftBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="pf pf-card">
        Проверьте размеры, отделку и варианты товара в каталоге. Для модели GLB дождитесь обработки
        файла.
      </div>
    ) : (
      this.props.children
    )
  }
}

export function SiteCanvas({
  w,
  mobile,
  selected,
  pick,
  insert,
  reveal,
}: {
  w: Designer
  mobile: boolean
  selected: string
  pick: (id: string) => void
  insert: (position: number) => void
  reveal: number
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [body, mount] = useState<HTMLElement>()
  const { data: assets } = useAssets(w.path)
  const available = w.draft.products.filter((p) => p.status === 'available')
  const { notify, tariff, ...draft } = w.draft
  const site: Showroom = {
    ...draft,
    products: (available.length ? available : samples).map(({ cost, markup, ...p }) => ({
      ...p,
      variants: p.variants.filter((v) => v.enabled),
      base: p.priceMode === 'fixed' ? p.price : null,
    })),
    models: Object.fromEntries(
      (assets || []).filter((a) => a.kind === 'glb' && a.state === 'ready').map((a) => [a.id, a.meta]),
    ),
    theme: w.theme,
    slug: 'draft',
    company: '',
    release: 0,
    accepting: false,
    limited: false,
    preview: true,
  }
  const store = {
    ...storefront(site),
    design: true,
    media: (id: string, part = 'web') => (id ? '/api/' + w.path + '/media/' + id + '/' + part : ''),
  }
  useLayoutEffect(() => {
    const box = wrap.current!,
      el = frame.current!
    function size() {
      const width = mobile ? 390 : Math.max(1100, box.clientWidth)
      const scale = Math.min(1, box.clientWidth / width)
      if (!scale) return
      el.style.width = width + 'px'
      el.style.height = box.clientHeight / scale + 'px'
      el.style.transform = 'scale(' + scale + ')'
    }
    const observer = new ResizeObserver(size)
    observer.observe(box)
    size()
    return () => observer.disconnect()
  }, [mobile])
  useLayoutEffect(() => {
    if (!body || !reveal) return
    const target = body.ownerDocument.getElementById(selected)
    const win = body.ownerDocument.defaultView
    if (win && target)
      win.scrollTo({ top: win.scrollY + target.getBoundingClientRect().top - 75, behavior: 'instant' })
  }, [body, reveal, selected])
  const resetKey = JSON.stringify([
    available,
    site.models,
    site.blocks.map((b) => [b.products, b.variant, b.finish, b.width]),
  ])
  return (
    <div className="pf-canvas-panel">
      <div className="pf-frame-wrap" ref={wrap} data-mobile={mobile}>
        <iframe
          ref={frame}
          title="Макет витрины"
          srcDoc="<!doctype html><html lang='ru'><head></head><body></body></html>"
          onLoad={() => {
            const doc = frame.current!.contentDocument!
            for (const source of document.querySelectorAll('link[rel=stylesheet],style')) {
              doc.head.append(source.cloneNode(true))
            }
            mount(doc.body)
          }}
        />
        {body &&
          createPortal(
            <DraftBoundary key={resetKey}>
              <Shop store={store} canvas={{ selected, pick, insert }} />
            </DraftBoundary>,
            body,
          )}
      </div>
      <small>
        {available.length
          ? 'Модели показаны на фото. Проверьте 3D и расчёт цены в предпросмотре.'
          : 'В макете показаны примеры. Добавьте свои товары в «Каталог и цены».'}
      </small>
    </div>
  )
}
