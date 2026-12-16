import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, CreditCard, ReceiptText, RefreshCw } from 'lucide-react'
import type { statement, teamAccount } from '../../server/billing'
import { api, appUrl, date, money, useQuery, useAction, type Workplace } from './api'
import { Brand, Check, Feedback, Field, Loading, Modal, Plan, submit } from './common'
import { download } from '../core/storage'

export type Entry = ReturnType<typeof statement>
type Account = ReturnType<typeof teamAccount>
export const transactionId = () => crypto.randomUUID().replaceAll('-', '')
export const paymentState = {
  creating: 'Уточняем результат',
  pending: 'Ожидает подтверждения',
  succeeded: 'Подтверждён',
  canceled: 'Отменён',
  review: 'Ручная проверка',
}
export const paymentType = { month: 'Подписка', renewal: 'Автопродление', service: 'Разовая услуга' }
export const channels: Record<string, string> = {
  bank: 'Безналичный расчёт',
  local: 'Локальная проверка',
  test: 'ЮKassa · тест',
  live: 'ЮKassa',
  disabled: 'Онлайн-оплата недоступна',
}
const checks: Record<string, string> = {
  pending: 'Регистрируется',
  succeeded: 'Регистрация подтверждена',
  canceled: 'Ошибка регистрации',
}
const pending = (state: string) => ['creating', 'pending', 'review'].includes(state)
function bankCopy(r: Entry, zone: string) {
  const b = r.bank
  if (!b?.buyer) return ''
  return [
    r.provider === 'bank' ? 'СЧЁТ НА ОПЛАТУ' : '',
    '№ ' + r.id + ' от ' + date(r.created, zone),
    'Действителен до ' + date(r.expires, zone) + ' (' + zone + ')',
    '',
    'Поставщик и платёжные реквизиты',
    b.seller,
    '',
    'Плательщик',
    b.buyer.name,
    'ИНН ' + b.buyer.inn + (b.buyer.kpp ? ' · КПП ' + b.buyer.kpp : ''),
    b.buyer.address,
    '',
    'Назначение платежа',
    r.description + ' по счёту № ' + r.id,
    'Количество 1',
    'Всего к оплате ' + money(r.amount),
    'Валюта RUB',
    'Укажите номер счёта в платёжном поручении. Услуга активируется после сверки поступления.',
  ].join('\n')
}
export function PaymentRow({
  row: r,
  zone,
  children,
  path,
  open = false,
}: {
  row: Entry
  zone: string
  children?: ReactNode
  path?: string
  open?: boolean
}) {
  const time = (n: number | null) => date(n, zone)
  const [detail, toggle] = useState(open)
  return (
    <section className="pf-card pf-stack">
      <div className="pf-row between">
        <div>
          <small>
            {time(r.created)} · {channels[r.provider]}
          </small>
          <h3>
            {paymentType[r.type]} · {money(r.amount)}
          </h3>
        </div>
        <span className={'pf-badge' + (r.state === 'succeeded' && !r.review ? '' : ' warn')}>
          {paymentState[r.state]}
        </span>
        <button onClick={() => toggle(!detail)} aria-expanded={detail}>
          {detail ? 'Свернуть' : 'Подробнее'}
        </button>
      </div>
      {r.reason && <p className="pf-alert">{r.reason}</p>}
      {r.state === 'pending' && r.expired && (
        <p>Срок ссылки истёк. Проверьте статус перед повторной оплатой.</p>
      )}
      {r.state === 'creating' && (
        <small>
          Связь с магазином может занять время. Сохраните этот номер и проверьте статус позже. Новый счёт
          пока создавать не нужно.
        </small>
      )}
      {detail && (
        <div className="pf-stack">
          <p>
            Счёт № {r.id} · {r.description} · версия условий {r.policy}
          </p>
          {r.external && <small>Операция магазина · {r.external}</small>}
          {r.reference && <small>Банковская выписка · {r.reference}</small>}
          {!!r.confirmed && (
            <p>
              Поступление {time(r.confirmed)}
              {r.end ? ' · период ' + time(r.start) + ' — ' + time(r.end) : ''}
              {r.revoked ? ' · отменён ' + time(r.revoked) : ''}
            </p>
          )}
          {r.receipt && (
            <p>Чек · {checks[r.receipt] || r.receipt}. Зарегистрированный чек направляется по email.</p>
          )}
          {r.bank && (
            <div className="pf-stack">
              <div className="pf-invoice pf-prose">{bankCopy(r, zone)}</div>
              {r.state !== 'canceled' && (
                <button onClick={() => download('Счёт-' + r.id + '.txt', bankCopy(r, zone))}>
                  <ReceiptText />
                  Скачать счёт
                </button>
              )}
            </div>
          )}
          {path &&
            r.documents.map((doc) => (
              <a key={doc.id} href={'/api/' + path + '/document/' + doc.id} download>
                {doc.name} · PDF
              </a>
            ))}
          <details>
            <summary>История · попыток сверки {r.attempts}</summary>
            {r.events.map((e) => (
              <p key={e.id}>
                {time(e.created)} · {e.reason}
              </p>
            ))}
          </details>
        </div>
      )}
      {r.refunds.map((f) => (
        <div key={f.id}>
          <strong>
            Возврат · {money(f.amount)} · {paymentState[f.state]}
          </strong>
          <p>
            {time(f.created)} · {f.reason} {f.problem}
          </p>
          {f.receipt && <small>Чек возврата · {checks[f.receipt]}</small>}
        </div>
      ))}
      {children}
    </section>
  )
}

export function LocalPayment() {
  const params = new URLSearchParams(location.search)
  const company = params.get('company') || '',
    id = params.get('id')
  const [data, set] = useState<{ company: string; amount: number; state: string; description: string }>()
  const task = useAction()
  const route = appUrl(company, 'billing')
  const send = (success?: boolean) =>
    task.run(async () => {
      set(await api('team/' + company + '/billing/local', { id, success }))
      if (success !== undefined) location.replace(route)
    })
  useEffect(() => {
    void send()
  }, [])
  return (
    <main className="pf-center">
      <div className="pf-card pf-stack pf-payment">
        <Brand />
        <span className="pf-badge warn">Локальный тест · деньги не списываются</span>
        {data && (
          <>
            <h2>{data.company}</h2>
            <p>{data.description}</p>
            {!!data.amount && <h1>{money(data.amount)}</h1>}
            {data.state === 'pending' && (
              <div className="pf-row">
                <button className="pf-primary" disabled={task.busy} onClick={() => send(true)}>
                  Подтвердить в тесте
                </button>
                <button disabled={task.busy} onClick={() => send(false)}>
                  Отклонить
                </button>
              </div>
            )}
          </>
        )}
        <Feedback {...task} />
        <a href={route}>Вернуться без подтверждения</a>
      </div>
    </main>
  )
}

function CompanyBilling({ w, d, refresh }: { w: Workplace; d: Account; refresh: () => void }) {
  const [customer, set] = useState(d.customer || { name: '', inn: '', kpp: '', address: '' })
  return (
    <details className="pf-card" open={!d.customer}>
      <summary>Реквизиты для безналичной оплаты {d.customer ? '· ' + d.customer.name : ''}</summary>
      <form
        className="pf-stack"
        onSubmit={submit(() =>
          w.run(async () => {
            await api(w.path + '/billing/customer', customer)
            refresh()
          }, 'Реквизиты сохранены'),
        )}
      >
        <Field
          label="Полное наименование"
          minLength={2}
          maxLength={220}
          value={customer.name}
          required
          on={(name) => set({ ...customer, name })}
        />
        <div className="pf-split">
          <Field
            label="ИНН"
            inputMode="numeric"
            value={customer.inn}
            pattern="[0-9]{10}|[0-9]{12}"
            patternHint="Введите 10 или 12 цифр ИНН"
            maxLength={12}
            required
            on={(inn) => set({ ...customer, inn })}
          />
          <Field
            label="КПП, если есть"
            pattern="[0-9]{9}"
            patternHint="Введите 9 цифр КПП или оставьте поле пустым"
            inputMode="numeric"
            maxLength={9}
            value={customer.kpp}
            on={(kpp) => set({ ...customer, kpp })}
          />
        </div>
        <Field
          label="Юридический адрес"
          minLength={5}
          maxLength={500}
          value={customer.address}
          on={(address) => set({ ...customer, address })}
          required
        />
        <button disabled={w.busy}>Сохранить реквизиты</button>
      </form>
    </details>
  )
}
type Buy = {
  order?: string
  amount: number
  provider: 'bank' | 'online'
  request: string
  description: string
}
function Authorize({
  purchase: x,
  w,
  d,
  close,
  refresh,
}: {
  purchase: Buy
  w: Workplace
  d: Account
  close: () => void
  refresh: () => void
}) {
  const task = useAction()
  const [accept, agree] = useState(false),
    [auto, enable] = useState(false)
  const path = w.path + '/billing'
  function pay() {
    task.run(async () => {
      const p = await api<Entry>(path + '/pay', {
        ...x,
        policy: d.version,
        auto,
        autoConsent: auto,
        accept,
      })
      if (p.url) {
        location.assign(p.url)
        return
      }
      refresh()
      close()
      requestAnimationFrame(() => document.querySelector('#operations')?.scrollIntoView())
    })
  }
  return (
    <Modal title={x.provider === 'bank' ? 'Выставить счёт' : 'Подтвердите условия'} close={close}>
      <form className="pf-stack" onSubmit={submit(pay)}>
        <p>
          {w.data.company.name} · {x.description} · {channels[x.provider === 'bank' ? 'bank' : d.mode]}
        </p>
        <h2>{money(x.amount)}</h2>
        {!x.order ? (
          <>
            <p>
              Один календарный месяц. При досрочной оплате время добавится к сроку. Тест закончится
              сразу. После отмены подписки оставшиеся места не возобновятся.
            </p>
            <p>
              Если подписка закончится, сохранятся витрина, ограниченная примерка, обработка полученных
              обращений и экспорт. Новые обращения и публикации приостановятся.
            </p>
          </>
        ) : (
          <p>
            Разовая услуга по согласованному заказу № {x.order.slice(0, 8)}. Срок подписки не меняется.
          </p>
        )}
        <details>
          <summary>Прочитать условия № {d.version}</summary>
          <div className="pf-prose">{w.data.policy.terms}</div>
        </details>
        <Check required checked={accept} on={agree}>
          Принимаю условия версии {d.version} и стоимость {money(x.amount)}
        </Check>
        {d.recurring && x.provider === 'online' && !x.order && (
          <Check checked={auto} on={enable}>
            Согласен сохранить способ оплаты и продлевать автоматически каждый месяц за {money(x.amount)}{' '}
            в дату окончания оплаченного периода. Отключение в разделе «Подписка» до списания.
          </Check>
        )}
        <Feedback {...task} />
        <button disabled={!accept || task.busy} className="pf-primary">
          {x.provider === 'bank'
            ? 'Получить счёт'
            : auto
              ? 'Оплатить и подключить продление'
              : 'Оплатить один раз'}{' '}
          <ArrowRight />
        </button>
        <button type="button" disabled={task.busy} onClick={close}>
          Отмена
        </button>
      </form>
    </Modal>
  )
}

export function Billing({ w }: { w: Workplace }) {
  const path = w.path + '/billing'
  const { data: d, error, refresh } = useQuery<Account>(path)
  const [purchase, buy] = useState<Buy>()
  const [agreeOffer, decide] = useState<number>()
  const [auto, allow] = useState(false),
    [save, link] = useState(false)
  const c = w.data.company,
    zone = c.timezone,
    a = w.data.access
  const working =
    d?.history.some((p) => ['creating', 'pending'].includes(p.state) && p.provider !== 'bank') ||
    d?.binding?.state === 'pending'
  useEffect(() => {
    if (!working) return
    const handle = setInterval(() => {
      if (!document.hidden) {
        refresh()
        w.refresh()
      }
    }, 15000)
    return () => clearInterval(handle)
  }, [working])
  if (!d) return <Loading error={error} retry={refresh} />
  const reload = () => {
    refresh()
    w.refresh()
  }
  const next = d.history.find((p) => !p.order && pending(p.state))
  const stop = (forget = false) =>
    w.run(async () => {
      if (
        !confirm(
          (forget ? 'Удалить привязку и остановить продление?' : 'Отключить автопродление?') +
            ' Оплаченный срок сохранится. Операции, уже принятые провайдером, могут завершиться.',
        )
      )
        return
      await api(path + '/auto', { action: forget ? 'forget' : 'stop' })
      reload()
    })
  const check = (id: string, kind = 'payments') =>
    w.run(async () => {
      await api(path + '/check', { id, kind })
      reload()
    })
  function actions(amount: number, description: string, order?: string) {
    const select = (provider: Buy['provider']) =>
      buy({ amount, description, order, provider, request: transactionId() })
    return (
      <div className="pf-row">
        {d!.mode !== 'disabled' && (
          <button className="pf-primary" onClick={() => select('online')}>
            <CreditCard />
            {order ? 'Оплатить услугу' : 'Оплатить месяц'}
          </button>
        )}
        {d!.bank && (
          <button onClick={() => select('bank')} disabled={!d!.customer}>
            <ReceiptText />
            Выставить счёт
          </button>
        )}
        {d!.mode === 'disabled' && !d!.bank && <p>Платёжные каналы пока не подключены.</p>}
      </div>
    )
  }
  const b = d.binding
  const proposed = w.data.proposed
  const answer = (accept: boolean) =>
    w.run(
      async () => {
        if (!proposed) return
        await api(w.path + '/policy', {
          version: proposed.id,
          amount: proposed.price,
          accept,
          confirm: true,
        })
        decide(undefined)
        reload()
      },
      accept
        ? 'Условия обновлены. Продление вручную.'
        : 'Предложение отклонено. Действуют прежние условия.',
    )
  return (
    <>
      {proposed && (
        <section className="pf-card pf-stack">
          <h2>Предложение · версия № {proposed.id}</h2>
          <p>
            Сейчас {money(d.amount)} в месяц. После принятия применятся новые лимиты. Ранее оплаченный
            срок сохранится. Новая цена действует со следующей оплаты. Автопродление остановится,
            включите его отдельно при необходимости.
          </p>
          <Plan policy={proposed} />
          <Check checked={agreeOffer === proposed.id} on={(v) => decide(v ? proposed.id : undefined)}>
            Принимаю условия № {proposed.id} и стоимость {money(proposed.price)} в месяц
          </Check>
          <div className="pf-row">
            <button
              disabled={agreeOffer !== proposed.id || w.busy}
              className="pf-primary"
              onClick={() => answer(true)}
            >
              Подтвердить смену тарифа
            </button>
            <button disabled={w.busy} onClick={() => answer(false)}>
              Оставить прежний тариф
            </button>
          </div>
        </section>
      )}
      {['local', 'test'].includes(d.mode) && (
        <div className="pf-alert">{channels[d.mode]} · без реального перевода средств</div>
      )}
      <section className="pf-card pf-stack">
        <div className="pf-row between">
          <h2>{w.data.policy.name}</h2>
          <span className={'pf-badge' + (a.edit ? '' : ' warn')}>{a.label}</span>
        </div>
        <h2>{money(d.amount)} в месяц</h2>
        <p>{w.data.policy.features}</p>
        <p>
          {c.paidUntil
            ? 'Оплачено до ' + date(c.paidUntil, zone)
            : 'Тест без срока и карты · осталось ' + a.remaining + ' из ' + a.capacity}{' '}
          · {zone}
        </p>
        {a.grace && (
          <div className="pf-alert">
            Доступ до {date(c.graceUntil, zone)}. Проверьте незавершённый платёж или продлите вручную.
          </div>
        )}
        {d.auto ? (
          <p>
            Следующее списание {money(d.amount)} · {date(c.paidUntil, zone)}. До этой даты вы можете
            отказаться от продления. Оплаченный срок сохранится.
          </p>
        ) : (
          <p>
            Продление вручную. После окончания периода новые обращения и публикации остановятся, витрина
            и полученные проекты сохранятся.
          </p>
        )}
        {a.mode === 'blocked' ? (
          <p>Доступ заблокирован. Свяжитесь с поддержкой.</p>
        ) : next ? (
          <a href="#operations">Проверить незавершённый счёт № {next.id.slice(0, 8)}</a>
        ) : !d.auto && d.amount ? (
          actions(d.amount, w.data.policy.name)
        ) : null}
        {d.auto && <button onClick={() => stop()}>Отключить автопродление</button>}
        {d.bank && !d.customer && <small>Для выставления счёта заполните реквизиты ниже.</small>}
        <details>
          <summary>Действующий тариф и лимиты</summary>
          <Plan policy={{ ...w.data.policy, price: d.amount }} />
        </details>
      </section>
      {(d.saved || (d.recurring && a.paid) || next?.auto) && (
        <section className="pf-card pf-stack">
          <h2>Способ оплаты</h2>
          <p>
            Данные карты остаются у платёжного сервиса.{' '}
            {d.saved ? 'Привязка сохранена.' : 'Активной привязки нет.'}
          </p>
          {d.auto && (
            <p>Для замены отключите текущее продление. С новой картой согласие можно дать заново.</p>
          )}
          {!d.auto && d.recurring && a.paid && !next && (
            <>
              {d.saved && (
                <>
                  <Check checked={auto} on={allow}>
                    Согласен на автопродление по условиям № {d.version} каждый месяц за {money(d.amount)}
                    , начиная с {date(c.paidUntil, zone)}
                  </Check>
                  <button
                    disabled={w.busy || !auto}
                    onClick={() =>
                      w.run(async () => {
                        await api(path + '/auto', {
                          action: 'start',
                          amount: d.amount,
                          policy: d.version,
                          autoConsent: auto,
                        })
                        allow(false)
                        reload()
                      })
                    }
                  >
                    Включить автопродление
                  </button>
                </>
              )}
              {b && pending(b.state) ? (
                <div className="pf-row">
                  {b.url && <a href={b.url}>Завершить привязку</a>}
                  <button onClick={() => check(b.id, 'bindings')}>Проверить привязку</button>
                  <small>{b.problem}</small>
                </div>
              ) : (
                <>
                  <Check checked={save} on={link}>
                    Разрешаю сохранить способ для будущих оплат. Привязка без списания.
                  </Check>
                  <button
                    disabled={w.busy || !save}
                    onClick={() =>
                      w.run(async () => {
                        const out = await api<{ binding: Account['binding'] }>(path + '/bind', {
                          id: transactionId(),
                          accept: save,
                        })
                        if (out.binding?.url) location.assign(out.binding.url)
                        link(false)
                        reload()
                      })
                    }
                  >
                    {d.saved ? 'Заменить способ оплаты' : 'Привязать карту'}
                  </button>
                </>
              )}
            </>
          )}
          {(d.saved || (b && pending(b.state)) || next?.auto) && (
            <button onClick={() => stop(true)} disabled={w.busy}>
              Удалить привязку и отозвать согласие
            </button>
          )}
        </section>
      )}
      {d.bank && <CompanyBilling w={w} d={d} refresh={reload} />}
      {d.orders
        .filter((o) => !d.history.some((p) => p.order === o.id && p.state !== 'canceled'))
        .map((o) => (
          <section key={o.id} className="pf-card pf-stack">
            <h2>
              {o.type === 'model' ? 'Подготовка модели' : 'Индивидуальный дизайн'} · {money(o.price)}
            </h2>
            <p>Заказ № {o.id.slice(0, 8)} · оплачивается отдельно от подписки</p>
            {a.mode !== 'blocked' && actions(o.price, 'Разовая услуга', o.id)}
          </section>
        ))}
      <div id="operations" className="pf-row between">
        <h2>Операции и документы</h2>
        <button onClick={reload}>
          <RefreshCw />
          Обновить
        </button>
      </div>
      {!d.history.length && <p>Счетов пока нет</p>}
      {d.history.map((r) => (
        <PaymentRow key={r.id} row={r} zone={zone} path={path} open={pending(r.state)}>
          <div className="pf-row">
            {r.url && (
              <a className="pf-btn pf-primary" href={r.url}>
                Продолжить оплату
              </a>
            )}
            {r.provider === 'bank' && r.state === 'pending' && (
              <button
                onClick={() =>
                  w.run(async () => {
                    if (!confirm('Подтверждаете, что перевода по этому счёту не было?')) return
                    await api(path + '/cancel-bank', { id: r.id, confirm: true })
                    reload()
                  })
                }
              >
                Отменить неоплаченный счёт
              </button>
            )}
            {r.provider !== 'bank' && r.state !== 'canceled' && (
              <button disabled={w.busy} onClick={() => check(r.id)}>
                Проверить статус
              </button>
            )}
            {r.refunds
              .filter((f) => pending(f.state))
              .map((f) => (
                <button key={f.id} onClick={() => check(f.id, 'refunds')}>
                  Проверить возврат
                </button>
              ))}
          </div>
        </PaymentRow>
      ))}
      <details className="pf-card">
        <summary>История согласий</summary>
        {d.consents.map((r) => (
          <p key={r.id}>
            {date(r.created, zone)} · {r.purpose === 'auto' ? 'Автопродление' : 'Оплата'} · версия{' '}
            {r.version} · {r.decision ? 'принято' : 'отозвано'}
          </p>
        ))}
      </details>
      {purchase && (
        <Authorize w={w} d={d} purchase={purchase} refresh={reload} close={() => buy(undefined)} />
      )}
    </>
  )
}
