import { Component, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Shop } from './Shop'
import { storefront, type Store } from './shopContext'
import { interiorUrl, exampleProducts, sectionLabels, type Block, type Showroom } from './schema'
import { useAssets } from './Uploads'
import type { Designer } from './Site'
import { ImagePlus, Video, Pencil, Trash2 } from 'lucide-react'

const samples = exampleProducts()

// A product can be incomplete while the owner edits its dimensions or replaces a model.
export class DraftBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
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

export function useCanvasStore(w: Designer): Store {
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
    examples: !available.length,
  }
  return {
    ...storefront(site),
    design: true,
    widget: w.widget,
    media: (id: string, part = 'web') =>
      interiorUrl(id) || (id ? '/api/' + w.path + '/media/' + id + '/' + part : ''),
  }
}

export function SiteCanvas({
  store,
  mobile,
  selected,
  pick,
  insert,
  reveal,
  asset,
  remove,
  text,
}: OverlayActions & {
  store: Store
  mobile: boolean
  selected: string
  pick: (id: string) => void
  insert: (position: number) => void
  reveal: number
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [body, mount] = useState<HTMLElement>()
  const { site } = store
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
      body?.style.setProperty('--editor-zoom', String(Math.min(mobile ? 1 : 1.75, 1 / scale)))
    }
    const observer = new ResizeObserver(size)
    observer.observe(box)
    size()
    return () => observer.disconnect()
  }, [mobile, body])
  useLayoutEffect(() => {
    if (!body || !reveal) return
    const target = body.ownerDocument.getElementById(selected)
    const win = body.ownerDocument.defaultView
    if (win && target) {
      // Non-cover blocks put their edit controls above the image, under the sticky header.
      const header = body.querySelector('.pf-canvas header')?.getBoundingClientRect().height || 0
      const top = target.getBoundingClientRect().top
      const tools = target.querySelector('.pf-on-canvas')?.getBoundingClientRect().top ?? top
      win.scrollTo({ top: win.scrollY + Math.min(top, tools) - header - 10, behavior: 'instant' })
    }
  }, [body, reveal, selected])
  const resetKey = JSON.stringify([
    site.products,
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
              <Shop
                store={store}
                canvas={{
                  selected,
                  pick,
                  insert,
                  overlay: (block, index) => (
                    <CanvasOverlay
                      block={block}
                      index={index}
                      selected={block.id === selected}
                      pick={pick}
                      asset={asset}
                      remove={remove}
                      text={text}
                    />
                  ),
                }}
              />
            </DraftBoundary>,
            body,
          )}
      </div>
      <small>
        {!site.examples
          ? 'Модели показаны на фото. Проверьте 3D и расчёт цены в предпросмотре.'
          : 'В макете показаны примеры. Добавьте свои товары в «Каталог и цены».'}
      </small>
    </div>
  )
}

type OverlayActions = {
  remove: (id: string) => void
  asset: (id: string, kind: 'image' | 'video', file?: File) => void
  text: (id: string, data: Partial<Pick<Block, 'title' | 'subtitle'>>) => void
}
function CanvasOverlay({
  block: b,
  index,
  selected,
  pick,
  asset,
  remove,
  text,
}: OverlayActions & {
  block: Block
  index: number
  selected: boolean
  pick: (id: string) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [editing, edit] = useState<'title' | 'subtitle'>()
  const [drag, highlight] = useState(false)
  const hero = !b.showcase && b.kind === 'hero'
  const media = !b.showcase && !b.hidden && !['catalog', 'categories', 'try', 'faq'].includes(b.kind)
  function find(key: 'title' | 'subtitle') {
    const section = button.current!.parentElement!
    return section.querySelector<HTMLElement>(
      key === 'title' ? 'h1,h2' : '.pf-stack > p,.pitch > p,.bottom .wrap > p,.studio-title > p',
    )
  }
  useLayoutEffect(() => {
    if (!editing) return
    const input = field.current!
    const section = button.current!.parentElement!
    const label = find(editing)
    function position() {
      const r = section.getBoundingClientRect()
      const rect = label?.getBoundingClientRect()
      if (label && rect && rect.width) {
        const css = label.ownerDocument.defaultView!.getComputedStyle(label)
        Object.assign(input.style, {
          top: rect.top - r.top + 'px',
          left: rect.left - r.left + 'px',
          width: rect.width + 'px',
          font: css.font,
          letterSpacing: css.letterSpacing,
          lineHeight: css.lineHeight,
          textAlign: css.textAlign,
          minHeight: rect.height + 'px',
        })
      }
    }
    const observer = new ResizeObserver(position)
    observer.observe(section)
    position()
    input.focus()
    input.select()
    return () => observer.disconnect()
  }, [editing])
  return (
    <>
      <button
        ref={button}
        className="pf-pick-block"
        data-drag={drag}
        aria-label={'Изменить блок ' + (index + 1) + ' · ' + sectionLabels[b.kind]}
        title={b.hidden ? undefined : 'Дважды нажмите на заголовок или описание, чтобы изменить текст'}
        onClick={() => pick(b.id)}
        onDoubleClick={(e) => {
          if (b.hidden) return
          for (const key of ['title', 'subtitle'] as const) {
            const rect = find(key)?.getBoundingClientRect()
            if (
              rect &&
              e.clientY >= rect.top &&
              e.clientY <= rect.bottom &&
              e.clientX >= rect.left &&
              e.clientX <= rect.right
            ) {
              edit(key)
              break
            }
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
          if (media && e.dataTransfer.types.includes('Files')) highlight(true)
        }}
        onDragLeave={() => highlight(false)}
        onDrop={(e) => {
          e.preventDefault()
          highlight(false)
          const file = e.dataTransfer.files[0]
          if (media && file) asset(b.id, hero && /\.mp4$/i.test(file.name) ? 'video' : 'image', file)
        }}
      >
        <span>
          {index + 1} · {sectionLabels[b.kind]}
          {b.hidden ? ' · скрыт' : ''}
        </span>
        {drag && <b>{hero ? 'Добавить фото или видео на обложку' : 'Добавить изображение'}</b>}
      </button>
      {!editing && (
        <div className="pf-on-canvas" data-selected={selected}>
          {selected && !b.hidden && (
            <>
              <button
                aria-label="Изменить заголовок на макете"
                title="Изменить заголовок"
                onClick={() => edit('title')}
              >
                <Pencil />
              </button>
              {media && (
                <button
                  aria-label={hero ? 'Фото на обложке' : 'Изображение блока'}
                  title="Выбрать или перетащить изображение"
                  onClick={() => asset(b.id, 'image')}
                >
                  <ImagePlus />
                  {hero ? 'Фото' : 'Изображение'}
                </button>
              )}
              {hero && (
                <button
                  aria-label="Видео на обложке"
                  title="Выбрать видео MP4"
                  onClick={() => asset(b.id, 'video')}
                >
                  <Video />
                  Видео
                </button>
              )}
            </>
          )}
          <button
            title="Удалить блок"
            aria-label={'Удалить блок ' + (index + 1)}
            className="pf-remove-block"
            onClick={() => remove(b.id)}
          >
            <Trash2 />
          </button>
        </div>
      )}
      {editing && (
        <textarea
          ref={field}
          rows={1}
          className="pf-inline-copy"
          aria-label={editing === 'title' ? 'Заголовок на макете' : 'Описание на макете'}
          maxLength={editing === 'title' ? 160 : 5000}
          defaultValue={b[editing]}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.currentTarget.value = b[editing]
              e.currentTarget.blur()
            }
            if (
              e.key === 'Enter' &&
              (editing === 'title' || !e.shiftKey) &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const value = e.target.value.trim()
            if (value !== b[editing]) text(b.id, { [editing]: value })
            edit(undefined)
          }}
        />
      )}
    </>
  )
}
