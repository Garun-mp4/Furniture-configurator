import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react'
import type { ProductionDetails } from '../../server/production'
import { catalog } from '../core/catalog'
import { api, date, money, useQuery } from './api'
import { Decision, Name, type PanelProps } from './Control'
import { Check, External, Field, Loading, Select } from './common'
import { ongoing, services, orderStates, type Order } from './orderState'
import { OrderHeader, OrderLog } from './Services'
import { Upload, useAssets } from './Uploads'
import { CalibrationDialog } from './ModelPreview'
import type { Asset } from './Media'
import type { Draft } from './schema'
import { Design } from './Site'

const templates = Object.fromEntries(Object.entries(catalog).map(([id, t]) => [id, t.name]))
const titles: Record<string, string> = {
  draft: 'Подготовлена',
  changes: 'Правки',
  approved: 'Согласована',
  review: 'На согласовании',
}
const states: Record<string, string> = {
  ready: 'Обработана',
  queued: 'В очереди',
  working: 'Обработка',
  failed: 'Ошибка',
  cancelled: 'Отмена',
}
const stage = (a: Pick<Asset, 'archived' | 'state' | 'confirmed'>) =>
  a.archived ? 'В архиве' : a.confirmed ? 'Проверена' : states[a.state] || 'В очереди'
type Listing = {
  jobs: Pick<Order, 'id' | 'company' | 'type' | 'status' | 'due' | 'price' | 'updated'>[]
  library: (Pick<
    Asset,
    'id' | 'name' | 'archived' | 'previous' | 'state' | 'created' | 'confirmed' | 'error' | 'production'
  > & { company: string })[]
}
type WithOrder = { p: PanelProps; d: ProductionDetails; path: string }
type View = { url: string; id: number }

export function Production(p: PanelProps & { filter: string }) {
  if (/^[a-f0-9]{32}$/.test(p.filter)) return <Detail id={p.filter} p={p} />
  return <Queue p={p} />
}
function Queue({ p }: { p: PanelProps }) {
  const q = useQuery<Listing>('control/production', p.version)
  const [filter, pick] = useState(''),
    [search, find] = useState(''),
    [selected, select] = useState('')
  if (!q.data) return <Loading retry={q.refresh} error={q.error} />
  const matches = (company: string, label: string) =>
    [company, p.data.list.find((c) => c.id === company)?.name, label]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  const rows = q.data.jobs.filter((o) => (!filter || o.status === filter) && matches(o.company, o.id))
  const files = q.data.library.filter(
    (a) => matches(a.company, a.name + ' ' + a.id) && (!selected || stage(a) === selected),
  )
  return (
    <>
      <div className="pf-card pf-stack">
        <h2>Очередь заказов</h2>
        <div className="pf-toolbar">
          <Field type="search" label="Компания, номер или модель" value={search} on={find} />
          <Select label="Этап заказа" value={filter} on={pick} options={{ '': 'Все', ...orderStates }} />
        </div>
        {!rows.length ? (
          <p>Нет подходящих брифов.</p>
        ) : (
          rows.map((o) => (
            <div key={o.id} className="pf-item">
              <div>
                <Name p={p} id={o.company} />
                <h3>
                  {services[o.type]} · {o.id.slice(0, 8)}
                </h3>
                <small>
                  {orderStates[o.status]} · {date(o.updated)}
                </small>
                {o.due && (
                  <p>
                    {money(o.price)} · до {date(o.due)}{' '}
                    {o.due < p.data.now && ongoing(o.status) ? '· Срок прошёл' : ''}
                  </p>
                )}
              </div>
              <button onClick={() => p.go('production', o.id)}>Открыть заказ</button>
            </div>
          ))
        )}
      </div>
      <div className="pf-card pf-stack">
        <h2>Темы и конструкции</h2>
        <p>
          Стартовая тема Forma доступна всем. «Ателье» добавляет авторскую коллекцию только выбранной
          компании. Назначение меняется в карточке компании или при согласовании заказа.
        </p>
        <div className="pf-row">
          {p.data.list
            .filter((c) => c.theme === 'atelier' && matches(c.id, c.name))
            .map((c) => (
              <Name key={c.id} p={p} id={c.id} />
            ))}
        </div>
        <details>
          <summary>Конструкции Forma · {Object.keys(templates).length}</summary>
          {Object.entries(templates).map(([id, title]) => (
            <div key={id} className="pf-row between">
              <b>{title}</b>
              <small>{id}</small>
            </div>
          ))}
        </details>
      </div>
      <div className="pf-card pf-stack">
        <div className="pf-toolbar">
          <h2>Модели GLB</h2>
          <Select
            label="Проверка"
            value={selected}
            on={select}
            options={{
              '': 'Любая',
              ...Object.fromEntries(
                [...Object.values(states), 'Проверена', 'В архиве'].map((v) => [v, v]),
              ),
            }}
          />
        </div>
        <p>
          Право на использование файла остаётся в пределах компании. Для проверки доступны только
          материалы заказа.
        </p>
        {!files.length && <p>Моделей по фильтру пока нет.</p>}
        {files.map((a) => (
          <div key={a.id} className="pf-item">
            <div>
              <Name p={p} id={a.company} />
              <h3>{a.name}</h3>
              <small>
                {date(a.created)} · {stage(a)} · {a.id.slice(0, 6)}
                {a.previous ? ' · заменяет ' + a.previous.slice(0, 6) : ''}
              </small>
              {a.error && <p>{a.error}</p>}
            </div>
            {a.production && (
              <button onClick={() => p.go('production', a.production!)}>К проверке</button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
function Detail({ p, id }: { p: PanelProps; id: string }) {
  const path = 'control/production/' + id
  const q = useQuery<ProductionDetails>(path, p.version)
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />
  const d = q.data,
    o = d.order
  return (
    <>
      <div className="pf-row">
        <button onClick={() => p.go('production')}>
          <ArrowLeft />
          Все заказы
        </button>
        <Name p={p} id={o.company} />
      </div>
      <article className="pf-card pf-stack">
        <OrderHeader path={path} order={o} />
        {['new', 'offered'].includes(o.status) && <Offer p={p} order={o} />}
        {['paid', 'changes'].includes(o.status) && (
          <div>
            <Decision
              p={p}
              path={'production/' + id}
              title="Взять в работу"
              payload={{ seq: o.seq, action: 'start' }}
              reasonLabel="Комментарий для фабрики"
              effect="Фабрика получит уведомление о начале работы. Срок и цена сохранятся."
            />
          </div>
        )}
        {o.status === 'agreed' && <p>Работу можно начать после подтверждения платежа.</p>}
        {o.status === 'review' && (
          <p>Результат ожидает решения фабрики. Согласование меняет только черновик.</p>
        )}
        {o.publication && <p>Публикация № {o.publication}</p>}
        <OrderLog order={o} />
      </article>
      {ongoing(o.status) && <Studio p={p} d={d} path={path} />}
      {d.versions.length > 0 && (
        <div className="pf-card pf-stack">
          <h2>Версии</h2>
          {d.versions.map((v) => (
            <div key={v.id} className="pf-item">
              <div>
                <b>
                  № {v.id} · {titles[v.status]} · {date(v.created)}
                </b>
                <small>Черновик фабрики № {v.base}</small>
                {v.feedback && <p>{v.feedback}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
function Offer({ p, order: o }: { p: PanelProps; order: Order }) {
  const [price, set] = useState(o.price ? String(o.price / 100) : ''),
    [by, choose] = useState(o.due ? new Date(o.due + 10800000).toISOString().slice(0, 10) : '')
  const due = Date.parse(by + 'T23:59:59+03:00'),
    amount = Math.round(+price * 100)
  const path = 'production/' + o.id
  return (
    <>
      <div className="pf-toolbar">
        <Field
          label="Стоимость, ₽"
          value={price}
          on={set}
          type="number"
          step="0.01"
          min={1}
          max={1000000}
        />
        <Field label="Срок, МСК" value={by} on={choose} type="date" />
        <Decision
          p={p}
          path={path}
          title="Предложить условия"
          payload={{ seq: o.seq, action: 'offer', price: amount, due }}
          reasonLabel="Состав работы и условия для фабрики"
          disabled={!price || amount < 100 || amount > 100000000 || !due || due <= p.data.now}
          effect={
            'Фабрика получит предложение на ' +
            money(amount) +
            ' до ' +
            date(due) +
            '. Оплата после её согласия.'
          }
        />
        <Decision
          p={p}
          path={path}
          title="Отклонить бриф"
          payload={{ seq: o.seq, action: 'reject' }}
          reasonLabel="Причина для фабрики"
          effect="Заказ закроется без выставления счёта. Причина будет видна заказчику."
        />
      </div>
    </>
  )
}

function Studio({ p, d, path }: WithOrder) {
  const o = d.order,
    design = o.type === 'design',
    last = d.versions[0]
  const model = d.result?.type === 'model' ? d.result : undefined
  const layout = d.result?.type === 'design' ? d.result : undefined
  const [draft, set] = useState<Draft>({ ...d.draft, ...layout?.style })
  const [theme, assign] = useState<string>(layout?.theme || d.theme)
  const [name, rename] = useState(model?.name || ''),
    [template, pick] = useState(model?.template || 'glb'),
    [asset, select] = useState(model?.asset || '')
  const [view, show] = useState<View>(),
    [base, align] = useState(layout && last ? last.base : d.revision)
  const [dirty, change] = useState(false),
    [pending, lock] = useState(false)
  const [upload, add] = useState(false),
    [dialog, inspect] = useState<Asset>()
  const zone = useRef<HTMLDivElement>(null)
  const q = useAssets(path)
  const rows = (q.data || []).filter((a) => !a.archived && a.production === o.id)
  const options = rows.filter((a) => a.kind === 'glb' && a.state === 'ready' && a.confirmed)
  const outdated = design && base !== d.revision
  const ready = !dirty && !outdated && last?.status === 'draft'
  const edit = (patch: Partial<Draft>) => {
    change(true)
    set((v) => ({ ...v, ...patch }))
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])
  function save(reopen = false) {
    lock(true)
    p.run(
      async () => {
        const data = design
          ? { type: 'design', theme, style: draft }
          : { type: 'model', name, template, asset: template === 'glb' ? asset : undefined }
        const v = await api<View>(
          path + (reopen ? '/preview' : '/version'),
          reopen ? { seq: o.seq, version: last.id } : { seq: o.seq, base, data },
        )
        show(v)
        change(false)
        p.refresh()
      },
      reopen
        ? 'Новая ссылка действует сутки.'
        : 'Версия сохранена. Проверьте результат перед отправкой.',
    ).finally(() => lock(false))
  }
  const action = (a: Asset, action: string) =>
    p.run(async () => {
      await api(path + '/assets/' + a.id, { action })
      q.refresh()
    })
  return (
    <>
      <section className="pf-card pf-stack" ref={zone}>
        <div className="pf-row between">
          <h2>Файлы для результата</h2>
          {!upload && (
            <button onClick={() => add(true)}>
              <Plus />
              Добавить файл
            </button>
          )}
        </div>
        <p>
          Новые материалы останутся в заказе. После согласования использованные файлы попадут в медиатеку
          фабрики.
        </p>
        {upload && (
          <Upload
            path={path}
            cancel={() => add(false)}
            done={() => {
              add(false)
              q.refresh()
            }}
          />
        )}
        {q.error && <Loading error={q.error} retry={q.refresh} />}
        {rows.map((a) => (
          <div className="pf-item" key={a.id}>
            <div>
              <h3>{a.name}</h3>
              <small>
                {stage(a)} · {a.id.slice(0, 6)} {a.error || ''}
              </small>
            </div>
            {a.state === 'ready' ? (
              a.kind === 'glb' ? (
                <button onClick={() => inspect(a)}>
                  {a.confirmed ? 'Проверить модель' : 'Настроить размеры'}
                </button>
              ) : (
                <External href={'/api/' + path + '/media/' + a.id + '/web'}>Проверить</External>
              )
            ) : a.state === 'cancelled' ? (
              <small>Загрузите файл заново</small>
            ) : a.state === 'failed' ? (
              <button onClick={() => action(a, 'retry')}>Повторить</button>
            ) : (
              <button onClick={() => action(a, 'cancel')}>Отменить обработку</button>
            )}
          </div>
        ))}
        {dialog && (
          <CalibrationDialog
            row={dialog}
            path={path}
            close={() => inspect(undefined)}
            refresh={q.refresh}
          />
        )}
      </section>
      {design ? (
        <>
          <section className="pf-card pf-stack">
            <h2>Макет для фабрики</h2>
            <Select
              label="Тема заказа"
              options={{ forma: 'Forma', atelier: 'Ателье · авторская коллекция' }}
              value={theme}
              on={(v) => {
                assign(v)
                change(true)
              }}
            />
            <p>
              Доступны только оформление и наполнение страниц. Цены, зоны, контакты и профиль изменяет
              фабрика. Сохраните версию до выхода из заказа.
            </p>
            {outdated && (
              <div className="pf-alert pf-stack">
                <b>
                  Фабрика изменила черновик № {base}. Текущая версия № {d.revision}.
                </b>
                <p>
                  Внесите новые пожелания фабрики в макет или начните с её оформления. Согласование
                  заменяет все поля дизайна.
                </p>
                <button
                  onClick={() => {
                    set(d.draft)
                    assign(d.theme)
                    align(d.revision)
                    change(true)
                  }}
                >
                  Взять оформление фабрики
                </button>
                <Check
                  checked={false}
                  on={() => {
                    align(d.revision)
                    change(true)
                  }}
                >
                  Сверил правки с фабрикой, использовать оформление макета
                </Check>
              </div>
            )}
          </section>
          <Design
            key={rows.filter((a) => a.state === 'ready').length}
            w={{ path, draft, edit, theme, go: () => zone.current?.scrollIntoView() }}
          />
        </>
      ) : (
        <section className="pf-card pf-stack">
          <h2>Подготовка изделия</h2>
          <Field
            label="Название изделия"
            value={name}
            on={(v) => {
              rename(v)
              change(true)
            }}
            maxLength={120}
          />
          <Select
            label="Конструкция"
            options={{ glb: 'Загруженная модель GLB', ...templates }}
            value={template}
            on={(v) => {
              pick(v)
              change(true)
            }}
          />
          {template === 'glb' && (
            <Select
              label="Файл с подтверждёнными размерами"
              options={{
                '': 'Выберите файл заказа',
                ...Object.fromEntries(options.map((a) => [a.id, a.name + ' · ' + a.id.slice(0, 6)])),
              }}
              value={asset}
              on={(v) => {
                select(v)
                change(true)
              }}
            />
          )}
          <p>
            На согласовании будет только это изделие. Цену и разрешённые параметры задаёт фабрика в
            полученном черновике.
          </p>
        </section>
      )}
      <section className="pf-card pf-stack">
        <h2>Проверка и отправка</h2>
        <p>
          {dirty ? 'Изменения не сохранены. ' : ''}Сохранение создаёт отдельную версию. Закрытое превью
          исполнителя действует сутки, при отправке ссылка меняется.
        </p>
        <div className="pf-row">
          <button
            className="pf-primary"
            disabled={
              pending ||
              outdated ||
              (!design &&
                (name.trim().length < 2 || (template === 'glb' && !options.some((a) => a.id === asset))))
            }
            onClick={() => save()}
          >
            Сохранить версию
          </button>
          {ready &&
            (view?.id === last.id ? (
              <External href={view.url}>Проверить версию № {view.id}</External>
            ) : (
              <button onClick={() => save(true)} disabled={pending}>
                <RefreshCw />
                Обновить превью № {last.id}
              </button>
            ))}
          {ready && (
            <Decision
              p={p}
              path={'production/' + o.id}
              title="Отправить на согласование"
              payload={{ seq: o.seq, action: 'deliver', version: last.id }}
              disabled={pending}
              reasonLabel="Комментарий к результату"
              effect={
                'Фабрика получит ссылку на версию № ' +
                last.id +
                ' на семь дней. До её решения версия будет закрыта для изменения.'
              }
            />
          )}
        </div>
      </section>
    </>
  )
}
