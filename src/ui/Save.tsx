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
import { snapshotProject } from '../scene/snapshots'
import { validContact } from '../core/contactInput'
import './save.css'

type Bundle = { file: Blob; name: string }
export function Save() {
  const p = useStore((s) => s.p)
  const [name, rename] = useState(p.name)
  const [send, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [bundle, cache] = useState<Bundle>()
  const [result, status] = useState('')
  const [automatic, enable] = useState(false)
  const [manual, fallback] = useState(false)
  const [contact, update] = useState('')
  const [delivery, deliver] = useState<'ready' | 'sending' | 'sent'>('ready')
  const alive = useRef(true)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/project', { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        if (r.ok && (await r.json()).enabled === true) enable(true)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  async function submit() {
    if (!bundle || !validContact(contact.trim()) || delivery !== 'ready') return
    deliver('sending')
    warn('')
    try {
      const response = await fetch('/api/project', {
        method: 'POST',
        body: bundle.file,
        headers: { 'X-Project-Contact': contact.trim() },
        signal: AbortSignal.timeout(60000),
      })
      if (response.status === 429) throw Error('limit')
      if (!response.ok || (await response.json()).ok !== true) throw Error()
      deliver('sent')
    } catch (e) {
      deliver('ready')
      warn(
        e instanceof Error && e.message === 'limit'
          ? 'Слишком много попыток. Подождите минуту.'
          : 'Не удалось подтвердить отправку. Проверьте соединение или передайте файл вручную.',
      )
    }
  }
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
      save(project, 'p' + Date.now())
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
    fallback(false)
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
      {send ? (
        <>
          <button
            className="back"
            disabled={busy || delivery === 'sending'}
            onClick={() => {
              warn('')
              show(false)
              status('')
            }}
          >
            <ChevronLeft />К вариантам сохранения
          </button>
          <h3>{delivery === 'sent' ? 'Проект отправлен' : 'Отправить менеджеру'}</h3>
          {delivery === 'sent' ? (
            <p role="status">
              <Check />
              Менеджер получил проект в Telegram и сможет связаться с вами по контакту {contact.trim()}.
            </p>
          ) : automatic && !manual ? (
            <p>Отправим проект и ваш контакт менеджеру в Telegram. Архив прикрепится автоматически.</p>
          ) : (
            <p>
              Выберите мессенджер. Сначала скачается ZIP, затем откроется чат. Прикрепите файл из
              загрузок и отправьте сообщение.
            </p>
          )}
          {bundle && (
            <>
              <div className="bundle">
                <Archive />
                <div>
                  <strong>{bundle.name}</strong>
                  <small>{(bundle.file.size / 1048576).toFixed(1).replace('.', ',')} МБ</small>
                </div>
              </div>
              {delivery === 'sent' ? null : automatic && !manual ? (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void submit()
                    }}
                  >
                    <label>
                      Телефон или Telegram для ответа
                      <input
                        type="text"
                        className="name"
                        disabled={delivery === 'sending'}
                        placeholder="+7 900 000-00-00 или @username"
                        maxLength={33}
                        value={contact}
                        onChange={(e) => update(e.target.value)}
                      />
                    </label>
                    <button
                      className="wide primary"
                      disabled={!validContact(contact.trim()) || delivery === 'sending'}
                    >
                      <Send />
                      {delivery === 'sending' ? 'Отправляем…' : 'Отправить проект'}
                    </button>
                  </form>
                  <button
                    className="back retry"
                    disabled={delivery === 'sending'}
                    onClick={() => {
                      warn('')
                      fallback(true)
                    }}
                  >
                    Прикрепить вручную в чате
                  </button>
                </>
              ) : (
                contacts.map((contact, i) => (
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
                ))
              )}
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
                deliver('ready')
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
          <button
            className="save-option share-project"
            disabled={disabled}
            aria-label="Отправить менеджеру"
            onClick={() => prepare(true)}
          >
            <Send />
            <div>
              <strong>Отправить менеджеру</strong>
              <small>
                {automatic ? 'В Telegram с автоматическим вложением' : 'Через Telegram или WhatsApp'}
              </small>
            </div>
            <ChevronRight />
          </button>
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
