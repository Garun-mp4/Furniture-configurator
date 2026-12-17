import { Tour } from './Tour'
import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  HardDrive,
  MessageCircle,
  Send,
} from 'lucide-react'
import { chatLink, contacts } from '../contact'
import { commit, note, set, useStore } from '../core/store'
import { download, save } from '../core/storage'
import { freshKey } from '../core/drafts'
import { commerce } from '../core/commerce'
import { snapshotProject } from '../scene/snapshots'
import './save.css'

type Bundle = { file: Blob; name: string }
export function Save({ children }: { children?: React.ReactNode }) {
  const p = useStore((s) => s.p)
  const [name, rename] = useState(p.name)
  const [send, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [bundle, cache] = useState<Bundle>()
  const [result, status] = useState('')
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const project = { ...p, name: name.trim() }
  const disabled = busy || !project.name
  function local() {
    if (disabled) return
    try {
      save(project, freshKey('p'))
      commerce?.track('save')
      set({ restoreError: false, dialog: '' })
      commit(project)
      note('Проект сохранён в этом браузере')
    } catch {
      warn('Не удалось сохранить копию. Скачайте проект на устройство.')
    }
  }
  function take(b: Bundle) {
    download(b.name, b.file)
    status('Скачивание началось. Файл «' + b.name + '» ищите в загрузках.')
  }
  async function prepare(share: boolean) {
    if (disabled) return
    warn('')
    status('')
    show(share)
    if (bundle) {
      if (!share) take(bundle)
      return
    }
    wait(true)
    try {
      const { pack, archiveName } = await import('../core/archive')
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (!alive.current) return
      const views = await snapshotProject()
      if (!alive.current) return
      const b = { name: archiveName(project), file: pack(project, views) }
      cache(b)
      if (!share) take(b)
    } catch (e) {
      show(false)
      warn(
        e instanceof Error && e.message.includes('WebGL')
          ? e.message
          : 'Не удалось собрать ZIP. Повторите попытку или выберите «Проект → Экспорт JSON».',
      )
    } finally {
      if (alive.current) wait(false)
    }
  }
  return (
    <div className="save-project">
      {!send && <Tour name={name} />}
      {children}
      {send ? (
        <>
          <button
            className="back"
            disabled={busy}
            onClick={() => {
              show(false)
              status('')
            }}
          >
            <ChevronLeft />К вариантам сохранения
          </button>
          <h3>Отправить менеджеру</h3>
          <p>
            Выберите мессенджер. Сначала скачается ZIP, затем откроется чат. Прикрепите файл из загрузок
            и отправьте сообщение.
          </p>
          {bundle && (
            <>
              <div className="bundle">
                <Archive />
                <div>
                  <strong>{bundle.name}</strong>
                  <small>{(bundle.file.size / 1048576).toFixed(1).replace('.', ',')} МБ</small>
                </div>
              </div>
              {contacts.map((contact, i) => (
                <a
                  key={contact.name}
                  aria-label={contact.name}
                  className="save-option"
                  href={chatLink(contact, true)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => take(bundle)}
                >
                  {i ? <MessageCircle /> : <Send />}
                  <div>
                    <strong>{contact.name}</strong>
                    <small>{contact.label}</small>
                  </div>
                  <ArrowUpRight />
                </a>
              ))}
              <button className="back retry" onClick={() => take(bundle)}>
                <Download />
                Скачать ZIP отдельно
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <label>
            Название проекта
            <input
              className="name"
              disabled={busy}
              value={name}
              onChange={(e) => {
                cache(undefined)
                rename(e.target.value)
                status('')
                warn('')
              }}
              maxLength={100}
              onKeyDown={(e) => {
                if (e.key === 'Enter') local()
              }}
            />
          </label>
          <button
            className="save-option"
            disabled={disabled}
            aria-label="Сохранить копию"
            onClick={local}
          >
            <HardDrive />
            <div>
              <strong>Сохранить копию</strong>
              <small>В этом браузере, в разделе «Мои проекты»</small>
            </div>
            <ChevronRight />
          </button>
          <button
            className="save-option"
            disabled={disabled}
            aria-label="Скачать проект"
            onClick={() => prepare(false)}
          >
            <Download />
            <div>
              <strong>Скачать проект</strong>
              <small>ZIP с проектом, описанием, планом и двумя видами в 3D</small>
            </div>
            <ChevronRight />
          </button>
          {!commerce && (
            <button
              className="save-option share-project"
              disabled={disabled}
              aria-label="Отправить менеджеру"
              onClick={() => prepare(true)}
            >
              <Send />
              <div>
                <strong>Отправить менеджеру</strong>
                <small>Через Telegram или WhatsApp</small>
              </div>
              <ChevronRight />
            </button>
          )}
          {commerce && (
            <button className="save-option share-project" onClick={() => set({ dialog: 'Смета' })}>
              <Send />
              <div>
                <strong>Открыть смету</strong>
                <small>{commerce.store.site.name}</small>
              </div>
              <ChevronRight />
            </button>
          )}
        </>
      )}
      {busy && <p role="status">Готовим снимки и собираем архив…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <p role="status">
          <Check />
          {result}
        </p>
      )}
    </div>
  )
}
