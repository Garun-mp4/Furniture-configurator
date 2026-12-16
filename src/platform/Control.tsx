import { Meter, percent, Breakdown, Trend } from './Dashboard'
import { useEffect, useState, useRef, type RefObject, type ReactNode } from 'react'
import {
  Building2,
  ChartPie,
  CircleDollarSign,
  FileCheck2,
  History,
  LogOut,
  Palette,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  RefreshCw,
} from 'lucide-react'
import type { summary } from '../../server/admin'
import type { Zone } from './schema'
import {
  SectionNav,
  Sidebar,
  Check,
  Feedback,
  Field,
  Loading,
  Metric,
  Modal,
  Plan,
  Select,
  submit,
  Text,
} from './common'
import { SessionList, SignIn } from './Account'
import {
  api,
  date,
  money,
  RequestError,
  roles,
  useAction,
  useQuery,
  type Info,
  type Session,
  type Policy,
  type Role,
  type Run,
} from './api'
import { csv, disputes, jobs, sources, stages, utcTime } from './reportUtils'
import { Finance } from './Finance'
import { Production } from './Production'
import { download } from '../core/storage'
import { useListHistory } from './listHistory'

const sections = {
  dashboard: ['Обзор', ChartPie],
  companies: ['Компании', Building2],
  disputes: ['Заявки и споры', Scale],
  production: ['Дизайн и производство', Palette],
  finance: ['Финансы', CircleDollarSign],
  policy: ['Тарифы', SlidersHorizontal],
  ops: ['Эксплуатация', History],
  access: ['Безопасность', ShieldCheck],
} as const
const labels = {
  draft: 'Черновик',
  trial: 'Тест',
  limit: 'Лимит исчерпан',
  paid: 'Оплачено',
  grace: 'Льготный период',
  expired: 'Срок истёк',
  blocked: 'Заблокировано',
}
type Tab = keyof typeof sections
type Company = ReturnType<typeof summary>['list'][number]
type Stat = ReturnType<typeof summary> & {
  sessions: Session[]
  policies: { id: number; created: number; policy: Policy; reason: string }[]
  verifiedUntil: number
}
type Props = {
  data: Stat
  info: Info
  refresh: () => void
  version: number
  go: (tab: Tab, filter?: string) => void
  card: (id: string) => void
  run: Run
}
const bytes = (n: number) =>
  n < 1024
    ? n + ' Б'
    : n < 1048576
      ? (n / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' КиБ'
      : (n / 1048576).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' МиБ'
const day = 86400000
function options(data: Stat) {
  const rules: Record<string, [string, (c: Company) => boolean]> = {
    all: ['Все компании', () => true],
    active: ['Активные подписки', (c) => c.mode === 'paid' && c.currentPayment > 0],
    trials: ['На тесте', (c) => c.mode === 'trial'],
    limit: ['Исчерпали тест', (c) => c.mode === 'limit'],
    drafts: ['Черновики', (c) => c.mode === 'draft'],
    registrations: ['За 30 дней', (c) => c.created > data.now - 30 * day],
    published: ['Опубликованные', (c) => !!c.published],
    first: ['Получили заявку', (c) => !!c.first],
    converted: ['Оплатили хотя бы раз', (c) => c.converted],
    churn: ['Ушли после оплаты', (c) => c.converted && c.mode === 'expired'],
    soon: [
      'Продление за 7 дней',
      (c) => c.auto && c.paidUntil > data.now && c.paidUntil <= data.now + day * 7,
    ],
    grace: ['Льготный период', (c) => c.mode === 'grace'],
    review: ['Проверка теста', (c) => c.review === 'pending'],
    blocked: ['Заблокированные', (c) => c.blocked],
  }
  for (const [mode, name] of Object.entries(labels))
    rules['status-' + mode] = ['Доступ · ' + name, (c) => c.mode === mode]
  for (const n of [3, 2, 1])
    rules['left' + n] = ['Осталось заявок · ' + n, (c) => c.mode === 'trial' && c.remaining === n]
  return rules
}
export function Control({ info }: { info: Info }) {
  const task = useAction()
  const [version, renew] = useState(0)
  const { data, error, refresh } = useQuery<Stat>('control', version)
  const [url, move] = useState(() => new URL(location.href))
  useEffect(() => {
    function back() {
      move(new URL(location.href))
      task.clear()
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])
  if (error instanceof RequestError && error.status === 401)
    return <SignIn info={info} admin done={refresh} />
  if (!data) return <Loading full error={error} retry={refresh} />
  const tab = url.searchParams.get('tab') || 'dashboard'
  const active = Object.hasOwn(sections, tab) ? (tab as Tab) : 'dashboard'
  const filter = url.searchParams.get('filter') || ''
  const current = data.list.find((c) => c.id === url.searchParams.get('id'))
  function change(tab: Tab, filter = '', id = '') {
    const next = new URL('/control', location.origin)
    next.searchParams.set('tab', tab)
    if (filter) next.searchParams.set('filter', filter)
    if (id) next.searchParams.set('id', id)
    history.pushState(null, '', next)
    move(next)
    task.clear()
    window.scrollTo(0, 0)
  }
  const p: Props = {
    data,
    info,
    version,
    refresh: () => renew((v) => v + 1),
    run: task.run,
    card: (id) => change('companies', '', id),
    go: change,
  }
  const views: Record<Tab, () => ReactNode> = {
    dashboard: () => <Overview {...p} />,
    companies: () =>
      current ? (
        <CompanyPage key={current.id} {...p} c={current} />
      ) : (
        <Directory key={filter} {...p} filter={filter} />
      ),
    disputes: () => <Claims {...p} filter={filter} />,
    finance: () => <Finance {...p} filter={filter} />,
    production: () => <Production key={filter} {...p} filter={filter} />,
    policy: () => <Tariffs {...p} />,
    ops: () => <Operations {...p} filter={filter} />,
    access: () => (
      <div className="pf-card pf-stack">
        <h2>Сессии владельца</h2>
        <p>
          Для опасных действий нужны пароль и новый код из приложения. Подтверждение действует пять
          минут. Восстановление возможно только из консоли с резервным ключом.
        </p>
        <SessionList sessions={data.sessions} run={p.run} reload={p.refresh} admin />
      </div>
    ),
  }
  return (
    <div className="pf-shell">
      <Sidebar>
        <span className="pf-badge">Управление</span>
        <SectionNav active={active} label="Управление платформой">
          {Object.entries(sections).map(([k, [name, Icon]]) => (
            <button
              key={k}
              aria-label={name}
              aria-current={k === active ? 'page' : undefined}
              onClick={() => change(k as Tab)}
            >
              <Icon />
              {name}
            </button>
          ))}
        </SectionNav>
        <button
          aria-label="Выйти"
          className="pf-bottom"
          onClick={() =>
            task.run(async () => {
              await api('control/logout', {})
              location.reload()
            })
          }
        >
          <LogOut />
          <span>Выйти</span>
        </button>
      </Sidebar>
      <main className="pf-main">
        <div className="pf-top pf-row between">
          <div>
            <small>{info.local ? 'Локальная проверка · ' : ''}Владелец Forma · МСК</small>
            <h1>{current?.name || sections[active][0]}</h1>
          </div>
          <button aria-label="Обновить данные" onClick={p.refresh}>
            <RefreshCw />
          </button>
        </div>
        <div key={active} className="pf-stack pf-content">
          <div className="pf-sticky">
            <Feedback {...task} />
          </div>
          {views[active]()}
        </div>
      </main>
    </div>
  )
}
function Overview(p: Props) {
  const { data: d, go } = p
  const rules = options(d)
  const n = d.list.length
  const count = (id: string) => d.list.filter(rules[id][1]).length
  const active = count('active')
  const recent = count('registrations')
  const prev = d.list.filter((c) => c.created <= d.now - 30 * day && c.created > d.now - 60 * day).length
  const bins = Array<number>(30).fill(0)
  for (const company of d.list) {
    const age = Math.floor((d.now - company.created) / day)
    if (age >= 0 && age < 30) bins[29 - age]++
  }
  const short = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
  const colors = {
    paid: '#14846e',
    trial: '#296ad3',
    draft: '#afbfda',
    limit: '#de852f',
    grace: '#8664bd',
    expired: '#677283',
    blocked: '#bd4958',
  }
  const metric = (id: string, base?: number) => {
    const value = count(id)
    return (
      <Metric
        key={id}
        name={rules[id][0]}
        value={value}
        click={() => go('companies', id)}
        hint={
          base ? (
            <>
              {percent(value, base)} {id.startsWith('left') ? 'на тесте' : 'всех компаний'}
              <Meter value={value} max={base} />
            </>
          ) : undefined
        }
      />
    )
  }
  return (
    <>
      <div className="pf-metrics pf-headlines">
        <Metric
          name="Все компании"
          value={n}
          hint={'Опубликовано · ' + count('published')}
          click={() => go('companies', 'all')}
        />
        <Metric
          name="Активные подписки"
          value={active}
          hint={
            n ? (
              <>
                {percent(active, n)} компаний
                <Meter value={active} max={n} />
              </>
            ) : (
              'Пока нет компаний'
            )
          }
          click={() => go('companies', 'active')}
        />
        <Metric
          name="На тесте"
          value={count('trials')}
          hint={'Одна заявка до лимита · ' + count('left1')}
          click={() => go('companies', 'trials')}
        />
        <Metric
          name="В месяц по подпискам"
          value={money(d.mrr)}
          hint="Действующие оплаты"
          click={() => go('companies', 'active')}
        />
      </div>
      <div className="pf-split pf-charts">
        <section className="pf-card pf-stack">
          <div className="pf-row between">
            <h2>Регистрации</h2>
            <button className="pf-link" onClick={() => go('companies', 'registrations')}>
              За 30 дней →
            </button>
          </div>
          <div className="pf-row">
            <strong className="pf-big">{recent}</strong>
            <span className="pf-change">
              {prev
                ? recent === prev
                  ? 'Без изменений'
                  : (recent > prev ? '+' : '−') + percent(Math.abs(recent - prev), prev)
                : 'Ранее не было регистраций'}
            </span>
          </div>
          <small>Предыдущие 30 дней · {prev}. Учитываются компании из текущего списка.</small>
          <Trend
            points={bins.map((value, i) => ({ label: short.format(d.now - (29 - i) * day), value }))}
            name="За сутки"
          />
        </section>
        <section className="pf-card pf-stack">
          <h2>Доступ компаний</h2>
          <Breakdown
            parts={(Object.keys(colors) as (keyof typeof colors)[]).map((mode) => ({
              label: labels[mode],
              color: colors[mode],
              value: count('status-' + mode),
              open: () => go('companies', 'status-' + mode),
            }))}
          />
        </section>
      </div>
      <div className="pf-grid pf-attention">
        <Metric
          name="Споры без решения"
          value={d.open}
          alert={!!d.open}
          click={() => go('disputes', 'open')}
        />
        <Metric
          name="Ошибки задач"
          value={d.pending}
          alert={!!d.pending}
          click={() => go('ops', 'failed')}
        />
        <Metric
          name="Проверка теста"
          value={count('review')}
          alert={!!count('review')}
          click={() => go('companies', 'review')}
        />
      </div>
      <div className="pf-grid pf-reports">
        <section className="pf-card">
          <h2>От запуска к оплате</h2>
          {['published', 'first', 'converted'].map((id) => metric(id, n))}
          {metric('drafts')}
          {metric('blocked')}
        </section>
        <section className="pf-card">
          <h2>Бесплатные заявки</h2>
          {['left3', 'left2', 'left1'].map((id) => metric(id, count('trials')))}
          {metric('limit')}
        </section>
        <section className="pf-card">
          <h2>Подписки и деньги</h2>
          <Metric
            name="Чистые поступления"
            value={money(d.cash)}
            hint="За всё время, после возвратов"
            click={() => go('finance', 'succeeded')}
          />
          {['soon', 'grace', 'churn'].map((id) => metric(id))}
        </section>
      </div>
      <div className="pf-grid">
        <section className="pf-card">
          <h2>Задачи до завтра</h2>
          {!d.due.length && <p>Запланированных задач нет</p>}
          {d.due.map((n) => (
            <div className="pf-item" key={n.id}>
              <div>
                <small>{date(n.due)}</small>
                <p>{n.body}</p>
              </div>
              <Name p={p} id={n.company} />
            </div>
          ))}
        </section>
        <section className="pf-card">
          <h2>Последние события</h2>
          {!d.notices.length && <p>Нет уведомлений</p>}
          {d.notices.map((n) => (
            <div className="pf-item" key={n.id}>
              <div>
                <small>{date(Number(n.created))}</small>
                <h3>{n.title}</h3>
                <p>{n.body}</p>
              </div>
              <button onClick={() => go(Object.hasOwn(sections, n.link) ? (n.link as Tab) : 'ops')}>
                Открыть
              </button>
            </div>
          ))}
        </section>
      </div>
    </>
  )
}
export function Name({ p, id }: { p: Props; id: string }) {
  const c = p.data.list.find((c) => c.id === id)
  return c ? (
    <button className="pf-link" data-row={id} onClick={() => p.card(id)}>
      {c.name}
    </button>
  ) : (
    <span>{id || 'Сервис'}</span>
  )
}
function Directory(p: Props & { filter: string }) {
  const rules = options(p.data)
  const { initial, remember } = useListHistory(p.data.sessions, 'companies', {
    query: '',
    filter: p.filter,
  })
  const [query, search] = useState(initial.query),
    [filter, select] = useState(Object.hasOwn(rules, initial.filter) ? initial.filter : 'all')
  const directory = {
    ...p,
    card: (id: string) => {
      remember({ query, filter }, id)
      p.card(id)
    },
  }
  const rows = p.data.list.filter(
    (c) =>
      rules[filter][1](c) &&
      [c.id, c.name, c.owner, c.slug, c.billing?.name, c.billing?.inn, ...c.domains]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  function save() {
    const headers = [
      'ID',
      'Компания',
      'Владелец',
      'Адрес',
      'ИНН',
      'Регистрация',
      'Публикация',
      'Первая заявка',
      'Режим',
      'Остаток',
      'Доступ до',
      'Продление',
      'Цена ₽',
    ]
    download(
      'Компании.csv',
      csv([
        headers,
        ...rows.map((c) => [
          c.id,
          c.name,
          c.owner,
          c.slug,
          c.billing?.inn,
          date(c.created),
          c.published,
          date(c.first),
          labels[c.mode],
          c.remaining,
          date(c.paidUntil),
          c.auto ? 'Да' : 'Нет',
          c.price && c.price / 100,
        ]),
      ]),
      'text/csv',
    )
  }
  return (
    <section className="pf-card pf-stack">
      <div className="pf-toolbar">
        <Field label="Название, владелец, ID, домен или ИНН" type="search" value={query} on={search} />
        <Select
          label="Этап"
          value={filter}
          on={select}
          options={Object.fromEntries(Object.entries(rules).map(([k, [label]]) => [k, label]))}
        />
        <button disabled={!rows.length} onClick={save}>
          Скачать CSV · {rows.length}
        </button>
      </div>
      {rows.length ? (
        <div className="pf-list">
          <table>
            <thead>
              <tr>
                {['Компания', 'Режим', 'Публикация', 'Заявки', 'Оплачено до', 'Контакты', 'Создана'].map(
                  (h) => (
                    <th key={h}>{h}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Name p={directory} id={c.id} />
                    <small>{c.slug}</small>
                  </td>
                  <td>
                    {labels[c.mode]}
                    {c.mode === 'trial' ? ' · ' + c.remaining : ''}
                    {c.paused && ' · Стоп'}
                  </td>
                  <td>{c.published ? '№ ' + c.published : '—'}</td>
                  <td>{c.leads}</td>
                  <td>{date(c.paidUntil)}</td>
                  <td>
                    {c.owner}
                    <small>{c.contacts ? 'Подтверждены' : 'Не подтверждены'}</small>
                  </td>
                  <td>{date(c.created)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Здесь пока нет компаний</p>
      )}
    </section>
  )
}

export type PanelProps = Props
export function Decision({
  fields,
  p,
  title,
  children,
  path,
  payload,
  disabled,
  done,
  reasonLabel = 'Причина',
  effect,
}: {
  p: Props
  fields?: RefObject<HTMLFormElement | null>
  title: string
  children?: ReactNode
  path: string
  payload: object
  disabled?: boolean
  done?: () => void
  reasonLabel?: string
  effect: string
}) {
  const [open, show] = useState(false),
    [reason, write] = useState(''),
    [agreed, agree] = useState(false),
    [reauth, check] = useState(false)
  const task = useAction()
  function close() {
    show(false)
    agree(false)
    check(false)
    task.clear()
  }
  function apply(verified = false) {
    if (!verified && p.data.verifiedUntil <= p.data.now) {
      check(true)
      return
    }
    task.run(async () => {
      try {
        await api('control/' + path, { ...payload, reason, confirm: agreed })
      } catch (e) {
        if (e instanceof RequestError && e.status === 428) {
          check(true)
          return
        }
        throw e
      }
      close()
      write('')
      p.refresh()
      done?.()
    })
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!fields || fields.current?.reportValidity()) show(true)
        }}
      >
        {title}
      </button>
      {open && (
        <Modal title={title} close={close}>
          <div className="pf-stack">
            <div className="pf-alert">{effect}</div>
            {reauth ? (
              <SignIn
                info={p.info}
                admin
                confirm
                done={() => {
                  check(false)
                  apply(true)
                }}
              />
            ) : (
              <form className="pf-stack" onSubmit={submit(apply)}>
                {children}
                <Field
                  label={reasonLabel}
                  minLength={3}
                  maxLength={500}
                  required
                  value={reason}
                  on={write}
                />
                <Check checked={agreed} required on={agree}>
                  Подтверждаю действие и его последствия
                </Check>
                <button className="pf-primary" disabled={disabled || task.busy || !agreed}>
                  Выполнить
                </button>
              </form>
            )}
            <Feedback {...task} />
          </div>
        </Modal>
      )}
    </>
  )
}
export type Audit = {
  id: number
  created: number
  actor: string
  action: string
  object: string
  reason: string
  company: string
  changes: string
}
export function Log({ rows }: { rows: Audit[] }) {
  const [q, search] = useState('')
  return (
    <section className="pf-card pf-stack">
      <h2>Журнал действий</h2>
      <Field label="Поиск по журналу" value={q} type="search" on={search} />
      <div>
        {rows
          .filter((r) =>
            [r.actor, r.action, r.reason, r.object, r.company]
              .join(' ')
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .map((r) => (
            <details key={r.id}>
              <summary>
                {date(r.created)} · {r.action} · {r.reason}
              </summary>
              <p>
                Инициатор {r.actor} · объект {r.object} · {r.company || 'Платформа'}
              </p>
              <code>{r.changes}</code>
            </details>
          ))}
      </div>
      {!rows.length && <p>Действий пока нет</p>}
    </section>
  )
}

type Details = {
  usage: { sms: number; models: number; traffic: number }
  now: number
  contact: { phone: string; email: string; verifiedPhone?: string }
  permission?: { scope: string; purpose: string; expires: number }
  zones: Zone[]
  timezone: string
  products: { id: string; name: string; sku: string; status: string; asset?: string }[]
  team: { email: string; role: Role; joined: number }[]
  releases: { id: number; created: number; source: number | null }[]
  domains: { host: string; verified: number; tls: number; error?: string }[]
  policy: Policy
  leads: { id: string; created: number; contact: string; trial: number; stage: keyof typeof stages }[]
  quota: { lead: string; created: number; delta: number; reason: string }[]
  audit: Audit[]
  agreements: { id: number; created: number; decision: number; purpose: string; version: string }[]
  notes: Stat['due']
  latest: number
  appeals: { id: string; brief: string; created: number }[]
  operations: { id: string; amount: number; state: string; type: string; created: number }[]
}
function CompanyPage(p: Props & { c: Company }) {
  const c = p.c
  const { data: d, error, refresh } = useQuery<Details>('control/company/' + c.id, p.version)
  const [basis, explain] = useState(''),
    [scope, limit] = useState('view'),
    [minutes, setTime] = useState(10),
    [purpose, state] = useState('')
  const [body, note] = useState(''),
    [due, deadline] = useState('')
  const [hidden, hide] = useState(false)
  useEffect(() => {
    hide(false)
    if (!d?.permission) return
    const end = Date.now() + d.permission.expires - d.now
    const timeout = () => {
      hide(true)
      refresh()
    }
    const timer = setTimeout(timeout, Math.max(end - Date.now(), 0))
    const visibility = () => {
      if (Date.now() >= end) timeout()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [d])
  if (!d) return <Loading error={error} retry={refresh} />
  return (
    <>
      <div className="pf-row between">
        <button onClick={() => p.go('companies')}>Все компании</button>
        <small>
          ID {c.id} · с {date(c.created)} · активность {date(d.latest)}
        </small>
      </div>
      <div className="pf-metrics">
        <Metric
          name={c.paused ? 'Приём приостановлен' : 'Доступ'}
          value={labels[c.mode]}
          hint={'Версия условий ' + c.policy}
        />
        <Metric
          name="Остаток теста"
          value={c.remaining + ' / ' + c.capacity}
          hint={
            c.paidOnce ? (
              'Тест завершён'
            ) : (
              <>
                {c.review === 'ok' ? 'Разрешён' : 'Проверка · ' + c.review}
                <Meter value={c.remaining} max={c.capacity} />
              </>
            )
          }
        />
        <Metric name="Визиты" value={c.visits} hint={'Заявок · ' + c.leads} />
        <Metric
          name="Публикация"
          value={c.published ? '№ ' + c.published : 'Нет'}
          hint={c.theme + ' · ' + bytes(c.bytes)}
        />
      </div>
      <div className="pf-grid">
        <section className="pf-card pf-stack">
          <h2>Компания</h2>
          <div>
            <b>{c.owner}</b>
            <p>{d.contact.verifiedPhone || 'Нет подтверждённого телефона'}</p>
            <small>{c.contacts ? 'Контакты подтверждены' : 'Подтверждение не завершено'}</small>
          </div>
          <div>
            <b>Витрина · {c.slug}</b>
            <p>
              {d.contact.phone} · {d.contact.email}
            </p>
            {d.domains.map((r) => (
              <p key={r.host}>
                {r.host} ·{' '}
                {r.error || (!r.verified ? 'Ожидает проверки' : r.tls ? 'HTTPS' : 'Ожидает HTTPS')}
              </p>
            ))}
          </div>
          <div>
            {d.team.map((m) => (
              <p key={m.email}>
                {roles[m.role]} · {m.email}
              </p>
            ))}
          </div>
          <p>
            {d.timezone} ·{' '}
            {d.zones
              .map((z) => (z.exclude ? 'Исключён ' : '') + z.city + ' (' + z.region + ')')
              .join(', ')}
          </p>
          <p>
            За сутки · SMS {d.usage.sms} из {d.policy.smsPerDay} · GLB {d.usage.models} из{' '}
            {d.policy.modelsPerDay} · трафик {bytes(d.usage.traffic)}
          </p>
          <details>
            <summary>Каталог · {d.products.length}</summary>
            {d.products.map((r) => (
              <p key={r.id}>
                {r.sku} · {r.name} · {r.status} {r.asset && '· GLB'}
              </p>
            ))}
          </details>
          <details>
            <summary>Версии сайта · {d.releases.length}</summary>
            {d.releases.map((r) => (
              <p key={r.id}>
                № {r.id} · {date(r.created)} {r.source && '· из версии ' + r.source}
              </p>
            ))}
          </details>
        </section>
        <section className="pf-card pf-stack">
          <h2>Условия и платежи</h2>
          <h3>
            {d.policy.name} · {money(c.price)} · скидка {c.discount}%
          </h3>
          {c.proposed && (
            <div className="pf-alert">
              Предложена версия № {c.proposed}. До решения компании действует версия № {c.policy}.
            </div>
          )}
          <p>
            Доступ до {date(c.paidUntil)} · льгота до {date(c.graceUntil)}
          </p>
          <p>{c.auto ? 'Автоплатёж ' + date(c.paidUntil) : 'Продление вручную'}</p>
          {c.billing && (
            <p>
              {c.billing.name} · ИНН {c.billing.inn}
            </p>
          )}
          <details>
            <summary>Договорённости · {d.agreements.length}</summary>
            {d.agreements.map((r) => (
              <p key={r.id}>
                {date(r.created)} · {r.purpose} {r.version} · {r.decision ? 'принято' : 'отозвано'}
              </p>
            ))}
          </details>
          <details>
            <summary>Операции · {d.operations.length}</summary>
            {d.operations.map((r) => (
              <p key={r.id}>
                {date(r.created)} · {r.type} · {money(r.amount)} · {r.state}
              </p>
            ))}
          </details>
          {d.appeals.map((a) => (
            <p key={a.id}>
              Пояснение от {date(a.created)} · {a.brief}
            </p>
          ))}
        </section>
      </div>
      <Manage {...p} />
      <div className="pf-card pf-stack">
        <h2>Личные заметки и задачи</h2>
        <form
          className="pf-toolbar"
          onSubmit={submit(() =>
            p.run(async () => {
              await api('control/note', {
                company: c.id,
                body,
                due: due ? utcTime(due, 'Europe/Moscow') : null,
              })
              note('')
              deadline('')
              p.refresh()
            }),
          )}
        >
          <Field label="Текст заметки" required value={body} maxLength={3000} on={note} />
          <Field type="datetime-local" label="Напомнить, МСК" value={due} on={deadline} />
          <button>Добавить</button>
        </form>
        {d.notes.map((n) => (
          <div key={n.id} className="pf-item">
            <div>
              <p>{n.body}</p>
              <small>
                {n.done ? 'Готово ' + date(n.done) : n.due ? 'Срок ' + date(n.due) : date(n.created)}
              </small>
            </div>
            {n.due && !n.done && (
              <button
                onClick={() =>
                  p.run(async () => {
                    await api('control/note', { company: c.id, body: n.body, due: n.due, done: n.id })
                    p.refresh()
                  })
                }
              >
                Завершить
              </button>
            )}
          </div>
        ))}
      </div>
      <section className="pf-card pf-stack">
        <h2>Заявки и квота</h2>
        {d.permission ? (
          <div className="pf-row between">
            <p>
              {d.permission.scope === 'contacts' ? 'Контакты доступны' : 'Только просмотр'} до{' '}
              {date(d.permission.expires)} · {d.permission.purpose}
            </p>
            <button
              onClick={() =>
                p.run(async () => {
                  await api('control/support/end', { company: c.id })
                  hide(true)
                  p.refresh()
                })
              }
            >
              Закрыть доступ поддержки
            </button>
          </div>
        ) : (
          <div className="pf-row between">
            <p>Телефоны скрыты. Просмотры поддержки записываются.</p>
            <Decision
              p={p}
              title="Доступ поддержки"
              path="support"
              effect={
                c.name + ' получит уведомление. Доступ только к этой компании, без редактирования.'
              }
              payload={{ company: c.id, purpose, basis, minutes, scope }}
              reasonLabel="Номер обращения или комментарий"
            >
              <Field label="Цель" value={purpose} required minLength={3} on={state} />
              <Field label="Правовое основание" value={basis} on={explain} required minLength={3} />
              <Select
                label="Разрешения"
                options={{ view: 'Только просмотр', contacts: 'Просмотр номеров покупателей' }}
                value={scope}
                on={limit}
              />
              <Field
                label="Доступ в минутах"
                type="number"
                value={minutes}
                on={(v) => setTime(+v)}
                min={1}
                max={30}
                required
              />
            </Decision>
          </div>
        )}
        {!d.leads.length && <p>Заявок пока нет</p>}
        {d.leads.map((l) => (
          <div className="pf-item" key={l.id}>
            <div>
              <b>
                № {l.id.slice(0, 8)} · {stages[l.stage]}
              </b>
              <p>
                {date(l.created)} · {hidden ? '—' : l.contact}
              </p>
            </div>
            <small>{l.trial ? 'Тест' : 'Подписка'}</small>
          </div>
        ))}
        <details>
          <summary>История зачётов и компенсаций</summary>
          {d.quota.map((r) => (
            <p key={r.lead + r.delta}>
              {date(r.created)} · № {r.lead.slice(0, 8)} · {r.delta > 0 ? 'Зачёт' : 'Возврат места'} ·{' '}
              {r.reason}
            </p>
          ))}
        </details>
      </section>
      <Log rows={d.audit} />
    </>
  )
}
function Manage(p: Props & { c: Company }) {
  const { c } = p
  const fields = useRef<HTMLFormElement>(null)
  const actions: Record<string, [string, string, string?]> = {
    ...(c.blocked
      ? {
          unblock: [
            'Снять блокировку',
            'Витрина и приём вернутся согласно сроку и квоте. Прежнее автопродление не включится.',
          ] as [string, string],
        }
      : {
          block: [
            'Заблокировать',
            'Сайт и приём закроются. Автопродление остановится, срок продолжит идти.',
          ] as [string, string],
        }),
    [c.paused ? 'resume' : 'pause']: [
      c.paused ? 'Возобновить приём' : 'Остановить приём',
      'Сайт и текущий порядок оплаты сохранятся. Изменится только приём новых обращений в пределах действующего доступа.',
    ],
    unpublish: [
      'Снять с публикации',
      'Сайт закроется на всех адресах. Списание и срок подписки сохранятся.',
    ],
    'stop-auto': [
      'Остановить автопродление',
      'Следующая автоматическая попытка отменяется. Срок и доступ сохраняются.',
    ],
    bonus: ['Выдать бонус', 'Добавятся отдельные бесплатные места до первой оплаты.', 'Количество мест'],
    extend: [
      'Продлить вручную',
      'Оплаченный режим будет продлён без платежа. Тест завершится. Дата следующего продления сдвинется.',
      'Дней',
    ],
    discount: [
      'Назначить скидку',
      'Изменится стоимость следующего месяца. Автопродление нужно подключить заново.',
      'Скидка, %',
    ],
    policy: [
      'Предложить тариф',
      'До принятия владельцем компании останутся прежние условия и списания. При согласии изменятся лимиты и цена, автопродление остановится. Выбор текущей версии отзовёт предложение.',
      'Версия тарифа',
    ],
    approve: [
      'Разрешить тест',
      'Приём возобновится в пределах оставшейся квоты. Списание не изменится.',
    ],
    deny: ['Отклонить тест', 'Бесплатный приём приостановится. Подписка и сайт останутся.'],
    atelier: [
      'Открыть тему Atelier',
      'Разрешает индивидуальную тему в редакторе. Опубликованная версия сохранится.',
    ],
    forma: [
      'Вернуть базовую тему',
      'Новые публикации возможны только с базовым дизайном. Текущий сайт и расчёты сохранятся.',
    ],
  }
  const [action, choose] = useState(''),
    [value, enter] = useState(0)
  const selected = actions[action]
  const limits: Record<string, [number, number]> = {
    bonus: [1, 100],
    extend: [1, 366],
    discount: [0, 90],
  }
  return (
    <section className="pf-card pf-stack">
      <h2>Управление доступом</h2>
      <div className="pf-toolbar">
        <Select
          label="Действие"
          value={action}
          on={(a) => {
            choose(a)
            enter(a === 'policy' ? c.policy : 0)
          }}
          options={{
            '': 'Выберите действие',
            ...Object.fromEntries(Object.entries(actions).map(([k, [text]]) => [k, text])),
          }}
        />
        {selected &&
          selected[2] &&
          (action === 'policy' ? (
            <Select
              label={selected[2]}
              value={String(value)}
              on={(s) => enter(+s)}
              options={Object.fromEntries(
                p.data.policies.map((r) => [
                  r.id,
                  r.id + ' · ' + r.policy.name + ' · ' + money(r.policy.price),
                ]),
              )}
            />
          ) : (
            <form key={action} ref={fields} onSubmit={submit(() => {})}>
              <Field
                label={selected[2]}
                type="number"
                required
                min={limits[action][0]}
                max={limits[action][1]}
                value={value}
                on={(s) => enter(+s)}
              />
            </form>
          ))}
        {selected && (
          <Decision
            key={action}
            fields={limits[action] ? fields : undefined}
            p={p}
            title={selected[0]}
            path="manage"
            payload={{ company: c.id, action, value }}
            effect={c.name + ' · ' + selected[1] + (selected[2] ? ' ' + selected[2] + ' ' + value : '')}
            done={() => choose('')}
          />
        )}
      </div>
    </section>
  )
}

const variables = {
  quota: ['Мест в тесте', 1, 100],
  disputeHours: ['Спор, часы', 1, 720],
  graceDays: ['Льгота, дни', 0, 30],
  storageMb: ['Хранилище, МБ', 1, 4096],
  modelsPerDay: ['Моделей в сутки', 1, 1000],
  smsPerDay: ['SMS в сутки', 1, 20000],
  otpMinutes: ['Срок кода, минуты', 2, 15],
  attempts: ['Попыток ввода', 2, 10],
  retentionDays: ['Рабочие данные, дни', 7, 3650],
} as const
function Tariffs(p: Props) {
  const [policy, set] = useState(p.data.policies[0].policy)
  const fields = useRef<HTMLFormElement>(null)
  return (
    <>
      <div className="pf-card pf-stack">
        <h2>Следующая версия</h2>
        <p>
          Публикация изменит условия для новых компаний. Назначайте версию действующим компаниям из их
          карточек после согласования.
        </p>
        <form ref={fields} className="pf-stack" onSubmit={submit(() => {})}>
          <div className="pf-grid">
            <Field
              label="Название"
              required
              maxLength={80}
              value={policy.name}
              on={(name) => set({ ...policy, name })}
            />
            <Field
              label="За месяц, ₽"
              required
              max={1000000}
              value={(policy.price || 0) / 100}
              type="number"
              step="0.01"
              min={1}
              on={(n) => set({ ...policy, price: Math.round(+n * 100) })}
            />
            {(Object.keys(variables) as (keyof typeof variables)[]).map((k) => (
              <Field
                key={k}
                label={variables[k][0]}
                min={variables[k][1]}
                max={variables[k][2]}
                required
                type="number"
                value={policy[k]}
                on={(n) => set({ ...policy, [k]: +n })}
              />
            ))}
          </div>
          <Text
            label="Возможности"
            required
            value={policy.features}
            maxLength={1500}
            on={(features) => set({ ...policy, features })}
          />
          <Text
            label="Условия обслуживания"
            required
            minLength={2}
            value={policy.terms}
            rows={6}
            maxLength={12000}
            on={(terms) => set({ ...policy, terms })}
          />
          <Text
            label="Политика обработки данных аккаунта"
            required
            value={policy.privacy}
            rows={5}
            maxLength={30000}
            on={(privacy) => set({ ...policy, privacy })}
          />
          <Text
            label="Отдельное согласие на обработку данных аккаунта"
            required
            value={policy.consent}
            rows={4}
            maxLength={20000}
            on={(consent) => set({ ...policy, consent })}
          />
        </form>
        <Decision
          fields={fields}
          p={p}
          title="Опубликовать условия"
          path="policy"
          payload={{ policy }}
          effect={
            'Цена для новых регистраций ' +
            money(policy.price) +
            '. Действующие компании и их списания сохранят прежние условия.'
          }
        />
      </div>
      <div className="pf-card">
        <h2>Версии</h2>
        {p.data.policies.map((r) => (
          <details key={r.id}>
            <summary>
              № {r.id} · {r.policy.name} · {money(r.policy.price)} · {date(r.created)}
            </summary>
            <p>{r.reason}</p>
            <Plan policy={r.policy} />
            <button
              onClick={() => {
                set(r.policy)
                window.scrollTo(0, 0)
              }}
            >
              Взять за основу
            </button>
          </details>
        ))}
      </div>
    </>
  )
}
type Dispute = {
  id: string
  company: string
  lead: string
  created: number
  comment: string
  reason: string
  resolved: number
  category: keyof typeof disputes
  policy: number
  zone_version: number
  verified: number
  submitted: number
  project: string
  versions: number
  decision: string
  evidence: string
}
type Evidence = {
  id: string
  company: string
  created: number
  verified: number
  source: keyof typeof sources
  policy: number
  zone_version: number
  contacts: number
  versions: number
  used: number
  trial: number
  review: string
  decision: string
}
function Claims(p: Props & { filter: string }) {
  const [status, choose] = useState(p.filter || 'all'),
    [q, search] = useState('')
  const list = useQuery<Dispute[]>('control/disputes', p.version)
  const leads = useQuery<Evidence[]>('control/evidence', p.version)
  if (!list.data || !leads.data)
    return (
      <Loading
        error={list.error || leads.error}
        retry={() => {
          list.refresh()
          leads.refresh()
        }}
      />
    )
  const records = leads.data.filter(
    (l) =>
      (!q || l.id.includes(q) || l.company.includes(q)) &&
      (status === 'repeat'
        ? l.versions > 1 || l.contacts > 1
        : status === 'suspect'
          ? l.review === 'pending' || l.versions >= 3
          : status === 'all' ||
            list.data?.some(
              (d) => d.lead === l.id && (status === 'open' ? !d.resolved : d.decision === status),
            )),
  )
  const claims = list.data.filter((d) => records.some((r) => r.id === d.lead))
  return (
    <>
      <section className="pf-card pf-stack">
        <div className="pf-toolbar">
          <Select
            label="Показать"
            options={{
              all: 'Все',
              open: 'Ожидают решения',
              approved: 'Одобренные',
              rejected: 'Отклонённые',
              repeat: 'Повторные обращения',
              suspect: 'Требуют проверки',
            }}
            value={status}
            on={choose}
          />
          <Field label="ID компании или номер заявки" type="search" value={q} on={search} />
        </div>
        <small>
          Проверка отмечает совпадение данных организации или три версии от одного контакта. Это повод
          для просмотра, решение принимается вручную.
        </small>
      </section>
      <h2>Споры · {claims.length}</h2>
      {claims.map((r) => (
        <section className="pf-card pf-stack" key={r.id}>
          <div className="pf-row between">
            <h3>
              {disputes[r.category]} · № {r.lead.slice(0, 8)}
            </h3>
            <Name p={p} id={r.company} />
          </div>
          <p>{r.comment}</p>
          <p>
            Номер подтверждён {date(r.verified)} · принято {date(r.submitted)} · зоны версии{' '}
            {r.zone_version} · условия № {r.policy}
          </p>
          <small>
            {r.evidence} · проект {r.project || 'удалён'} · версий {r.versions} · спор с{' '}
            {date(r.created)}
          </small>
          {r.resolved ? (
            <p>
              {r.decision === 'approved' ? 'Одобрен' : 'Отклонён'} · {date(r.resolved)} · {r.reason}
            </p>
          ) : (
            <div className="pf-row">
              {[true, false].map((approve) => (
                <Decision
                  key={String(approve)}
                  p={p}
                  path="dispute"
                  title={approve ? 'Одобрить спор' : 'Отклонить спор'}
                  payload={{ id: r.id, approve }}
                  effect={
                    (approve
                      ? 'Вернётся одно тестовое место. После оплаты компенсация назначается отдельно.'
                      : 'Зачёт сохранится.') + ' Компания получит уведомление. Решение окончательное.'
                  }
                />
              ))}
            </div>
          )}
        </section>
      ))}
      <section className="pf-card pf-stack">
        <h2>Заявки · {records.length}</h2>
        <div className="pf-list">
          <table>
            <thead>
              <tr>
                {[
                  'Номер',
                  'Компания',
                  'Подтверждена',
                  'Источник',
                  'Проектов',
                  'Тест',
                  'Версии условий и зон',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id}>
                  <td>{r.id.slice(0, 8)}</td>
                  <td>
                    <Name p={p} id={r.company} />
                  </td>
                  <td>{date(r.verified)}</td>
                  <td>{sources[r.source]}</td>
                  <td>{r.versions}</td>
                  <td>{r.trial ? (r.used ? 'Зачёт' : 'Возврат') : '—'}</td>
                  <td>
                    {r.policy} · {r.zone_version}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
type Ops = {
  jobs: {
    id: string
    retry: number
    company: string
    created: number
    due: number
    attempts: number
    state: keyof typeof jobs
    type: string
    last_error: string
  }[]
  media: {
    id: string
    company: string
    kind: string
    state: string
    queued: number
    attempts: number
    error: string | null
    progress: number
    available: boolean
  }[]
  backup: {
    automatic: boolean
    hours: number
    days: number
    last?: { status: string; bytes: number; created: number; finished: number }
    ready: number | null
  }
  domains: {
    host: string
    company: string
    tls: number
    verified: number
    error: string
    checked: number
  }[]
  metrics: {
    name: string
    company: string
    failures: number
    count: number
    maximum: number
    mean: number
  }[]
  audit: Audit[]
  cap: number
  ceiling: number
  expires: number
  sms: number
  health: string
  resources: {
    company: string
    files: number
    bytes: number
    storage: number
    traffic: number
    models: number
    modelCap: number
    sms: number
    cap: number
  }[]
}
function Operations(p: Props & { filter: string }) {
  const { data: d, error, refresh } = useQuery<Ops>('control/ops', p.version)
  const [state, choose] = useState(p.filter),
    [company, pick] = useState(''),
    [cap, setCap] = useState<number | null>(null)
  if (!d) return <Loading error={error} retry={refresh} />
  const selected = (r: { company: string }) => !company || r.company === company
  const queue = d.jobs.filter((r) => selected(r) && (!state || r.state === state))
  const media = d.media.filter(
    (r) => selected(r) && (!state || (r.state === 'working' ? 'running' : r.state) === state),
  )
  const budget = cap ?? d.cap
  return (
    <>
      <div className="pf-metrics">
        <Metric
          name="База данных"
          value={d.health}
          alert={d.health !== 'На связи'}
          hint="Проверка подключения"
        />
        <Metric
          name="SMS за сутки"
          value={d.sms + ' / ' + d.cap}
          alert={d.sms >= d.cap}
          hint={
            <>
              {d.cap ? 'Осталось попыток · ' + Math.max(0, d.cap - d.sms) : 'Отправка отключена'}
              <Meter value={d.sms} max={d.cap} limit />
            </>
          }
        />
        <Metric
          name="Файлы"
          hint={'Всего файлов · ' + d.resources.reduce((s, r) => s + r.files, 0)}
          value={bytes(d.resources.reduce((s, r) => s + r.bytes, 0))}
        />
      </div>
      <div className="pf-card pf-stack">
        <h2>Предел расходов на SMS</h2>
        <p>
          Текущее окно в 24 часа
          {d.expires ? ' закончится ' + date(d.expires) : ' начнётся с первой попытки'}. Каждый повтор у
          провайдера учитывается. Предел сервера · {d.ceiling}.
        </p>
        {d.sms >= d.cap && (
          <div className="pf-alert" role="status">
            Отправка SMS приостановлена
          </div>
        )}
        <Decision
          p={p}
          title="Изменить предел SMS"
          path="sms-cap"
          payload={{ cap: budget }}
          done={() => setCap(null)}
          effect="Новый предел действует сразу, в том числе для уже поставленных в очередь кодов. Ноль отключает все SMS, включая подтверждение телефона и запросы по данным. Уже переданные провайдеру сообщения не отзываются."
        >
          <Field
            type="number"
            label="Попыток за сутки"
            min={0}
            max={d.ceiling}
            value={budget}
            on={(v) => setCap(Number(v))}
            required
          />
        </Decision>
      </div>
      <div className="pf-card pf-stack">
        <h2>Резервные копии</h2>
        <p>
          {d.backup.automatic
            ? 'Интервал ' + d.backup.hours + ' ч · хранение ' + d.backup.days + ' дней'
            : 'Автоматическое резервирование не подключено'}
        </p>
        <p>
          Последняя успешная копия · {date(d.backup.ready)}{' '}
          {d.backup.last?.bytes ? '· ' + bytes(d.backup.last.bytes) : ''}
        </p>
        {d.backup.last?.status === 'running' ? (
          <p>Идёт запись</p>
        ) : (
          (d.backup.last?.status === 'failed' ||
            !d.backup.ready ||
            d.backup.ready + (d.backup.hours + 1) * 3600000 < p.data.now) && (
            <div className="pf-alert">
              Проверьте расположение копий, журнал удалений и возможность восстановления.
            </div>
          )
        )}
      </div>
      <div className="pf-toolbar">
        <Select
          label="Компания"
          value={company}
          on={pick}
          options={{ '': 'Все компании', ...Object.fromEntries(p.data.list.map((c) => [c.id, c.name])) }}
        />
        <Select label="Состояние задания" value={state} on={choose} options={{ '': 'Все', ...jobs }} />
      </div>
      <section className="pf-card pf-stack">
        <h2>Ресурсы компаний</h2>
        <small>Отметка на шкалах показывает 80% лимита.</small>
        <div className="pf-list">
          <table>
            <thead>
              <tr>
                {['Компания', 'SMS', 'Загрузки GLB', 'Файлы', 'Занято', 'Трафик'].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.resources.filter(selected).map((r) => (
                <tr key={r.company}>
                  <td>
                    <Name p={p} id={r.company} />
                  </td>
                  <td>
                    {r.sms} / {r.cap}
                    <Meter value={r.sms} max={r.cap} limit />
                  </td>
                  <td>
                    {r.models} / {r.modelCap}
                    <Meter value={r.models} max={r.modelCap} limit />
                  </td>
                  <td>{r.files}</td>
                  <td>
                    {bytes(r.bytes)} / {r.storage} МиБ
                    <Meter value={r.bytes} max={r.storage * 1048576} limit />
                  </td>
                  <td>{bytes(r.traffic)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          Лимиты SMS и загрузок действуют 24 часа с первого обращения. Трафик включает тела ответов
          сервера за 24 часовых интервала, включая текущий. Общие файлы на адресе Forma и сетевые
          заголовки не учитываются.
        </small>
      </section>
      <section className="pf-card">
        <h2>Последние задания · {queue.length}</h2>
        {!queue.length && <p>По фильтру заданий нет</p>}
        {queue.map((r) => (
          <details key={r.id}>
            <summary>
              {date(r.created)} · {r.type} · {jobs[r.state]} · {r.attempts} попыток
            </summary>
            <Name p={p} id={r.company} />
            <p>
              {r.last_error || 'Без ошибок'} · запуск {date(r.due)}
            </p>
            {!!r.retry && (
              <Decision
                p={p}
                title="Повторить безопасную задачу"
                path="retry"
                payload={{ id: r.id }}
                effect="Сообщение может прийти повторно. Платежи и SMS не повторяются."
              />
            )}
          </details>
        ))}
      </section>
      <section className="pf-card pf-stack">
        <h2>Обработка файлов · {media.length}</h2>
        {!media.length && <p>По фильтру активных или неудачных заданий нет</p>}
        {media.map((r) => (
          <details key={r.id}>
            <summary>
              {date(r.queued)} · {r.kind.toUpperCase()} ·{' '}
              {r.state === 'failed' ? 'Ошибка' : r.state === 'queued' ? 'В очереди' : r.progress + ' %'}
            </summary>
            <Name p={p} id={r.company} />
            <p>
              {r.id} · попыток {r.attempts}
            </p>
            {r.error && <p>{r.error}</p>}
            {!r.available ? (
              <p>Доступ компании к обработке приостановлен.</p>
            ) : (
              r.state === 'failed' && (
                <Decision
                  p={p}
                  path="retry-media"
                  title="Повторить обработку файла"
                  payload={{ id: r.id }}
                  effect="Исходный файл снова попадёт в очередь. Результат останется в медиатеке до подтверждения и публикации."
                />
              )
            )}
          </details>
        ))}
      </section>
      <section className="pf-card pf-stack">
        <h2>За последние сутки</h2>
        <small>
          delay — ожидание в очереди от постановки, job — время попытки доставки. Ошибки API включают
          отклонённые запросы.
        </small>
        <div className="pf-list">
          <table>
            <thead>
              <tr>
                {['Компания', 'Операция', 'Всего', 'Ошибки', 'Среднее, мс', 'Максимум, мс'].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.metrics.filter(selected).map((r) => (
                <tr key={r.company + r.name}>
                  <td>
                    <Name p={p} id={r.company} />
                  </td>
                  <td>{r.name}</td>
                  <td>{r.count}</td>
                  <td>
                    {r.failures} · {percent(r.failures, r.count)}
                    <Meter value={r.failures} max={r.count} />
                  </td>
                  <td>{r.mean}</td>
                  <td>{r.maximum}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="pf-card">
        <h2>Домены и сертификаты</h2>
        {d.domains.filter(selected).map((r) => (
          <div key={r.company + r.host} className="pf-item">
            <Name p={p} id={r.company} />
            <b>{r.host}</b>
            <p>
              {r.error ||
                (!r.verified
                  ? 'Не подтверждён'
                  : r.verified <= p.data.now - day
                    ? 'Нужна новая проверка DNS'
                    : !r.tls || r.tls <= p.data.now
                      ? 'HTTPS недоступен'
                      : (r.tls < p.data.now + day * 14 ? 'Проверьте продление · ' : '') +
                        'HTTPS до ' +
                        date(r.tls))}{' '}
              · {date(r.checked)}
            </p>
          </div>
        ))}
        {!d.domains.some(selected) && <p>Доменов пока нет</p>}
      </section>
      <Log rows={d.audit.filter(selected)} />
    </>
  )
}
