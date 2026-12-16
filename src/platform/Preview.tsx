import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Copy, Eye, Monitor, RotateCcw, Smartphone, Tablet, X } from 'lucide-react'
import { api, type Workplace } from './api'
import './preview.css'

const devices = [
  { title: 'Компьютер', width: 1440, Icon: Monitor },
  { title: 'Планшет', width: 768, Icon: Tablet },
  { title: 'Телефон', width: 390, Icon: Smartphone },
]

export function Preview({
  w,
  target,
  query = '',
  label = 'Предпросмотр',
}: {
  w: Workplace
  target: string
  query?: string
  label?: string
}) {
  const [url, set] = useState('')
  const examples = !w.draft.products.some((p) => p.status === 'available')
  function open() {
    w.run(async () => {
      const revision = await w.flush()
      const room = new URLSearchParams(query).get('room')
      const result = await api<{ url: string }>(w.path + '/site', {
        revision,
        action: 'preview',
        previewTarget: target === 'editor' && room ? 'room-' + room : target,
      })
      const address = new URL(result.url)
      if (target.startsWith('widget-')) address.searchParams.set('widget', target.slice(7))
      if (target === 'editor') {
        address.search = query
        address.searchParams.set('edit', '1')
      }
      set(address.href)
      w.refresh()
    })
  }
  return (
    <>
      {examples && (
        <small>Пока нет доступных товаров. В предпросмотре будут примеры с условными ценами.</small>
      )}
      <button data-lesson="preview" onClick={open} disabled={w.busy}>
        <Eye />
        {label}
      </button>
      {url && <Viewer url={url} close={() => set('')} />}
    </>
  )
}
function Viewer({ url, close }: { url: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(() => (innerWidth < 600 ? 390 : innerWidth < 1000 ? 768 : 1440))
  const [actual, toggle] = useState(false)
  const [size, measure] = useState({ w: 0, h: 0 })
  const [version, reset] = useState(0)
  const [copied, status] = useState('')
  useLayoutEffect(() => {
    const d = dialog.current!,
      area = box.current!
    d.showModal()
    const fit = () => measure({ w: area.clientWidth, h: area.clientHeight })
    const observer = new ResizeObserver(fit)
    observer.observe(area)
    fit()
    return () => {
      observer.disconnect()
      d.close()
    }
  }, [])
  const scale = actual ? 1 : Math.min(1, size.w / width)
  return (
    <dialog
      aria-label="Предпросмотр"
      className="pf-modal pf-viewer"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="pf-viewer-tools">
        <strong>Предпросмотр</strong>
        <div className="pf-viewer-devices">
          {devices.map(({ title, width: w, Icon }) => (
            <button
              key={title}
              aria-label={title}
              title={title + ' · ' + w + ' px'}
              aria-pressed={width === w}
              onClick={() => {
                resize(w)
                toggle(false)
              }}
            >
              <Icon />
              <span>{title}</span>
            </button>
          ))}
        </div>
        <button
          title={actual ? 'Вписать по ширине' : 'Показать в масштабе 100%'}
          disabled={size.w >= width}
          aria-pressed={actual}
          onClick={() => toggle(!actual)}
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          title="Вернуться к началу"
          aria-label="Вернуться к началу"
          onClick={() => reset(version + 1)}
        >
          <RotateCcw />
        </button>
        <a
          className="pf-btn"
          aria-label="Открыть в новой вкладке"
          title="Открыть в новой вкладке"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ArrowUpRight />
          <span>Открыть</span>
        </a>
        <button
          title="Скопировать ссылку"
          aria-label="Скопировать ссылку"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              status('Ссылка скопирована')
            } catch {
              status('Откройте в новой вкладке и скопируйте адрес')
            }
          }}
        >
          <Copy />
          <span>Скопировать ссылку</span>
        </button>
        <button aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </div>
      <div className="pf-viewer-stage" ref={box}>
        {!!scale && (
          <div style={{ width: Math.floor(width * scale), height: '100%' }}>
            <iframe
              key={version}
              title="Предпросмотр сайта"
              src={url}
              allow="fullscreen"
              style={{ width, height: Math.ceil(size.h / scale), transform: 'scale(' + scale + ')' }}
            />
          </div>
        )}
      </div>
      <div className="pf-viewer-status" role="status">
        <b>{width} px</b> <span>{copied || 'Ссылка действует 3 дня. Заявки и SMS отключены.'}</span>
      </div>
    </dialog>
  )
}
