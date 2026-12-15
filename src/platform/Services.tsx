import { useState } from 'react'
import { ArrowRight, CircleCheck, Plus, RefreshCw } from 'lucide-react'
import { api, date, money, useQuery, type Workplace } from './api'
import { orderStates, services, type Order, type Service } from './orderState'
import { Check, External, Loading, Modal, Select, submit, Text } from './common'
import { Upload, useAssets } from './Uploads'

export function OrderHeader({
  order: o,
  zone = 'Europe/Moscow',
  path,
}: {
  order: Order
  zone?: string
  path: string
}) {
  return (
    <>
      <div className="pf-row between">
        <h3>{services[o.type]}</h3>
        <span className="pf-badge">{orderStates[o.status]}</span>
      </div>
      <small>
        № {o.id.slice(0, 8)} · {date(o.created, zone)} · {zone}
      </small>
      <div className="pf-prose">{o.brief}</div>
      {o.files.length > 0 && (
        <div className="pf-row">
          {o.files.map((f) => (
            <External
              key={f.id}
              href={'/api/' + path + '/media/' + f.id + '/' + (f.kind === 'glb' ? 'poster' : 'web')}
            >
              {f.name}
            </External>
          ))}
        </div>
      )}
      {o.price && (
        <div className="pf-row">
          <b>{money(o.price)}</b>
          <span>к {date(o.due, zone)}</span>
        </div>
      )}
      {o.feedback && <p>{o.feedback}</p>}
      {o.url && (
        <div className="pf-row">
          <External className="pf-btn pf-primary" href={o.url}>
            Посмотреть версию № {o.version}
          </External>
          <small>Ссылка действует до {date(o.expires, zone)}</small>
        </div>
      )}
    </>
  )
}
export function OrderLog({ order: o, zone = 'Europe/Moscow' }: { order: Order; zone?: string }) {
  return (
    <details>
      <summary>История · {o.history.length}</summary>
      {o.history.map((e, i) => (
        <div className="pf-item" key={i}>
          <div>
            <small>
              {date(e.created, zone)} ·{' '}
              {{ operator: 'Forma', business: 'Фабрика', system: 'Система' }[e.actor]}
            </small>
            <b>
              {orderStates[e.status]}
              {e.version ? ' · № ' + e.version : ''}
            </b>
            <p>{e.message}</p>
            {e.due && (
              <small>
                До {date(e.due, zone)} · {money(e.price)}
              </small>
            )}
          </div>
        </div>
      ))}
    </details>
  )
}
function Brief({ w, close }: { w: Workplace; close: () => void }) {
  const [type, choose] = useState<Service>('design')
  const [brief, write] = useState(''),
    [files, set] = useState<string[]>([]),
    [accept, agree] = useState(false)
  const [adding, show] = useState(false)
  const q = useAssets(w.path)
  const valid = q.data?.filter((a) => !a.archived && a.state === 'ready') || []
  function send() {
    w.run(async () => {
      await w.flush()
      await api(w.path + '/services', { type, brief, files, accept })
      close()
      w.refresh()
    }, 'Бриф отправлен. Дождитесь предложения по сроку и цене.')
  }
  return (
    <section className="pf-stack pf-card">
      <h2>Бриф для Forma</h2>
      <Select<Service> label="Вид работы" options={services} value={type} on={choose} />
      <Text
        label="Описание задачи"
        value={brief}
        on={write}
        rows={5}
        help={
          type === 'model'
            ? 'Укажите ширину, высоту, глубину в мм, крепление, материалы и нужные варианты. Приложите фото и чертёж в виде изображения.'
            : 'Опишите аудиторию, стиль, состав блоков и изделия. Вложите логотип и примеры работ. Не указывайте данные покупателей.'
        }
      />
      <h3>Материалы из медиатеки</h3>
      {valid.map((a) => (
        <Check
          key={a.id}
          checked={files.includes(a.id)}
          on={(v) => set(v ? [...files, a.id] : files.filter((f) => f !== a.id))}
        >
          {a.name} · {a.id.slice(0, 6)}
        </Check>
      ))}
      {q.data?.some((a) => ['queued', 'working'].includes(a.state)) && (
        <p>Идёт обработка файлов. После подготовки они появятся в списке.</p>
      )}
      {q.data?.some((a) => a.state === 'failed') && (
        <p>Есть проблемы с обработкой, причины указаны в медиатеке.</p>
      )}
      {w.data.access.upload && (
        <div>
          <button onClick={() => show(!adding)}>
            {adding ? 'Скрыть загрузку' : 'Загрузить материал'}
          </button>
        </div>
      )}
      {adding && (
        <Upload
          path={w.path}
          cancel={() => show(false)}
          done={() => {
            q.refresh()
            show(false)
          }}
        />
      )}
      <Check checked={accept} on={agree}>
        Разрешаю Forma использовать выбранные материалы для этого заказа.
        {type === 'design'
          ? ' Для работы над макетом будут доступны оформление и ассортимент текущего сайта.'
          : ''}{' '}
        Оплачиваю только после согласования.
      </Check>
      <div className="pf-row">
        <button
          disabled={w.busy || !accept || brief.trim().length < 15 || files.length > 15}
          className="pf-primary"
          onClick={send}
        >
          Отправить бриф
        </button>
        <button onClick={close}>Отмена</button>
        <small>От 15 символов, до 15 вложений</small>
      </div>
    </section>
  )
}

function OrderCard({ w, o, refresh }: { w: Workplace; o: Order; refresh: () => void }) {
  const owner = w.data.role === 'owner'
  const [action, choose] = useState(''),
    [feedback, write] = useState('')
  const [accepted, agree] = useState(false)
  const title: Record<string, string> = {
    cancel: 'Отменить заказ',
    link: 'Обновить ссылку',
    agree: 'Принять условия',
    approve: 'Согласовать результат',
    revise: 'Запросить правки',
  }
  const effect: Record<string, string> = {
    cancel: 'Работа не начнётся. Повторный заказ потребует нового брифа.',
    link: 'Предыдущая ссылка сразу перестанет работать. Новая будет действовать семь дней.',
    agree:
      'Согласованная цена составит ' +
      money(o.price) +
      '. Счёт будет доступен в разделе «Подписка». Ручная оплата отдельно.',
    approve:
      o.type === 'design'
        ? 'Оформление из проверенной версии заменит оформление в черновике. Каталог, цены, контакты и действующая публикация сохранятся.'
        : 'В черновик каталога добавится товар. Укажите цену, проверьте параметры и опубликуйте сайт отдельно.',
    revise: 'Версия вернётся в работу, ссылка будет закрыта. Укажите необходимые правки.',
  }
  function apply() {
    w.run(async () => {
      await w.flush()
      await api(w.path + '/services/' + o.id, {
        seq: o.seq,
        version: o.version,
        action,
        feedback,
        confirm: accepted,
      })
      choose('')
      write('')
      agree(false)
      refresh()
    }, 'Заказ обновлён').then((ok) => {
      if (!ok) choose('')
    })
  }
  function ask(key: string) {
    return (
      <button
        onClick={() => {
          choose(key)
          agree(false)
        }}
      >
        {title[key]}
      </button>
    )
  }
  return (
    <article className="pf-card pf-stack">
      <OrderHeader order={o} path={w.path} zone={w.draft.timezone} />
      {owner ? (
        <div className="pf-row">
          {o.status === 'offered' && ask('agree')}
          {o.status === 'agreed' && (
            <button className="pf-primary" onClick={() => w.go('billing')}>
              К оплате услуги <ArrowRight />
            </button>
          )}
          {['new', 'offered', 'agreed'].includes(o.status) && ask('cancel')}
          {o.status === 'review' && (
            <>
              {o.url && ask('approve')}
              {ask('revise')}
              {ask('link')}
            </>
          )}
          {o.status === 'approved' && (
            <button onClick={() => w.go(o.type === 'model' ? 'catalog' : 'site')}>
              К черновику <ArrowRight />
            </button>
          )}
          {o.status === 'done' && (
            <span className="pf-row">
              <CircleCheck />
              Опубликовано в версии № {o.publication}
            </span>
          )}
        </div>
      ) : (
        <small>Стоимость и результат утверждает владелец компании.</small>
      )}
      {action && (
        <Modal title={title[action]} close={() => choose('')}>
          <form className="pf-stack" onSubmit={submit(apply)}>
            <p>{effect[action]}</p>
            {['cancel', 'revise'].includes(action) && (
              <Text label="Комментарий для Forma" value={feedback} on={write} maxLength={1200} />
            )}
            <Check required checked={accepted} on={agree}>
              Подтверждаю действие
            </Check>
            <button
              className="pf-primary"
              disabled={w.busy || !accepted || (action === 'revise' && feedback.trim().length < 3)}
            >
              Подтвердить
            </button>
          </form>
        </Modal>
      )}
      <OrderLog order={o} zone={w.draft.timezone} />
    </article>
  )
}
export function Services({ w }: { w: Workplace }) {
  const q = useQuery<Order[]>(w.path + '/services')
  const [open, show] = useState(false),
    [filter, pick] = useState('')
  const refresh = () => {
    q.refresh()
    w.refresh()
  }
  if (!q.data) return <Loading error={q.error} retry={refresh} />
  const rows = q.data.filter((o) => !filter || o.status === filter)
  return (
    <>
      <div className="pf-card pf-stack">
        <h2>Индивидуальный сайт или 3D-модель</h2>
        <p>
          Получите предложение по цене и сроку. Разовая работа оплачивается отдельно от подписки. Для
          самостоятельного запуска заказ не требуется.
        </p>
        {!open && (
          <div>
            <button
              className="pf-primary"
              disabled={w.data.access.mode === 'blocked'}
              onClick={() => show(true)}
            >
              <Plus />
              Заполнить бриф
            </button>
          </div>
        )}
      </div>
      {open && (
        <Brief
          w={w}
          close={() => {
            show(false)
            q.refresh()
          }}
        />
      )}
      <div className="pf-toolbar">
        <h2>Заказы</h2>
        <Select label="Статус заказа" options={{ '': 'Все', ...orderStates }} value={filter} on={pick} />
        <button onClick={refresh}>
          <RefreshCw />
          Обновить
        </button>
      </div>
      {!rows.length && <p>Здесь появятся заказы и ссылки на согласование.</p>}
      {rows.map((o) => (
        <OrderCard key={o.id} w={w} o={o} refresh={refresh} />
      ))}
    </>
  )
}
