import { Meter, percent } from './Dashboard'
import { useState } from 'react'
import { usePeriod } from './PeriodFields'
import { date, money, useQuery } from './api'
import { Check, Field, Loading, Metric, Select } from './common'
import { utcTime, csv } from './reportUtils'
import { PaymentRow, paymentState, paymentType, transactionId, channels, type Entry } from './Billing'
import { Decision, Log, Name, type PanelProps, type Audit } from './Control'
import { download } from '../core/storage'

type Results = { payments: Entry[]; mode: string; grace: Audit[] }
const zone = 'Europe/Moscow'
function Transaction({ p, row: r }: { p: PanelProps; row: Entry }) {
  const [reference, ref] = useState(''),
    [received, when] = useState(''),
    [value, enter] = useState(''),
    [revoke, set] = useState(false)
  const [external, providerId] = useState(''),
    [request, renew] = useState(transactionId)
  const cents = Math.round(+value * 100)
  const amount = Number.isSafeInteger(cents) ? cents : 0
  const rest = r.amount - r.refunded
  const bank = r.provider === 'bank'
  const c = p.data.list.find((c) => c.id === r.company)
  const evidence = (
    <>
      <Field
        label="Уникальный номер по выписке"
        value={reference}
        required
        minLength={4}
        maxLength={120}
        on={ref}
      />
      <Field type="datetime-local" label="Время по выписке, МСК" value={received} on={when} required />
    </>
  )
  const sum = (
    <Field
      label="Фактическая сумма, ₽"
      value={value}
      on={enter}
      required
      type="number"
      step=".01"
      min=".01"
      max={r.amount / 100}
    />
  )
  const externalField = (
    <Field
      label="Идентификатор в магазине"
      value={external}
      maxLength={90}
      on={providerId}
      help="Вводите при потере ответа или для уже проведённого внешнего возврата."
    />
  )
  const transfer = { reference, received: received ? utcTime(received, zone) : 0 }
  const reset = () => {
    ref('')
    when('')
    enter('')
    set(false)
    providerId('')
    renew(transactionId())
  }
  const pending = r.refunds.find((f) => ['pending', 'review', 'creating'].includes(f.state))
  return (
    <PaymentRow row={r} zone={zone}>
      <div className="pf-row between">
        <Name p={p} id={r.company} />
        <small>№ {r.id.slice(0, 8)}</small>
        <div className="pf-row">
          {bank &&
            (r.state === 'pending' ||
              (r.state === 'canceled' && r.reason?.startsWith('Срок счёта истёк'))) && (
              <Decision
                p={p}
                title="Подтвердить по выписке"
                path="finance/confirm"
                payload={{ id: r.id, ...transfer, amount }}
                done={reset}
                effect={
                  'Только по банковской выписке. ' +
                  (r.order
                    ? 'Заказ будет отмечен оплаченным.'
                    : 'Месяц зачислится компании ' + c?.name + '.') +
                  ' Ожидается ' +
                  money(r.amount) +
                  '.'
                }
              >
                {sum}
                {evidence}
              </Decision>
            )}
          {!bank && r.state !== 'canceled' && (
            <Decision
              p={p}
              title="Сверить с магазином"
              path="finance/sync"
              done={reset}
              payload={{ id: r.id, external: external || undefined }}
              effect="Сервер проверит статус у провайдера и применит подтверждённое поступление."
            >
              {!r.external && externalField}
            </Decision>
          )}
          {r.state === 'review' && !r.external && p.data.now > r.created + 86400000 && (
            <Decision
              p={p}
              title="Подтвердить отсутствие операции"
              path="finance/case"
              payload={{ id: r.id, status: 'absent' }}
              effect="Только при документальном подтверждении магазина. Счёт будет закрыт без зачисления."
            />
          )}
          {r.state === 'succeeded' && (
            <>
              <Decision
                p={p}
                title={r.review ? 'Закрыть проверку' : 'Отметить спорным'}
                path="finance/case"
                payload={{ id: r.id, status: r.review ? 'resolved' : 'open' }}
                effect={
                  r.review
                    ? 'Будет снята отметка. Автопродление останется в текущем состоянии.'
                    : 'У подписки отключится продление. Срок и поступление сохранятся.'
                }
              />
              {pending ? (
                <Decision
                  p={p}
                  title="Сверить возврат"
                  path="finance/sync"
                  payload={{ id: pending.id, kind: 'refunds', external: external || undefined }}
                  done={reset}
                  effect="Проверка зачислит только подтверждённый возврат."
                >
                  {externalField}
                </Decision>
              ) : (
                rest > 0 && (
                  <Decision
                    p={p}
                    title={bank ? 'Отразить возврат по выписке' : 'Оформить возврат'}
                    path="finance/refund"
                    done={reset}
                    payload={{
                      id: r.id,
                      request,
                      amount,
                      revoke,
                      bank: bank ? transfer : undefined,
                      external: external || undefined,
                    }}
                    effect={
                      'Доступно к возврату ' +
                      money(rest) +
                      '. ' +
                      (bank
                        ? 'Деньги уже должны быть отправлены банком.'
                        : external
                          ? 'Будет проверен указанный возврат, новый запрос не отправится.'
                          : 'Без номера внешнего возврата будет отправлен запрос провайдеру. В рабочем режиме деньги спишутся с продавца.')
                    }
                  >
                    {sum}
                    {bank ? evidence : externalField}
                    {!r.order && rest === r.amount && c?.paidUntil === r.end && (
                      <Check checked={revoke} on={set}>
                        При полном возврате отменить оставшуюся часть последнего месяца и автопродление.
                        Иначе срок сохранится.
                      </Check>
                    )}
                  </Decision>
                )
              )}
            </>
          )}
        </div>
      </div>
    </PaymentRow>
  )
}
export function Finance(p: PanelProps & { filter: string }) {
  const { data: d, error, refresh } = useQuery<Results>('control/finance', p.version)
  const [filter, choose] = useState(p.filter),
    [company, pick] = useState(''),
    [type, kind] = useState(''),
    [q, search] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState('')
  const range = usePeriod(zone, from, to)
  if (!d) return <Loading error={error} retry={refresh} />
  const rows = d.payments.filter(
    (r) =>
      (!company || r.company === company) &&
      (!type || r.type === type) &&
      !range.error &&
      r.created >= range.first &&
      r.created <= range.last &&
      [r.id, r.external, r.reference, r.description]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase().trim()) &&
      (!filter ||
        r.state === filter ||
        (filter === 'review' && !!r.review) ||
        (filter === 'overdue' && r.expired && r.state !== 'succeeded') ||
        (filter === 'bank' && r.provider === 'bank') ||
        (filter === 'refunds' && r.refunds.length > 0) ||
        r.refunds.some((v) => filter === 'refund.' + v.state)),
  )
  const review = d.payments.filter((r) => r.review || r.state === 'review').length
  const refunds = d.payments.reduce((s, r) => s + r.refunded, 0)
  const gross = d.payments.filter((r) => r.state === 'succeeded').reduce((s, r) => s + r.amount, 0)
  function exportRows() {
    download(
      'Операции.csv',
      csv([
        [
          'Счёт',
          'Компания',
          'Канал',
          'Тип',
          'Создан',
          'Поступление',
          'Статус',
          'Сумма ₽',
          'Возвращено ₽',
          'Срок до',
        ],
        ...rows.map((r) => [
          r.id,
          r.company,
          channels[r.provider],
          paymentType[r.type],
          date(r.created),
          date(r.confirmed),
          paymentState[r.state],
          r.amount / 100,
          r.refunded / 100,
          date(r.end),
        ]),
      ]),
      'text/csv',
    )
  }
  return (
    <>
      <div className="pf-metrics">
        <Metric
          name="Чистые поступления"
          value={money(p.data.cash)}
          hint="Все подтверждённые операции за вычетом возвратов, до комиссий"
          click={() => choose('succeeded')}
        />
        <Metric
          name="В месяц по подпискам"
          value={money(p.data.mrr)}
          hint="Только действующие оплаченные периоды"
          click={() => p.go('companies', 'active')}
        />
        <Metric
          name="Нужна сверка"
          value={review}
          alert={!!review}
          hint={review ? 'Проверить платежи' : 'Очередь пуста'}
          click={() => choose('review')}
        />
        <Metric
          name="Возвраты"
          value={money(refunds)}
          hint={
            gross ? (
              <>
                {percent(refunds, gross)} от оплат в журнале
                <Meter value={refunds} max={gross} />
              </>
            ) : (
              'В журнале нет оплат'
            )
          }
          click={() => choose('refunds')}
        />
      </div>
      <div className="pf-card pf-stack">
        <div className="pf-row between">
          <h2>Платежи · {channels[d.mode]}</h2>
          <button disabled={!rows.length} onClick={exportRows}>
            Скачать CSV · {rows.length}
          </button>
        </div>
        <div className="pf-toolbar">
          <Select
            label="Компания"
            value={company}
            on={pick}
            options={{
              '': 'Все компании',
              ...Object.fromEntries(p.data.list.map((c) => [c.id, c.name])),
            }}
          />
          <Select label="Вид" value={type} on={kind} options={{ '': 'Все', ...paymentType }} />
          <Select
            label="Статус"
            value={filter}
            on={choose}
            options={{
              '': 'Любой',
              ...paymentState,
              bank: 'Безналичные счета',
              overdue: 'Просроченные',
              refunds: 'Все возвраты',
              ...Object.fromEntries(
                Object.entries(paymentState).map(([k, v]) => ['refund.' + k, 'Возврат · ' + v]),
              ),
            }}
          />
        </div>
        <div className="pf-toolbar">
          <Field label="Счёт или номер операции" type="search" value={q} on={search} />
          {range.fields(start, end, 'Создан с')}
        </div>
        {range.message || (
          <p>
            Поступления по выбранным счетам за вычетом возвратов ·{' '}
            {money(rows.reduce((s, r) => s + (r.confirmed ? r.amount - r.refunded : 0), 0))}
          </p>
        )}
      </div>
      {range.error ? null : rows.length ? (
        rows.map((r) => <Transaction key={r.id} p={p} row={r} />)
      ) : (
        <p>Здесь пока нет операций</p>
      )}
      <h2>Продления, льготы и возвраты</h2>
      <Log rows={d.grace.filter((r) => !company || r.company === company)} />
    </>
  )
}
