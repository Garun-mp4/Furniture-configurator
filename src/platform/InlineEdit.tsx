import { ImagePlus, Pencil } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { changePart, type Block, type Draft } from './schema'

export type CanvasTarget = { field: string; node: Element; block?: Block }

export function hit(section: Element, x: number, y: number, b: Block): CanvasTarget | undefined {
  // Inert storefront controls sit below the editor's transparent selection layer.
  // Resolve nested icons before button labels, and copy before background artwork.
  const matches = (node: Element) => {
    const r = node.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  const targets: CanvasTarget[] = []
  for (const node of section.querySelectorAll(
    '[data-edit],h1,h2,.pf-stack > p,.pitch > p,.bottom .wrap > p,.studio-title > p,[data-card]',
  )) {
    if (!matches(node)) continue
    const field =
      node.getAttribute('data-edit') ||
      (node.matches('h1,h2')
        ? 'title'
        : node.matches('p')
          ? 'subtitle'
          : 'card:' + node.getAttribute('data-card'))
    targets.push({ field, node, block: b })
  }
  const rank = ({ field }: CanvasTarget) =>
    field.startsWith('icon:') ? 0 : field.startsWith('card:') ? 3 : isImage(field) ? 2 : 1
  return targets.sort((a, b) => rank(a) - rank(b))[0]
}
export const isImage = (field: string) =>
  field.endsWith(':image') || ['logo', 'media', 'video'].includes(field)
export function blockValue(b: Block, field: string) {
  const [type, key, attr] = field.split(':')
  if (type === 'part') return b.parts?.[key]?.[attr as 'label' | 'description' | 'image']
  if (type === 'entry') return b.entries[Number(key)]?.[attr as 'label' | 'description' | 'image']
  if (type === 'second') return b.second?.label
  if (type === 'video') return b.media
  return b[field as 'title' | 'subtitle' | 'button' | 'menu' | 'media']
}
export function blockChange(b: Block, field: string, value: string): Partial<Block> {
  const [type, key, attr] = field.split(':')
  if (type === 'entry')
    return { entries: b.entries.map((e, i) => (i === +key ? { ...e, [attr]: value } : e)) }
  if (type === 'part') return changePart(b, key, { [attr]: value })
  if (type === 'second' && b.second) return { second: { ...b.second, label: value } }
  return { [field]: value }
}
const names: Record<string, string> = {
  title: 'Заголовок',
  subtitle: 'Описание',
  button: 'Подпись кнопки',
  second: 'Вторая кнопка',
  cta: 'Главная кнопка',
  menu: 'Ссылка в меню',
  name: 'Название компании',
  footer: 'Подвал',
  phone: 'Телефон',
  email: 'Почта',
  address: 'Адрес',
}
export function InlineEdit({
  target,
  save,
  close,
}: {
  target: CanvasTarget
  save: (value: string) => void
  close: () => void
}) {
  const { node, block, field } = target
  const input = useRef<HTMLTextAreaElement>(null)
  const cancelled = useRef(false)
  const long = field.endsWith(':description') || ['footer', 'subtitle'].includes(field)
  const source = block && blockValue(block, field)
  const value = useRef(source || node.textContent?.trim() || '')
  useLayoutEffect(() => {
    const el = input.current!
    const win = node.ownerDocument.defaultView!
    const style = win.getComputedStyle(node)
    function position() {
      if (!node.isConnected) return
      const r = node.getBoundingClientRect()
      const width = Math.min(win.innerWidth - 24, Math.max(r.width, long ? 240 : 124))
      const left = Math.max(12, Math.min(r.left, win.innerWidth - width - 12))
      const line = Math.max(18, parseFloat(style.lineHeight) || 20)
      const padding = Math.min(16, Math.max(3, (r.height - line) / 2))
      Object.assign(el.style, {
        left: left + 'px',
        width: width + 'px',
        font: style.font,
        fontSize: Math.max(16, parseFloat(style.fontSize)) + 'px',
        letterSpacing: style.letterSpacing,
        lineHeight: line + 'px',
        paddingBlock: (node.matches('a,button') ? padding : 3) + 'px',
        paddingInline: '4px',
        textAlign: style.textAlign,
        minHeight: Math.min(r.height, win.innerHeight * 0.55) + 'px',
      })
      el.style.top = Math.max(8, Math.min(r.top, win.innerHeight - el.offsetHeight - 10)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(node)
    observer.observe(el)
    win.addEventListener('scroll', position, true)
    win.addEventListener('resize', position)
    position()
    el.focus({ preventScroll: true })
    el.select()
    return () => {
      observer.disconnect()
      win.removeEventListener('scroll', position, true)
      win.removeEventListener('resize', position)
    }
  }, [node])
  return (
    <textarea
      className="pf-inline-copy"
      ref={input}
      rows={1}
      aria-label={(names[field] || (long ? 'Описание' : 'Подпись')) + ' на макете'}
      maxLength={long ? 5000 : field === 'name' ? 90 : field === 'phone' ? 32 : 160}
      defaultValue={value.current}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          cancelled.current = true
          e.currentTarget.blur()
        }
        if (e.key === 'Enter' && (!long || !e.shiftKey)) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim()
        if (!cancelled.current && next !== value.current) save(next)
        close()
      }}
    />
  )
}
export type InlineActions = {
  choose: (id: string, field: string) => void
  asset: (id: string, kind: 'image' | 'video', file?: File, field?: string) => void
  icon: (id: string, slot: string, file?: File) => void
  siteEdit: (patch: Partial<Draft>) => void
  text: (id: string, patch: Partial<Block>) => void
}

export function CardTools({
  card,
  block,
  activate,
}: {
  card: Element
  block: Block
  activate: (t: CanvasTarget) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const key = card.getAttribute('data-card')!
  const prefix = key.startsWith('entry-') ? 'entry:' + key.slice(6) : 'part:' + key
  const find = (attr: string) => card.querySelector('[data-edit="' + prefix + ':' + attr + '"]')
  const image = find('image'),
    label = find('label')
  useLayoutEffect(() => {
    const bar = ref.current,
      section = bar?.parentElement
    if (!bar || !section) return
    const position = () => {
      const r = card.getBoundingClientRect(),
        box = section.getBoundingClientRect()
      bar.style.left =
        Math.max(
          4,
          Math.min(box.width - bar.offsetWidth - 4, r.left - box.left + (r.width - bar.offsetWidth) / 2),
        ) + 'px'
      bar.style.top = r.top - box.top + 6 + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(section)
    observer.observe(card)
    position()
    return () => observer.disconnect()
  }, [card])
  if (!image) return null
  return (
    <div ref={ref} className="pf-card-tools">
      {image && (
        <button
          aria-label="Заменить фото карточки"
          onClick={() => activate({ block, node: image, field: prefix + ':image' })}
        >
          <ImagePlus />
          Фото
        </button>
      )}
      {label && (
        <button
          aria-label="Изменить подпись карточки"
          onClick={() => activate({ block, node: label, field: prefix + ':label' })}
        >
          <Pencil />
          Текст
        </button>
      )}
    </div>
  )
}
