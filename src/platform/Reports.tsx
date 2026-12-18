import { Meter, Trend, percent } from './Dashboard'
import { uid } from '../core/model'
import { useState } from 'react'
import { usePeriod } from './PeriodFields'
import { api, date, useQuery, type Workplace } from './api'
import { labelAmount } from './schema'
import { devices, jobs, labels, rejection, sources } from './reportUtils'
import { Field, Loading, Metric, Select, submit } from './common'
type Group = {
  sales?: number
  orders?: number
  priced?: number
  key: string
  sessions: number
  totals: Record<string, number>
}
type Series = { n: number; total: number | null; median: number | null }
type Report = {
  losses: { entered: number; noQuote: number; noLead: number }
  experiment: number | null
  excluded: number
  actual: Group[]
  fallback: Group[]
  expenses: { setup: number | null; support: number | null }
  outcome: {
    leads: number
    stages: Record<string, number>
    response: Series
    preparation: Series
    received: Series
    margin: Series
  }
  sessions: number
  sales: number
  orders: number
  priced: number
  contacts: number
  projects: number
  average: number | null
  totals: Record<string, number>
  goods: { name: string; id: string; count: number }[]
  materials: Record<string, number>
  variants: { key: string; sessions: number; accepted: number }[]
  sources: Group[]
  dates: Group[]
  devices: Group[]
  refusals: Group[]
}
function ratio(a: number, b: number) {
  return b ? ((100 * a) / b).toFixed(1) + '%' : '—'
}
export function Reports({ w }: { w: Workplace }) {
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [source, via] = useState(''),
    [product, choose] = useState(''),
    [device, pick] = useState('')
  const args = new URLSearchParams({ source, product, device })
  const zone = w.data.company.timezone
  const range = usePeriod(zone, from, to)
  if (from) args.set('from', String(range.first))
  if (to) args.set('to', String(range.last))
  const q = useQuery<Report>(range.error ? '' : w.path + '/report?' + args)
  const [setup, onSetup] = useState(''),
    [support, onSupport] = useState(''),
    [request, renew] = useState(uid)
  const data = q.data
  const typical = (v: Series) =>
    v.n ? Math.round(v.median!) + ' мин · ' + v.n + ' наблюд.' : 'нет данных'
  const daily = new Map(data?.dates.map((row) => [row.key, row.sessions]))
  const dates = [...daily.keys()].sort()
  const day = 86400000
  const endDate = Date.parse(dates.at(-1) || '')
  const startDate = Math.max(Date.parse(dates[0] || ''), endDate - 29 * day)
  const points = []
  for (let t = startDate; t <= endDate; t += day) {
    const key = new Date(t).toISOString().slice(0, 10)
    points.push({ label: key.split('-').reverse().join('.'), value: daily.get(key) || 0 })
  }
  const chart = (name: string, groups: Group[], names: Record<string, string>, showSales = false) => (
    <section className="pf-card pf-stack" key={name}>
      <h3>{name}</h3>
      {!groups.length && <p>Нет наблюдений</p>}
      {!!groups.length && (
        <div className="pf-list">
          <table>
            <thead>
              <tr>
                <th>Группа</th>
                <th>Сессии</th>
                {showSales && (
                  <>
                    <th>Показы</th>
                    <th>Действия с 3D</th>
                  </>
                )}
                <th>Открытия</th>
                <th>Приняты</th>
                <th>Отказы</th>
                {showSales && (
                  <>
                    <th>Оплаты</th>
                    <th>Сумма заказов</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key}>
                  <td>{names[g.key] || g.key}</td>
                  <td>{g.sessions}</td>
                  {showSales && (
                    <>
                      <td>{g.totals.visit || 0}</td>
                      <td>{g.totals.interact || 0}</td>
                    </>
                  )}
                  <td>{g.totals.editor || 0}</td>
                  <td>{g.totals.accepted || 0}</td>
                  <td>{g.totals.refused || 0}</td>
                  {showSales && (
                    <>
                      <td>{g.orders || 0}</td>
                      <td>{g.priced ? labelAmount(g.sales || 0) : '—'}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
  return (
    <div className="pf-stack">
      <section className="pf-card pf-stack">
        <div className="pf-toolbar">
          {range.fields(start, end)}
          <Select label="Источник" value={source} on={via} options={{ '': 'Все', ...sources }} />
          <Select label="Устройство" value={device} on={pick} options={{ '': 'Все', ...devices }} />
          <Select
            label="Товар"
            value={product}
            on={choose}
            options={{
              '': 'Все',
              ...Object.fromEntries((w.draft.products || data?.goods || []).map((p) => [p.id, p.name])),
            }}
          />
        </div>
        {range.message}
        <small>Время компании · {zone}. Тестовые запросы из предпросмотра в отчёт не включены.</small>
      </section>
      {range.error ? null : !data ? (
        <Loading error={q.error} retry={q.refresh} />
      ) : (
        <>
          <div className="pf-metrics">
            <Metric name="Сессии" value={data.sessions} hint="За выбранный период" />
            <Metric name="Проекты" value={data.projects} hint="С добавлением мебели или расчётом" />
            <Metric name="Контакты" value={data.contacts} hint="Уникальные в заявках" />
            <Metric
              name="Средняя полная смета"
              hint="По принятым обращениям"
              value={data.average === null ? '—' : labelAmount(data.average)}
            />
          </div>
          <section className="pf-card pf-stack">
            <h2>Результаты заявок периода</h2>
            <p>
              Принято {data.outcome.leads} · дозвон {data.outcome.stages.reached} · квалифицировано{' '}
              {data.outcome.stages.qualified} · смета {data.outcome.stages.estimate} · замер{' '}
              {data.outcome.stages.measure} · договор {data.outcome.stages.contract} · этап оплаты{' '}
              {data.outcome.stages.paid} · отказы {data.outcome.stages.declined}.
            </p>
            <small>
              Первое достижение по отметкам менеджера, включая последующие изменения. Пропущенные этапы и
              старые записи без отметок не восстанавливаются.
            </small>
            <p>
              Медиана до первого контакта · {typical(data.outcome.response)}. Работа над предложением ·{' '}
              {typical(data.outcome.preparation)}.
            </p>
            <p>
              Фактические поступления по данным менеджера ·{' '}
              {data.outcome.received.n ? labelAmount(data.outcome.received.total) : 'не указаны'} (
              {data.outcome.received.n} из {data.outcome.leads}). Маржа ·{' '}
              {data.outcome.margin.n ? labelAmount(data.outcome.margin.total) : 'не указана'} (
              {data.outcome.margin.n} из {data.outcome.leads}). Это заявки периода, без банковской
              сверки.
            </p>
            <p>
              Затраты всей компании за период по дате записи · подключение{' '}
              {data.expenses.setup === null ? 'нет данных' : labelAmount(data.expenses.setup)}, поддержка{' '}
              {data.expenses.support === null ? 'нет данных' : labelAmount(data.expenses.support)}.
              Фильтры трафика к расходам не применяются.
            </p>
            {w.data.role === 'owner' && (
              <details>
                <summary>Записать расходы за сегодня</summary>
                <Field label="Подключение, ₽" value={setup} type="number" min={0} on={onSetup} />
                <Field label="Поддержка, ₽" value={support} type="number" min={0} on={onSupport} />
                <button
                  disabled={w.busy || !(+setup || +support)}
                  onClick={() =>
                    w.run(async () => {
                      await api(w.path + '/costs', { id: request, setup: +setup, support: +support })
                      renew(uid())
                      onSetup('')
                      onSupport('')
                      q.refresh()
                    })
                  }
                >
                  Добавить расходы
                </button>
              </details>
            )}
          </section>
          <section className="pf-card pf-stack">
            <div className="pf-row between">
              <h2>Оплаченные заказы · {data.orders}</h2>
              <strong>{data.priced ? labelAmount(data.sales) : 'Суммы не указаны'}</strong>
            </div>
            {!!data.orders && (
              <div>
                Сумма указана · {percent(data.priced, data.orders)}
                <Meter value={data.priced} max={data.orders} />
              </div>
            )}
            <small>
              Заявки за выбранный период, которые сейчас на этапе «Оплата». Менеджеры указали сумму для{' '}
              {data.priced} из {data.orders} заказов. Показы и действия в 3D видны только на сайте Forma
              и в 3D-виджете.
            </small>
          </section>
          <div className="pf-split">
            <section className="pf-card pf-stack">
              <h2>Действия посетителей</h2>
              <p>
                Из {data.losses.entered} сессий с открытием витрины или редактора без сметы осталось{' '}
                {data.losses.noQuote}. Получили смету без новой заявки · {data.losses.noLead}.
              </p>
              <small>
                Учитываются события внутри периода. Повтор к прежней заявке не создаёт новую. При
                блокировке событий данные неполные.
              </small>
              {Object.entries(labels).map(([k, v]) => (
                <div key={k}>
                  <div className="pf-row between">
                    {v}
                    <strong>{data.totals[k] || 0}</strong>
                  </div>
                  <div style={{ height: 6, background: '#edf0f5', borderRadius: 8 }}>
                    <div
                      style={{
                        height: 6,
                        width:
                          (100 * (data.totals[k] || 0)) / Math.max(1, ...Object.values(data.totals)) +
                          '%',
                        background: '#1668c6',
                        borderRadius: 8,
                      }}
                    />
                  </div>
                </div>
              ))}
              <p>
                Одна сессия может включать несколько проектов. Сохранения и открытия не считаются
                заявками. В средней сумме учитывается первая полная смета каждого принятого обращения.
                Сумма смет не является выручкой.
              </p>
            </section>
            <section className="pf-card pf-stack">
              <h2>Сравнение вариантов</h2>
              <p>
                Назначение для версии № {data.experiment ?? '—'} действует на товары, комнаты и виджеты.
                Прямая форма, ручное переключение и отсутствие WebGL меняют экран, но сохраняют группу. В
                обычном режиме сравнение выключено. Исключено событий других версий, без назначения или с
                конфликтом · {data.excluded}.
              </p>
              <small>
                Фактические открытия за период ·{' '}
                {data.actual
                  .map((r) => (r.key === 'form' ? 'форма' : '3D') + ' ' + r.totals.editor)
                  .join(', ') || 'нет данных'}
                . Причины ·{' '}
                {data.fallback
                  .map(
                    (r) =>
                      ((
                        ({
                          'no-webgl': 'нет WebGL',
                          'switch-form': 'переход в форму',
                          'direct-form': 'прямая форма',
                          'switch-3d': 'переход в 3D',
                        }) as Record<string, string>
                      )[r.key] || r.key) +
                      ' ' +
                      r.sessions,
                  )
                  .join(', ') || 'нет данных'}
                .
              </small>
              <p>
                Доля сессий с принятой заявкой = сессии с заявкой / все сессии в группе за выбранный
                период.
              </p>
              {data.variants.map((v) => (
                <Metric
                  key={v.key}
                  name={v.key === 'form' ? 'Форма с выбором изделия' : 'Конфигуратор'}
                  value={ratio(v.accepted, v.sessions)}
                  hint={
                    v.sessions ? (
                      <>
                        {v.accepted} из {v.sessions}
                        <Meter value={v.accepted} max={v.sessions} />
                      </>
                    ) : (
                      'Нет сессий'
                    )
                  }
                />
              ))}
              <small>
                Без контролируемого сравнения разница между группами не подтверждает прирост продаж.
              </small>
              {w.data.role === 'owner' && (
                <Select
                  label="Вариант для новых сессий"
                  value={w.draft.experiment}
                  on={(experiment) => w.edit({ experiment })}
                  options={{
                    off: 'Обычный режим',
                    form: 'Только форма',
                    configurator: 'Только редактор',
                    split: 'Случайное разделение 50 / 50',
                  }}
                />
              )}
              <p>
                После изменения опубликуйте витрину. В обоих вариантах покупатель подтверждает номер и
                отправляет конкретный проект.
              </p>
            </section>
          </div>
          <div className="pf-split">
            {chart('Источники', data.sources, sources, true)}
            {chart('Устройства', data.devices, devices)}
            <div className="pf-stack">
              {!!points.length && (
                <section className="pf-card pf-stack">
                  <h2>Сессии по дням</h2>
                  <small>До 30 дней по последнюю дату с событиями включительно</small>
                  <Trend name="Сессии" points={points} />
                </section>
              )}
              {chart(
                'Дни',
                [...data.dates].sort((a, b) => b.key.localeCompare(a.key)),
                {},
              )}
            </div>
            {chart('Причины отказов', data.refusals, rejection)}
          </div>
          <section className="pf-card pf-stack">
            <h2>Изделия и отделки в проектах</h2>
            {!data.goods.length && <p>Появятся после отправки первых проектов.</p>}
            {data.goods.map((g) => (
              <div key={g.id} className="pf-item">
                {g.name}
                <strong>{g.count}</strong>
              </div>
            ))}
            <div className="pf-row">
              {Object.entries(data.materials).map(([k, v]) => (
                <span className="pf-badge" key={k}>
                  {k} · {v}
                </span>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
type Connection = {
  crm: boolean
  webhook: string
  chat: string
  telegram: boolean
  history: {
    id: string
    type: string
    created: number
    state: keyof typeof jobs
    attempts: number
    last_error: string
  }[]
}
export function Connections({ w }: { w: Workplace }) {
  const q = useQuery<Connection>(w.path + '/connections')
  const [enableCrm, syncCrm] = useState<boolean>()
  const [pendingHook, set] = useState<string>(),
    [pendingChat, telegram] = useState<string>(),
    [secret, display] = useState('')
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />
  const webhook = pendingHook ?? q.data.webhook
  const chat = pendingChat ?? q.data.chat
  const crm = enableCrm ?? q.data.crm
  const changed = webhook !== q.data.webhook || chat !== q.data.chat || crm !== q.data.crm
  function save(rotate = false) {
    w.run(async () => {
      const r = await api<{ secret: string | null }>(w.path + '/connections', {
        webhook,
        chat,
        rotate,
        crm,
      })
      display(r.secret || '')
      q.refresh()
    }, 'Настройки сохранены')
  }
  function send(channel: string) {
    w.run(async () => {
      await api(w.path + '/connections/test', { channel })
      q.refresh()
    }, 'Проверка поставлена в очередь')
  }
  return (
    <div className="pf-stack">
      <section className="pf-card pf-stack">
        <h2>Каналы доставки</h2>
        <p>
          На почту сотрудника, в Telegram и во внешнюю CRM уходит уведомление с номером заявки. Телефон,
          адрес и состав проекта остаются в кабинете.
        </p>
        <div className="pf-row">
          <b>{w.data.connections?.mail || 'Укажите получателя'}</b>
          <button onClick={() => w.go('setup')}>Сменить получателя</button>
          <button onClick={() => send('mail')}>Проверить почту</button>
        </div>
        <form className="pf-stack" onSubmit={submit(() => save())}>
          <Field
            label="Telegram · ID чата"
            pattern="-?[0-9]{5,20}"
            patternHint="Введите от 5 до 20 цифр. Для групп в начале возможен минус"
            value={chat}
            on={telegram}
            disabled={!q.data.telegram}
            help={
              q.data.telegram
                ? 'Предварительно начните диалог с ботом.'
                : 'Владелец сервиса ещё не подключил Telegram.'
            }
          />
          <Field
            label="HTTPS-адрес вебхука"
            type="url"
            maxLength={512}
            pattern="[Hh][Tt][Tt][Pp][Ss]://.+"
            patternHint="Адрес должен начинаться с https://"
            value={webhook}
            on={(v) => {
              set(v)
              syncCrm(false)
            }}
            placeholder="https://crm.example.com/forma"
          />
          {webhook && (
            <label className="pf-check">
              <input type="checkbox" checked={crm} onChange={(e) => syncCrm(e.target.checked)} />
              Передавать в CRM идентификаторы заявки и версии, ссылку для сотрудника. Принимать
              подписанный статус.
            </label>
          )}
          <div className="pf-row">
            <button className="pf-primary" disabled={w.busy}>
              Сохранить
            </button>
            {q.data.webhook && (
              <>
                <button type="button" disabled={changed || w.busy} onClick={() => send('webhook')}>
                  Проверить вебхук
                </button>
                <button
                  type="button"
                  disabled={changed || w.busy}
                  onClick={() => {
                    if (confirm('Старый ключ сразу перестанет действовать. Продолжить?')) save(true)
                  }}
                >
                  Сменить ключ
                </button>
              </>
            )}
            {q.data.chat && (
              <button type="button" disabled={changed || w.busy} onClick={() => send('telegram')}>
                Проверить Telegram
              </button>
            )}
          </div>
          {changed && <small>Сохраните изменения перед проверкой подключения.</small>}
        </form>
        {secret && (
          <div className="pf-alert">
            Сохраните секрет проверки подписи. Он показывается один раз. <code>{secret}</code>
          </div>
        )}
        {w.info.local && <small>Локальная доставка записывается только в тестовый ящик.</small>}
      </section>
      <section className="pf-card pf-stack">
        <div className="pf-row between">
          <h2>История отправки</h2>
          <button onClick={q.refresh}>Обновить</button>
        </div>
        {q.data.history.map((h) => (
          <div className="pf-item" key={h.id}>
            <div>
              {h.type} · {date(h.created, w.data.company.timezone)}
              <small>{h.last_error}</small>
            </div>
            <span>
              {jobs[h.state]} · попыток {h.attempts}
            </span>
          </div>
        ))}
        {!q.data.history.length && <p>Отправок пока не было.</p>}
      </section>
    </div>
  )
}
