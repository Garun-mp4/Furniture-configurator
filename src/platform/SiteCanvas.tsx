import {
  CardTools,
  InlineEdit,
  hit,
  blockChange,
  isImage,
  type CanvasTarget,
  type InlineActions,
} from './InlineEdit'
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
  choose,
  icon,
  siteEdit,
}: InlineActions & { remove: (id: string) => void } & {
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
  const [editing, edit] = useState<CanvasTarget>()
  const [picked, mark] = useState<Element>()
  useLayoutEffect(() => {
    if (!picked) return
    if (picked.closest('main > section')?.id !== selected) {
      mark(undefined)
      return
    }
    picked.setAttribute('data-picked', '')
    return () => picked.removeAttribute('data-picked')
  }, [picked, selected])
  function activate(t: CanvasTarget, file?: File) {
    const { node, field, block } = t
    const id = block?.id || 'brand'
    const card = node.closest('[data-card]')
    mark(card || undefined)
    choose(id, field)
    if (field.startsWith('card:') || (!file && card && card !== picked && isImage(field))) return
    if (field === 'headerIcon') return icon('brand', 'header', file)
    if (field.startsWith('icon:')) return icon(id, field.slice(5), file)
    if (isImage(field)) return asset(id, field === 'video' ? 'video' : 'image', file, field)
    if (file) return
    if (node.hasAttribute('data-select') && node.getAttribute('aria-pressed') === 'false') {
      const selector = node as HTMLElement
      selector.click()
      return
    }
    edit(t)
  }
  function header(node: Element) {
    const el = node.closest('[data-site],[data-edit="headerIcon"]')
    if (!el) return pick('brand')
    const field = el.getAttribute('data-site') || 'headerIcon'
    const row = field.startsWith('menu:') ? site.blocks.find((b) => b.id === field.slice(5)) : undefined
    activate({ node: el, field: row ? 'menu' : field, block: row })
  }
  function save(value: string) {
    if (!editing) return
    const { field, block } = editing
    if (field.startsWith('label:')) siteEdit({ labels: { ...site.labels, [field.slice(6)]: value } })
    else if (field.startsWith('page:'))
      siteEdit({
        pages: site.pages.map((page) => (page.id === field.slice(5) ? { ...page, title: value } : page)),
      })
    else if (block && !['phone', 'email', 'address'].includes(field))
      text(block.id, blockChange(block, field, value))
    else siteEdit({ [field]: value })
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
  }, [body, reveal])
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
                  header,
                  editor: editing && (
                    <InlineEdit target={editing} save={save} close={() => edit(undefined)} />
                  ),
                  selected,
                  insert,
                  overlay: (block, index) => (
                    <>
                      {picked &&
                        !editing &&
                        block.id === selected &&
                        picked.closest('main > section')?.id === block.id && (
                          <CardTools card={picked} block={block} activate={activate} />
                        )}
                      <CanvasOverlay
                        block={block}
                        index={index}
                        selected={block.id === selected}
                        pick={(id) => {
                          mark(undefined)
                          pick(id)
                        }}
                        asset={asset}
                        remove={remove}
                        activate={activate}
                        editing={editing?.block?.id === block.id}
                      />
                    </>
                  ),
                }}
              />
            </DraftBoundary>,
            body,
          )}
      </div>
      <small>
        {!site.examples
          ? 'Нажмите на текст, фото или иконку для правки. Ссылки и расчёт работают в предпросмотре.'
          : 'В макете показаны примеры. Добавьте свои товары в «Каталог и цены».'}
      </small>
    </div>
  )
}

type OverlayActions = Pick<InlineActions, 'asset'> & {
  remove: (id: string) => void
  activate: (target: CanvasTarget, file?: File) => void
  editing: boolean
}
function CanvasOverlay({
  block: b,
  index,
  selected,
  pick,
  asset,
  remove,
  activate,
  editing,
}: OverlayActions & {
  block: Block
  index: number
  selected: boolean
  pick: (id: string) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const hover = useRef<Element | null>(null)
  function highlightTarget(target?: CanvasTarget) {
    if (hover.current === target?.node) return
    hover.current?.removeAttribute('data-hover')
    hover.current = target?.node || null
    if (target)
      target.node.setAttribute(
        'data-hover',
        isImage(target.field) || target.field.startsWith('icon:') ? 'image' : 'text',
      )
  }
  function locate(x: number, y: number) {
    return b.hidden ? undefined : hit(button.current!.parentElement!, x, y, b)
  }
  const [drag, highlight] = useState(false)
  const hero = !b.showcase && b.kind === 'hero'
  const media = !b.showcase && !b.hidden && !['catalog', 'categories', 'try', 'faq'].includes(b.kind)
  return (
    <>
      <button
        ref={button}
        className="pf-pick-block"
        data-drag={drag}
        aria-label={'Изменить блок ' + (index + 1) + ' · ' + sectionLabels[b.kind]}
        onPointerMove={(e) => {
          const target = locate(e.clientX, e.clientY)
          highlightTarget(target)
          e.currentTarget.style.cursor =
            target &&
            !isImage(target.field) &&
            !target.field.startsWith('icon:') &&
            !target.field.startsWith('card:')
              ? 'text'
              : 'pointer'
        }}
        onPointerLeave={() => highlightTarget()}
        onClick={(e) => {
          const target = locate(e.clientX, e.clientY)
          highlightTarget()
          if (target) activate(target)
          else pick(b.id)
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
          const t = locate(e.clientX, e.clientY)
          if (file && t && (t.field.endsWith(':image') || t.field.startsWith('icon:')))
            return activate(t, file)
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
                onClick={() => {
                  const node = button.current?.parentElement?.querySelector('h1,h2')
                  if (node) activate({ node, block: b, field: 'title' })
                }}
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
    </>
  )
}
