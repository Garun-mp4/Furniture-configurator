import { useState } from 'react'
import { api, useCountdown, useAction } from './api'
import { Brand, Check, Field, Feedback, Select, submit, Text } from './common'
import { download } from '../core/storage'
import { csv } from './reportUtils'
import type { SubjectData } from '../../server/privacy'

// An authorised subject export is an explicit action. Keep it separate from shareable project archives.
export function privateExport(name: string, data: unknown) {
  const rows: (string | number)[][] = [['Поле', 'Значение']]
  function add(value: unknown, key: string) {
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) add(v, key ? key + '.' + k : k)
    } else if (value !== undefined) {
      if (
        typeof value === 'number' &&
        /(?:^|\.)(created|updated|verified|accepted|confirmed|expires|start|end|next_at|due|joined|resolved)$/.test(
          key,
        ) &&
        value > 1000000000000
      )
        rows.push([key, new Date(value).toISOString()])
      else rows.push([key, typeof value === 'boolean' ? (value ? 'Да' : 'Нет') : String(value ?? '')])
    }
  }
  add(data, '')
  download('Forma-' + name + '.csv', csv(rows), 'text/csv;charset=utf-8')
}
const kinds = {
  copy: 'Скачать мои данные',
  correct: 'Исправить имя и комментарий',
  withdraw: 'Отказаться от предложений',
  delete: 'Удалить данные заявки',
}
const effects = {
  copy: 'Выписка содержит контакты, данные проекта, версии расчёта и согласия. Сохраните файл в защищённом месте.',
  correct:
    'Новые значения заменят оба поля. Оставьте поле пустым, чтобы очистить его. Для изменения номера обратитесь в компанию.',
  withdraw:
    'Компания получит отказ от предложений по всем текущим заявкам с этого номера. Расчёт проекта продолжится.',
  delete:
    'Контакт, заметки и все версии проекта будут удалены из Forma, ссылки перестанут работать. Восстановить их из кабинета нельзя. Факт использования теста и необходимые подтверждения сохранятся.',
}
type Kind = keyof typeof kinds
export function SubjectRequest({ shop }: { shop?: string }) {
  const [slug, address] = useState(shop || ''),
    [lead, set] = useState(''),
    [phone, enter] = useState('')
  const [kind, pick] = useState<Kind>('copy'),
    [accept, agree] = useState(false)
  const [name, rename] = useState(''),
    [comment, edit] = useState('')
  const [id, challenge] = useState(''),
    [code, verify] = useState(''),
    [receipt, finish] = useState('')
  const task = useAction(),
    timer = useCountdown()
  const base = 'store/' + encodeURIComponent(slug.trim().toLowerCase()) + '/privacy/'
  const data = { phone, lead: lead.trim().toLowerCase(), kind, confirm: accept }
  function reset() {
    challenge('')
    verify('')
    finish('')
    agree(false)
    task.clear()
  }
  function send() {
    task.run(async () => {
      const next = await api<{ id: string; wait: number }>(base + 'code', data)
      challenge(next.id)
      timer.start(next.wait)
      verify('')
    })
  }
  function apply() {
    if (!id) {
      send()
      return
    }
    task.run(async () => {
      const res = await api<{ id: string; data?: SubjectData }>(base + 'request', {
        ...data,
        id,
        code,
        name,
        comment,
      })
      if (res.data) privateExport('мои-данные', res.data)
      finish(res.id)
      set('')
      enter('')
      rename('')
      edit('')
      verify('')
      challenge('')
    })
  }
  return (
    <section className="pf-card pf-stack">
      <h2>Данные по заявке</h2>
      {receipt ? (
        <div className="pf-stack">
          <div className="pf-alert good" role="status">
            {kinds[kind]} · запрос выполнен. Номер {receipt.slice(0, 8)}.
          </div>
          {kind === 'delete' && (
            <p>
              Если данные передавались специалистам вне Forma, свяжитесь также с мебельной компанией.
              Запрос отправлен владельцу её кабинета.
            </p>
          )}
          <button onClick={reset}>Другой запрос</button>
        </div>
      ) : (
        <form className="pf-stack" onSubmit={submit(apply)}>
          {!id ? (
            <>
              <p>
                Укажите полный номер заявки, полученный после отправки, и тот же телефон. Без номера
                заявки или доступа к телефону свяжитесь с мебельной компанией.
              </p>
              {!shop && (
                <Field
                  label="Адрес компании в Forma"
                  required
                  value={slug}
                  on={address}
                  help="Часть адреса после /s/ или перед доменом сервиса"
                  placeholder="my-workshop"
                  maxLength={40}
                />
              )}
              <Field
                label="Полный номер заявки"
                required
                autoCapitalize="none"
                autoComplete="off"
                value={lead}
                on={(v) => set(v.trim())}
                pattern="[0-9a-fA-F]{32}"
                help="32 знака, без символа №"
              />
              <Field
                label="Телефон из заявки"
                required
                autoComplete="tel"
                type="tel"
                value={phone}
                on={enter}
                maxLength={32}
              />
              <Select<Kind>
                label="Что нужно сделать"
                value={kind}
                on={(v) => {
                  pick(v)
                  agree(false)
                }}
                options={kinds}
              />
              {kind === 'correct' && (
                <>
                  <Field label="Имя для расчёта" value={name} on={rename} maxLength={80} />
                  <Text label="Комментарий для расчёта" value={comment} on={edit} maxLength={1000} />
                </>
              )}
              <p>{effects[kind]}</p>
              <Check required checked={accept} on={agree}>
                Подтверждаю запрос и использование номера для проверки через SMS
              </Check>
            </>
          ) : (
            <>
              <h3>{kinds[kind]}</h3>
              <p>{effects[kind]}</p>
              <p>Если номер и телефон совпали, придёт отдельный код для этого запроса.</p>
              <Field
                label="Код из SMS"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                on={verify}
                pattern="[0-9]{6}"
                maxLength={6}
              />
              <div className="pf-row">
                <button type="button" disabled={task.busy} onClick={reset}>
                  К данным
                </button>
                <button type="button" disabled={task.busy || !!timer.seconds} onClick={send}>
                  Новый код {timer.seconds ? 'через ' + timer.seconds + ' с' : ''}
                </button>
              </div>
            </>
          )}
          <Feedback {...task} />
          <div>
            <button
              className={id && kind === 'delete' ? 'pf-danger' : 'pf-primary'}
              disabled={!accept || task.busy}
            >
              {id ? kinds[kind] : 'Получить код для запроса'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
export function DataPage() {
  return (
    <div className="pf-main pf-stack pf-narrow">
      <Brand />
      <h1>Мои данные в Forma</h1>
      <p>
        Здесь можно обратиться по ранее отправленному проекту, даже если витрина сейчас закрыта. Данные
        бизнес-аккаунта доступны <a href="/app">в кабинете</a>.
      </p>
      <SubjectRequest />
    </div>
  )
}
