import { useState } from 'react'
import { api, date, useQuery, type Workplace } from './api'
import { Select } from './common'
import { Breakdown } from './Checkout'
import type { Quote } from './schema'
import type { Project } from '../core/model'
type Practice = {
  actor: string
  created: number
  step: 'price' | 'sent' | 'opened'
  payload: { id: string; quote: Quote; project: Project }
}
export function Rehearsal({ w }: { w: Workplace }) {
  const path = w.path + '/rehearsal'
  const q = useQuery<Practice | null>(path)
  const row = q.data
  const [choice, pick] = useState('')
  const choices = (w.draft.products ?? []).filter(
    (p) => p.status !== 'archive' && p.priceMode !== 'request',
  )
  const id = choice || choices.find((p) => p.id === row?.payload.id)?.id || choices[0]?.id
  const canEdit = w.data.role !== 'manager'
  function advance(step: Practice['step']) {
    w.run(async () => {
      const revision = canEdit ? await w.flush() : w.data.company.revision
      await api(path, { step, revision, id: step === 'price' ? id : row?.payload.id })
      q.refresh()
    })
  }
  return (
    <section className="pf-card pf-stack">
      <h2>Первый расчёт · тренировка</h2>
      <p>
        1. Изделие → 2. Сверка цены → 3. Пробная заявка → 4. Карточка менеджера. Без SMS, уведомлений и
        расхода лимита.
      </p>
      {canEdit && (
        <div className="pf-row">
          <button onClick={() => w.go('catalog')}>Настроить изделие</button>
          {id ? (
            <>
              <Select
                label="Тренировочное изделие"
                value={id}
                on={pick}
                options={Object.fromEntries(choices.map((p) => [p.id, p.sku + ' · ' + p.name]))}
              />
              <button disabled={w.busy} onClick={() => advance('price')}>
                Рассчитать образец
              </button>
            </>
          ) : (
            <small>Добавьте товар с ценой в каталог.</small>
          )}
        </div>
      )}
      {q.error && <button onClick={q.refresh}>Повторить загрузку</button>}
      {row ? (
        <>
          <small>
            Последний шаг · {date(row.created, w.draft.timezone)} ·{' '}
            {w.data.members.find((m) => m.id === row.actor)?.email || 'сотрудник'}
          </small>
          <strong>
            {
              {
                price: 'Сверьте сумму с прайсом',
                sent: 'Пробная заявка ждёт менеджера',
                opened: 'Учебная карточка · проверка пройдена',
              }[row.step]
            }
          </strong>
          {row.step === 'opened' &&
            row.payload.project.items.map((item) => (
              <p key={item.id}>
                {[item.w, item.h, item.d].join(' × ')} мм · секций {item.sections.length} · ящиков{' '}
                {item.sections.reduce((n, s) => n + s.drawers, 0)}
              </p>
            ))}
          <div className="pf-order">
            <Breakdown q={row.payload.quote} />
          </div>
          {canEdit && row.step === 'price' && (
            <button disabled={w.busy || id !== row.payload.id} onClick={() => advance('sent')}>
              Цена верна · отправить пробную заявку
            </button>
          )}
          {w.data.role !== 'editor' && row.step === 'sent' && (
            <button disabled={w.busy} onClick={() => advance('opened')}>
              Открыть учебную карточку
            </button>
          )}
        </>
      ) : (
        <small>Следующий шаг выполняет владелец или редактор.</small>
      )}
    </section>
  )
}
