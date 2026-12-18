import { useEffect, useState } from 'react'
import { api, date, useAction } from './api'
import { Feedback, Select } from './common'
import { labelAmount, type Quote } from './schema'
import type { Store } from './shopContext'
import { finishes, type Project, type Finish } from '../core/model'
import { draftWriter, freshKey } from '../core/drafts'
import { Breakdown } from './Checkout'
type Ticket = { key: string; revoke: string; expires: number }
export function Continue({ s, project }: { s: Store; project: Project }) {
  const storage = 'forma:continue:' + s.site.company + ':' + project.room.id
  const [permission, choose] = useState<'view' | 'copy'>('view')
  const [ticket, show] = useState<Ticket | undefined>(() => {
    try {
      const t = JSON.parse(localStorage.getItem(storage) ?? 'null')
      if (t?.expires > Date.now()) return t
    } catch {}
  })
  const task = useAction()
  const url = location.origin + s.base + '/form?continue=1#' + ticket?.key
  return (
    <details className="pf-stack">
      <summary>Продолжить на другом устройстве</summary>
      <p>
        Ссылка на текущий снимок без ваших контактов действует три дня. Любой, у кого она есть, сможет
        открыть проект. Отзыв на этом устройстве не удалит уже созданные копии.
      </p>
      {ticket ? (
        <>
          <p>До {date(ticket.expires, s.site.timezone)}</p>
          <a href={url} target="_blank" rel="noreferrer">
            {url}
          </a>
          <button onClick={() => task.run(() => navigator.clipboard.writeText(url), 'Скопировано')}>
            Скопировать ссылку
          </button>
          <button
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                await api(s.path + '/continue/open', { key: ticket.key, revoke: ticket.revoke })
                show(undefined)
                try {
                  localStorage.removeItem(storage)
                } catch {}
              }, 'Доступ закрыт')
            }
          >
            Отозвать ссылку
          </button>
        </>
      ) : (
        <>
          <Select
            label="Права по ссылке"
            value={permission}
            on={choose}
            options={{ view: 'Только просмотр', copy: 'Разрешить редактируемую копию' }}
          />
          <button
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                const t = await api<Ticket>(s.path + '/continue', { project, permission })
                show(t)
                try {
                  localStorage.setItem(storage, JSON.stringify(t))
                } catch {
                  throw Error('Для отзыва сохраните эту вкладку открытой.')
                }
              })
            }
          >
            Создать ссылку на 3 дня
          </button>
        </>
      )}
      <Feedback {...task} />
    </details>
  )
}
type Snapshot = {
  project?: Project
  summary: {
    id: string
    w: number
    h: number
    d: number
    sections: number
    finishes: Finish[]
    drawers: number
    shelves: number
  }[]
  quote: Quote
  previous: Quote
  permission: 'view' | 'copy'
  expires: number
}
export function OpenCopy({ s }: { s: Store }) {
  const key = location.hash.slice(1)
  const [data, show] = useState<Snapshot>()
  const task = useAction()
  const open = (copy = false) => api<Snapshot>(s.path + '/continue/open', { key, copy })
  useEffect(() => {
    void task.run(async () => show(await open()))
  }, [])
  return (
    <main className="pf pf-main pf-stack">
      <h1>Проект · {s.site.name}</h1>
      {data && (
        <>
          <p>
            Снимок до {date(data.expires, s.site.timezone)}. Исходная смета № {data.previous.release} ·{' '}
            {labelAmount(data.previous.total)}. Текущий прайс № {data.quote.release}.
          </p>
          {data.summary.map((o, i) => (
            <div key={o.id}>
              <strong>{data.quote.items[i].name}</strong> · {[o.w, o.h, o.d].join(' × ')} мм
              {o.finishes.length > 0 && <p>{o.finishes.map((f) => finishes[f][0]).join(', ')}</p>}
              {(o.sections > 0 || o.drawers > 0 || o.shelves > 0) && (
                <p>
                  {o.sections > 0 && 'Секции · ' + o.sections + ', '} ящики · {o.drawers}, полки ·{' '}
                  {o.shelves}
                </p>
              )}
            </div>
          ))}
          <div className="pf-order">
            <Breakdown q={data.quote} />
          </div>
          {data.permission === 'copy' ? (
            <button
              className="pf-primary"
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  const next = await open(true)
                  if (next.quote.release !== data.quote.release) {
                    show(next)
                    throw Error('Прайс изменился. Сверьте новый расчёт.')
                  }
                  if (!next.project) throw Error('Для этой ссылки недоступно копирование.')
                  const { key } = draftWriter(localStorage, freshKey('d'))(next.project)
                  history.replaceState(
                    { simple: key, simpleRoom: next.project.items.length > 1, keepLayout: true },
                    '',
                    s.base + '/form',
                  )
                  location.reload()
                })
              }
            >
              Принимаю текущий расчёт · создать свою копию
            </button>
          ) : (
            <p>Только просмотр состава и сметы</p>
          )}
        </>
      )}
      <Feedback {...task} />
      <a href={s.base + '/form'}>Начать новый расчёт</a>
    </main>
  )
}
