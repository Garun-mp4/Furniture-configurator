import { useState } from 'react'
import { useListHistory } from './listHistory'
import { usePeriod } from './PeriodFields'
import { ArrowLeft, Download, FileText, Search } from 'lucide-react'
import { download } from '../core/storage'
import { finishes, type Project } from '../core/model'
import { type Workplace, useQuery, api, date } from './api'
import { applications, Check, External, Field, Loading, Select, Text, submit } from './common'
import { projectFinishes } from './products'
import { Breakdown } from './Checkout'
import { labelAmount, type Quote } from './schema'
import { csv, sources, stages, disputes, localTime, utcTime } from './reportUtils'

type Lead = {
  id: string
  customer: { name: string; phone: string; comment: string }
  manager: string | null
  next_at: number | null
  late: boolean
  city: string
  source: keyof typeof sources
  created: number
  stage: keyof typeof stages
  versions: number
}
type Entry = { id: string; project: Project; quote: Quote; author: string; created: number }
type Activity = {
  id: number
  actor: string
  type: string
  created: number
  data: {
    status?: string
    version?: string
    stage?: keyof typeof stages
    note?: string
    name?: string
    comment?: string
    city?: string
    refusal?: string
    reason?: string
    link?: string
    expires?: number
    category?: keyof typeof disputes
  }
}
type Detail = Omit<Lead, 'late'> & {
  related: Pick<Lead, 'created' | 'stage' | 'id'>[]
  detail: {
    sale?: number | null
    milestones?: Record<string, number>
    received?: number
    margin?: number
    preparation?: number
  }
  marketing: boolean
  updated: number
  verified: number
  trial: number
  campaign: string
  zone_version: number
  policy: number
  until: number
  refusal: string
  projects: Entry[]
  activity: Activity[]
  dispute?: { decision?: string; reason: string; comment: string }
  quota: { reason: string; delta: number; created: number }[]
}
function managers(w: Workplace) {
  return Object.fromEntries(
    w.data.members.filter((m) => m.role !== 'editor').map((m) => [m.id, m.email]),
  )
}
function materials(item: Project['items'][number]) {
  if (item.asset) {
    const choices = Object.entries(item.slots || {}).map(
      ([k, f]) => 'Часть ' + (+k + 1) + ' · ' + finishes[f][0],
    )
    return choices.length ? choices.join(', ') : 'Исходный материал 3D-модели'
  }
  return [...projectFinishes(item)].map((f) => finishes[f][0]).join(' / ')
}
function clientSummary(row: Entry) {
  const { quote: q, project: p } = row
  return [
    'Проект мебели · версия ' + row.id.slice(0, 8),
    ...q.items.map((line, i) => {
      const item = p.items[i]
      return (
        line.name +
        ' · ' +
        line.sku +
        ' · ' +
        [item.w, item.h, item.d].join(' × ') +
        ' мм · ' +
        materials(item) +
        ' · секции (полки/ящики) ' +
        item.sections.map((s) => s.shelves.length + '/' + s.drawers).join(', ') +
        ' · ' +
        labelAmount(line.amount)
      )
    }),
    ...(['delivery', 'assembly'] as const).map(
      (k) =>
        (k === 'delivery' ? 'Доставка ' : 'Монтаж ') +
        (q.pending?.includes(k) ? 'после замера' : q.pending && !q[k] ? 'включено' : labelAmount(q[k])),
    ),
    (q.partial ? 'Известная часть ' : 'Предварительно ') + labelAmount(q.total),
  ].join('\n')
}
export function Leads({ w, hash, open }: { w: Workplace; hash: string; open: (id: string) => void }) {
  const id = /^#lead-([a-f0-9]{32})$/.exec(hash)?.[1]
  if (id)
    return (
      <Card
        key={id}
        w={w}
        id={id}
        show={open}
        back={() => {
          const depth = history.state?.leadDepth
          if (depth) history.go(-depth)
          else w.go('leads')
          w.refresh()
        }}
      />
    )
  return <LeadList w={w} open={open} hash={hash} />
}
function LeadList({ w, open, hash }: { w: Workplace; open: (id: string) => void; hash: string }) {
  const q = useQuery<Lead[]>(w.path + '/leads')
  const { initial, remember } = useListHistory(
    w.profile.sessions,
    w.path + '/leads',
    {
      search: /^#ref-([a-f0-9]{8})$/.exec(hash)?.[1] || '',
      manager: '',
      stage: hash === '#new' ? 'new' : '',
      late: hash === '#late',
      source: '',
      from: '',
      to: '',
      board: false,
      expanded: false,
    },
    !!q.data,
  )
  const [search, set] = useState(initial.search),
    [manager, assign] = useState(initial.manager),
    [stage, filter] = useState(initial.stage),
    [source, via] = useState(initial.source),
    [from, start] = useState(initial.from),
    [to, end] = useState(initial.to),
    [late, overdue] = useState(initial.late),
    [board, toggle] = useState(initial.board),
    [expanded, expand] = useState(initial.expanded)
  const filters = [stage, manager, source, from, to, late].filter(Boolean).length
  const range = usePeriod(w.data.company.timezone, from, to)
  function show(id: string) {
    remember({ search, manager, stage, source, from, to, board, late, expanded }, id)
    open(id)
  }
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />
  const staff = managers(w),
    zone = w.data.company.timezone,
    owner = w.data.role === 'owner'
  const rows = q.data.filter(
    (l) =>
      (!late || l.late) &&
      (!stage || l.stage === stage) &&
      (!manager || l.manager === manager) &&
      (!source || source === l.source) &&
      !range.error &&
      l.created >= range.first &&
      l.created <= range.last &&
      [l.customer.name, l.city, l.customer.phone, l.id]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  )
  function exportRows() {
    const table = [
      [
        'Номер',
        'Дата',
        'Имя',
        'Телефон',
        'Регион',
        'Источник',
        'Этап',
        'Ответственный',
        'Следующий шаг',
      ],
      ...rows.map((l) => [
        l.id,
        date(l.created, zone),
        l.customer.name,
        l.customer.phone,
        l.city,
        sources[l.source],
        stages[l.stage],
        staff[l.manager || ''],
        date(l.next_at, zone),
      ]),
    ]
    download('Заявки.csv', csv(table), 'text/csv;charset=utf-8')
  }
  return (
    <section className="pf-stack">
      <div className="pf-card pf-stack">
        <div className="pf-lead-filters">
          <Field label="Поиск по номеру, имени или городу" value={search} on={set} type="search" />
          <button
            className="pf-filter-toggle"
            aria-expanded={expanded}
            aria-controls="lead-filters"
            onClick={() => expand(!expanded)}
          >
            {expanded ? 'Свернуть фильтры' : 'Фильтры'}
            {filters ? ' · ' + filters : ''}
          </button>
          <div id="lead-filters">
            <Select label="Этап" options={{ '': 'Все', ...stages }} value={stage} on={filter} />
            <Select label="Источник" value={source} options={{ '': 'Все', ...sources }} on={via} />
            {range.fields(start, end)}
            <Select label="Менеджер" options={{ '': 'Все', ...staff }} value={manager} on={assign} />
            <Check checked={late} on={overdue}>
              Только просроченные действия
            </Check>
          </div>
        </div>
        {range.message}
        <div className="pf-row between pf-lead-actions">
          <div className="pf-segments">
            <button aria-pressed={!board} onClick={() => toggle(false)}>
              Таблица
            </button>
            <button aria-pressed={board} onClick={() => toggle(true)}>
              Воронка
            </button>
          </div>
          {!range.error && (
            <span>
              {rows.length} {applications(rows.length)}
            </span>
          )}
          <button onClick={q.refresh}>Обновить</button>
          {owner && (
            <button disabled={!rows.length} onClick={exportRows}>
              <Download />
              Скачать CSV
            </button>
          )}
        </div>
      </div>
      {range.error ? null : !rows.length ? (
        <div className="pf-card">
          <h2>Нет заявок по этим условиям</h2>
          <p>Новые проекты появятся здесь после подтверждения телефона и отправки.</p>
        </div>
      ) : board ? (
        <div className="pf-board">
          {Object.entries(stages).map(([k, name]) => {
            const list = rows.filter((l) => l.stage === k)
            return (
              <section key={k}>
                <h3>
                  {name} · {list.length}
                </h3>
                {list.map((l) => (
                  <button key={l.id} data-row={l.id} onClick={() => show(l.id)}>
                    <b>
                      № {l.id.slice(0, 8)} · {l.customer.name || l.customer.phone}
                    </b>
                    <span>{l.city}</span>
                    <small>{date(l.created, zone)}</small>
                  </button>
                ))}
              </section>
            )
          })}
        </div>
      ) : (
        <div className="pf-list pf-card pf-lead-table">
          <table>
            <thead>
              <tr>
                {['Заявка', 'Контакт', 'Город', 'Этап', 'Менеджер', 'Действие до'].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td>
                    <button className="pf-link" data-row={l.id} onClick={() => show(l.id)}>
                      № {l.id.slice(0, 8)}
                    </button>
                    <small>{date(l.created, zone)}</small>
                  </td>
                  <td>
                    {l.customer.name}
                    <a href={'tel:' + l.customer.phone}>{l.customer.phone}</a>
                  </td>
                  <td>
                    {l.city}
                    <small>{sources[l.source]}</small>
                  </td>
                  <td>
                    {stages[l.stage]}
                    <small>Версий · {l.versions}</small>
                  </td>
                  <td>
                    <span className="pf-mobile-label">Менеджер</span>
                    {staff[l.manager || ''] || 'Не назначен'}
                  </td>
                  <td className={l.late ? 'pf-red' : ''}>
                    <span className="pf-mobile-label">Действие до</span>
                    {date(l.next_at, zone)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
function Card({
  w,
  id,
  back,
  show,
}: {
  w: Workplace
  id: string
  show: (id: string) => void
  back: () => void
}) {
  const q = useQuery<Detail>(w.path + '/leads/' + id)
  return (
    <div className="pf-stack">
      <div className="pf-row">
        <button onClick={back}>
          <ArrowLeft />К заявкам
        </button>
        <button onClick={q.refresh}>Обновить карточку</button>
      </div>
      {q.data ? (
        <Editor
          key={q.data.updated}
          w={w}
          show={show}
          detail={q.data}
          refresh={() => {
            q.refresh()
            w.refresh()
          }}
        />
      ) : (
        <Loading error={q.error} retry={q.refresh} />
      )}
    </div>
  )
}
const activityLabels: Record<string, string> = {
  crm: 'Статус CRM',
  'offer.measure': 'Запрошен замер',
  'offer.agree': 'Выбран вариант',
  received: 'Проект принят',
  repeat: 'Повтор с того же номера',
  version: 'Создана копия',
  shared: 'Создана ссылка',
  edit: 'Изменена карточка',
  dispute: 'Подан спор',
  decision: 'Спор рассмотрен',
}
function Editor({
  w,
  detail: l,
  refresh,
  show,
}: {
  w: Workplace
  detail: Detail
  refresh: () => void
  show: (id: string) => void
}) {
  const base = w.path + '/leads/' + l.id
  const staff = managers(w),
    zone = w.data.company.timezone
  const [reached, reach] = useState(!!l.detail.milestones?.reached)
  const [qualified, qualify] = useState(!!l.detail.milestones?.qualified)
  const [facts, updateFacts] = useState({
    received: String(l.detail.received ?? ''),
    margin: String(l.detail.margin ?? ''),
    preparation: String(l.detail.preparation ?? ''),
  })
  const [sale, amount] = useState(String(l.detail?.sale || ''))
  const [stage, set] = useState(l.stage),
    [manager, assign] = useState(l.manager || ''),
    [next, plan] = useState(l.next_at ? localTime(l.next_at, zone) : ''),
    [note, write] = useState(''),
    [refusal, reason] = useState(l.refusal || '')
  const [category, choose] = useState<keyof typeof disputes>('duplicate'),
    [comment, explain] = useState('')
  const [url, link] = useState(''),
    [days, period] = useState(7)
  const [version, open] = useState(l.projects[0]?.id)
  const row = l.projects.find((p) => p.id === version)
  const owner = w.data.role === 'owner'
  return (
    <div className="pf-stack">
      <div className="pf-split">
        <section className="pf-card pf-stack">
          <small>
            Заявка № {l.id.slice(0, 8)} · {date(l.created, zone)}
          </small>
          <details>
            <summary>Полный номер заявки</summary>
            <Field
              label="Номер для запроса по данным"
              value={l.id}
              on={() => {}}
              readOnly
              onFocus={(e) => e.target.select()}
            />
          </details>
          <h2>{l.customer.name || 'Покупатель'}</h2>
          <a href={'tel:' + l.customer.phone}>{l.customer.phone}</a>
          <p>
            {l.city} · {sources[l.source]} {l.campaign}
          </p>
          <p className="pf-prose">{l.customer.comment}</p>
          <small>
            {l.marketing
              ? 'Для этой заявки есть согласие на предложения.'
              : 'Связь только по проекту. Согласия на предложения нет.'}
          </small>
          {!!l.related.length && (
            <details>
              <summary>Другие обращения с этого номера · {l.related.length}</summary>
              {l.related.map((r) => (
                <div key={r.id} className="pf-item">
                  <button className="pf-link" onClick={() => show(r.id)}>
                    № {r.id.slice(0, 8)}
                  </button>
                  <span>
                    {date(r.created, zone)} · {stages[r.stage]}
                  </span>
                </div>
              ))}
            </details>
          )}
          <div className="pf-alert good">
            Система подтвердила номер {date(l.verified, zone)}. Зона проверена по версии {l.zone_version}
            .
          </div>
          <strong>
            {l.trial
              ? 'Тест · ' + (l.quota.length > 1 ? 'зачёт отменён' : 'место учтено')
              : 'Оплаченный период'}
          </strong>
          {l.quota.map((q) => (
            <small key={q.delta}>
              {date(q.created, zone)} · {q.reason}
            </small>
          ))}
        </section>
        <form
          className="pf-card pf-stack"
          onSubmit={submit(() =>
            w.run(async () => {
              await api(base, {
                stage,
                reached,
                qualified,
                ...Object.fromEntries(
                  Object.entries(facts).map(([k, v]) => [k, v === '' ? null : Number(v)]),
                ),
                sale: stage === 'paid' && sale ? Number(sale) : null,
                manager: manager || null,
                next: next ? utcTime(next, zone) : null,
                note,
                refusal,
                updated: l.updated,
              })
              refresh()
            }, 'Карточка обновлена'),
          )}
        >
          <h2>Работа менеджера</h2>
          <div className="pf-split">
            <Select label="Этап сделки" options={stages} value={stage} on={set} />
            <Select
              label="Ответственный"
              value={manager}
              options={{ '': 'Не назначен', ...staff }}
              on={assign}
            />
          </div>
          <details>
            <summary>Дозвон и фактические показатели</summary>
            <p>
              Отметьте первый успешный контакт и квалификацию по мере работы. Пустое поле означает
              отсутствие данных.
            </p>
            <Check checked={reached} on={reach} disabled={!!l.detail.milestones?.reached}>
              Связались с покупателем
            </Check>
            <Check checked={qualified} on={qualify} disabled={!!l.detail.milestones?.qualified}>
              Запрос квалифицирован
            </Check>
            {(['preparation', 'received', 'margin'] as const).map((k, i) => (
              <Field
                key={k}
                type="number"
                label={['Работа над предложением, мин', 'Поступило за мебель, ₽', 'Маржа заказа, ₽'][i]}
                min={k === 'margin' ? -100000000 : k === 'received' ? 1 : 0}
                max={k === 'preparation' ? 100000 : 100000000}
                value={facts[k]}
                on={(v) => updateFacts({ ...facts, [k]: v })}
              />
            ))}
          </details>
          {stage === 'paid' && (
            <Field
              label="Сумма заказа, ₽"
              type="number"
              min={1}
              max={100000000}
              value={sale}
              on={amount}
              help="Укажите фактическую сумму в целых рублях. Она попадёт в аналитику отдельно от сметы."
            />
          )}
          {stage === 'declined' && (
            <Field
              label="Причина отказа"
              required
              pattern=".*\S.*"
              maxLength={500}
              value={refusal}
              on={reason}
            />
          )}
          <Field label={'Следующее действие · ' + zone} type="datetime-local" value={next} on={plan} />
          <Text label="Заметка команды" value={note} on={write} maxLength={2500} />
          <button className="pf-primary" disabled={w.busy}>
            Сохранить изменения
          </button>
        </form>
      </div>
      {row && (
        <section className="pf-card pf-stack">
          <div className="pf-row between">
            <h2>Снимок проекта</h2>
            <Select
              label="Версия"
              value={row.id}
              on={(v) => {
                open(v)
                link('')
              }}
              options={Object.fromEntries(
                l.projects.map((p) => [
                  p.id,
                  date(p.created, zone) +
                    ' · ' +
                    (p.author === 'customer' ? 'Покупатель' : 'Команда') +
                    ' · ' +
                    p.id.slice(0, 6),
                ]),
              )}
            />
          </div>
          <div className="pf-split">
            <div className="pf-stack">
              {row.project.items.map((o, i) => (
                <div className="pf-item" key={o.id}>
                  <div>
                    <b>
                      {row.quote.items[i].name} · {row.quote.items[i].sku}
                    </b>
                    <small>
                      {[o.w, o.h, o.d].join(' × ')} мм · {materials(o)}
                    </small>
                  </div>
                </div>
              ))}
              <External
                className="pf-btn pf-primary"
                href={'/editor?company=' + w.data.company.id + '&project=' + row.id}
              >
                Открыть копию в 3D
              </External>
              <button onClick={() => download('Сводка проекта.txt', clientSummary(row))}>
                <FileText />
                Сводка для клиента
              </button>
            </div>
            <div className="pf-order">
              <Breakdown q={row.quote} />
              <small>
                Прайс и каталог версии {row.quote.release}. Оригинал покупателя сохраняется без
                изменений.
              </small>
            </div>
          </div>
          <form
            className="pf-toolbar"
            onSubmit={submit(() =>
              w.run(async () => {
                const r = await api<{ url: string }>(base + '/share', { id: row.id, days })
                link(r.url)
                refresh()
              }),
            )}
          >
            <Field
              label="Срок ссылки в днях"
              type="number"
              required
              value={days}
              on={(v) => period(+v)}
              min={1}
              max={30}
            />
            <button disabled={w.busy}>Создать ссылку только для чтения</button>
            <button
              type="button"
              disabled={w.busy}
              onClick={() =>
                w.run(async () => {
                  const r = await api<{ url: string }>(base + '/share', {
                    id: row.id,
                    days,
                    offer: true,
                  })
                  link(r.url)
                  refresh()
                })
              }
            >
              Предложение для печати и согласования
            </button>
          </form>
          {l.projects.length > 1 && (
            <details>
              <summary>Сравнить версии с выбранной</summary>
              {l.projects
                .filter((other) => other.id !== row.id)
                .map((other) => (
                  <article key={other.id}>
                    <strong>
                      {other.id.slice(0, 8)} → {row.id.slice(0, 8)} · {labelAmount(other.quote.total)} →{' '}
                      {labelAmount(row.quote.total)}
                    </strong>
                    <div className="pf-split">
                      <p style={{ whiteSpace: 'pre-line' }}>{clientSummary(other)}</p>
                      <p style={{ whiteSpace: 'pre-line' }}>{clientSummary(row)}</p>
                    </div>
                  </article>
                ))}
            </details>
          )}
          {url && (
            <div className="pf-stack">
              <a href={url} target="_blank" rel="noopener noreferrer">
                {url}
              </a>
              <button
                onClick={() => w.run(() => navigator.clipboard.writeText(url), 'Ссылка скопирована')}
              >
                Копировать ссылку
              </button>
            </div>
          )}
        </section>
      )}
      {l.trial && owner && (
        <section className="pf-card pf-stack">
          <h2>Спор по зачёту</h2>
          {l.dispute ? (
            <>
              <strong>
                {!l.dispute.decision
                  ? 'На рассмотрении'
                  : l.dispute.decision === 'approved'
                    ? 'Зачёт отменён'
                    : 'Отклонено'}
              </strong>
              <p>{l.dispute.comment}</p>
              <p>{l.dispute.reason}</p>
            </>
          ) : Date.now() <= l.until ? (
            <>
              <p>Оспорить можно до {date(l.until, zone)}. До решения остаток не меняется.</p>
              <Select label="Основание спора" value={category} on={choose} options={disputes} />
              <Text
                label="Обоснование без личных данных"
                value={comment}
                on={explain}
                maxLength={1200}
              />
              <button
                onClick={() =>
                  w.run(async () => {
                    await api(base + '/dispute', { category, comment })
                    refresh()
                  })
                }
              >
                Оспорить зачёт
              </button>
            </>
          ) : (
            <p>Срок подачи спора истёк.</p>
          )}
        </section>
      )}
      <section className="pf-card pf-stack">
        <h2>История</h2>
        {l.activity.map((a) => (
          <div className="pf-item" key={a.id}>
            <div>
              <b>
                {activityLabels[a.type] || a.type} {a.data.version}{' '}
                {a.data.status &&
                  (
                    {
                      accepted: 'Принято',
                      contacted: 'Связались',
                      scheduled: 'Встреча',
                      closed: 'Закрыто',
                    } as Record<string, string>
                  )[a.data.status]}
              </b>
              <p>
                {a.data.stage && stages[a.data.stage]} {a.data.note} {a.data.refusal} {a.data.reason}{' '}
                {a.data.name} {a.data.comment} {a.data.city}
              </p>
              <small>
                {date(a.created, zone)} ·{' '}
                {a.actor === 'system'
                  ? 'Система'
                  : a.actor === 'operator'
                    ? 'Владелец Forma'
                    : staff[a.actor] || 'Участник команды'}
              </small>
            </div>
            {a.data.link && w.data.links.some((s) => s.id === a.data.link) && (
              <button
                onClick={() =>
                  w.run(async () => {
                    await api(w.path + '/revoke', { id: a.data.link })
                    link('')
                    refresh()
                  })
                }
              >
                Отозвать ссылку
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  )
}
