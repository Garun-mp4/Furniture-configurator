import { useState, type ReactNode } from 'react'
import { Download, Trash2 } from 'lucide-react'
import { api, date, useAction, useCountdown, useQuery, type Profile, type Workplace } from './api'
import { Field, Check, Loading, Feedback, Modal, Select, submit } from './common'
import { privateExport } from './subject'

const kinds: Record<string, string> = {
  erase: 'Удаление компанией',
  correct: 'Исправление',
  withdraw: 'Отказ от предложений',
  delete: 'Удаление',
  copy: 'Выписка покупателя',
  export: 'Выгрузка владельца',
}
type Overview = {
  requests: { id: string; kind: string; subject: string; created: number; resolved: number }[]
  consents: { created: number; subject: string; version: string; purpose: string; decision: number }[]
  years: number
  pending: number
  services: number
}
function Copy({ path, company }: { path: string; company?: Workplace }) {
  const task = useAction()
  const [password, pass] = useState('')
  function get() {
    task.run(async () => {
      if (company) await company.flush()
      const result = await api<{ data: unknown }>(path + '/export', { password })
      privateExport(company ? 'компания' : 'профиль', result.data)
      pass('')
    }, 'Выписка сформирована. Храните её в защищённом месте.')
  }
  return (
    <form className="pf-stack" onSubmit={submit(get)}>
      <p>
        {company
          ? 'Выгрузка включает текущий черновик, версии сайта и каталога, контакты, обращения, проекты, согласия и операции. Файлы моделей и PDF скачайте отдельно из медиатеки и раздела «Подписка».'
          : 'В выгрузке будут контакты аккаунта, роли в компаниях и история регистрации.'}
      </p>
      <p>
        В CSV каждое поле записано отдельной строкой. Время указано в UTC. В файле есть личные данные,
        его нельзя передавать покупателям целиком.
      </p>
      <div className="pf-toolbar">
        <Field
          label="Пароль для выгрузки"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          on={pass}
        />
        <button disabled={task.busy}>
          <Download />
          Скачать выписку CSV
        </button>
      </div>
      <Feedback {...task} />
    </form>
  )
}

function Remove({ path, w, children }: { path: string; w?: Workplace; children?: ReactNode }) {
  const task = useAction(),
    timer = useCountdown()
  const [open, show] = useState(false),
    [password, pass] = useState(''),
    [id, ticket] = useState(''),
    [code, enter] = useState('')
  const [slug, address] = useState(''),
    [accept, confirm] = useState(false)
  const title = w ? 'Удалить компанию' : 'Удалить аккаунт'
  const close = () => {
    show(false)
    pass('')
    enter('')
    ticket('')
    confirm(false)
    address('')
    task.clear()
  }
  function send() {
    task.run(async () => {
      if (w) await w.flush()
      const result = await api<{ id: string; wait: number }>(path + '/code', { slug, password })
      ticket(result.id)
      timer.start(result.wait)
      enter('')
    })
  }
  function apply() {
    if (!id) {
      send()
      return
    }
    task.run(async () => {
      await api(path + '/delete', { password, slug, id, code, confirm: accept })
      location.replace(w ? '/app' : '/business')
    })
  }
  return (
    <>
      <div>
        <button className="pf-danger" onClick={() => show(true)}>
          <Trash2 />
          {title}
        </button>
      </div>
      {open && (
        <Modal title={title} close={close}>
          <form className="pf-stack" onSubmit={submit(apply)}>
            <div className="pf-alert">
              {w
                ? 'Восстановить сайт и его рабочие данные не получится. Сделайте выгрузку до удаления.'
                : 'Все сеансы будут отозваны, доступ к компаниям закроется. Сделайте выгрузку до удаления.'}
            </div>
            {children}
            {w && (
              <Field
                label="Введите адрес компании"
                required
                readOnly={!!id}
                help={'Точно как в адресе · ' + w.data.company.slug}
                value={slug}
                on={address}
              />
            )}
            <Field
              label="Текущий пароль для удаления"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              on={pass}
            />
            {id && (
              <>
                <Field
                  label="Код из письма"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  value={code}
                  on={enter}
                  help="Для удаления нужен отдельный код."
                />
                <button type="button" disabled={task.busy || !!timer.seconds} onClick={send}>
                  Новый код {timer.seconds ? 'через ' + timer.seconds + ' с' : ''}
                </button>
                <Check required checked={accept} on={confirm}>
                  Подтверждаю необратимое удаление
                </Check>
              </>
            )}
            <Feedback {...task} />
            <div className="pf-row">
              <button
                className="pf-danger"
                disabled={task.busy || (!!w && slug !== w.data.company.slug) || (!!id && !accept)}
              >
                {id ? 'Удалить окончательно' : 'Получить код удаления'}
              </button>
              <button type="button" disabled={task.busy} onClick={close}>
                Отмена
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
export function Personal({ profile }: { profile: Profile }) {
  return (
    <details className="pf-card">
      <summary>Выгрузка и удаление аккаунта</summary>
      <div className="pf-stack">
        <p>Исправить почту или телефон можно выше с повторным подтверждением.</p>
        <Copy path="team/personal" />
        {profile.companies.some((c) => c.role === 'owner') ? (
          <p>
            Для удаления аккаунта передайте все свои компании в разделе «Команда» или удалите их в
            разделе «Мои данные».
          </p>
        ) : (
          <Remove path="team/personal" />
        )}
      </div>
    </details>
  )
}
function Erase({ w, refresh }: { w: Workplace; refresh: () => void }) {
  const task = useAction()
  const [lead, choose] = useState(''),
    [password, pass] = useState(''),
    [basis, select] = useState('request'),
    [confirm, agree] = useState(false)
  const [open, show] = useState(false)
  function cancel() {
    if (task.busy) return
    show(false)
    pass('')
    agree(false)
    task.clear()
  }
  function apply() {
    task.run(async () => {
      await api(w.path + '/privacy/erase-lead', { lead, password, basis, confirm })
      choose('')
      pass('')
      agree(false)
      refresh()
      show(false)
    }, 'Контакт и все версии удалены. Удалите их также из выгрузок и внешних систем, если нет иных оснований для хранения.')
  }
  return (
    <details className="pf-card">
      <summary>Удаление заявки по обращению покупателя</summary>
      <div className="pf-stack">
        <p>
          Если покупатель не может подтвердить номер через SMS, сначала проверьте его полномочия по
          процедуре вашей компании. Полный номер доступен в карточке обращения.
        </p>
        <Field label="Полный номер заявки" value={lead} on={(v) => choose(v.trim().toLowerCase())} />
        <Select
          label="Основание"
          value={basis}
          on={select}
          options={{
            request: 'Получен и проверен запрос',
            expired: 'Цель достигнута',
            incorrect: 'Данные переданы по ошибке',
          }}
        />
        <div>
          <button
            disabled={!/^[a-f0-9]{32}$/.test(lead)}
            onClick={() => {
              show(true)
              task.clear()
            }}
          >
            Перейти к удалению
          </button>
        </div>
        {!open && <Feedback {...task} />}
        {open && (
          <Modal title="Удалить данные покупателя" close={cancel}>
            <form className="pf-stack" onSubmit={submit(apply)}>
              <p>
                Исчезнут контакт, заметки и все версии заявки № {lead.slice(0, 8)}. Ссылки закроются.
                Использованное тестовое место не вернётся.
              </p>
              <Field
                label="Пароль владельца"
                value={password}
                on={pass}
                type="password"
                required
                autoComplete="current-password"
              />
              <Check required checked={confirm} on={agree}>
                Проверил номер заявки и основание удаления
              </Check>
              <Feedback {...task} />
              <button className="pf-danger" disabled={!confirm || task.busy}>
                Удалить обращение
              </button>
            </form>
          </Modal>
        )}
      </div>
    </details>
  )
}
export function Privacy({ w }: { w: Workplace }) {
  const path = w.path + '/privacy',
    zone = w.draft.timezone
  const q = useQuery<Overview>(path)
  if (!q.data) return <Loading retry={q.refresh} error={q.error} />
  const d = q.data
  const effect = (
    <>
      <p>
        Публикации, доступ команды, приглашения, привязки доменов, ссылки, файлы и рабочие данные будут
        удалены. Снимите DNS-записи у регистратора. Адрес «{w.data.company.slug}» останется закрытым.
      </p>
      <p>
        Автопродление прекратится. Доступ до конца оплаченного срока утратится. Вопрос возврата решается
        отдельно. Обязательные документы хранятся по регламенту, защита от повторного теста сохраняется.
      </p>
      {!!d.pending && (
        <div className="pf-alert">
          Есть незавершённые платежи · {d.pending}. Уже отправленный в банк платёж может поступить после
          закрытия. Проверьте раздел «Подписка».
        </div>
      )}
      {!!d.services && (
        <div className="pf-alert">
          Есть незавершённые оплаченные работы · {d.services}. Для сохранения результатов завершите их до
          удаления.
        </div>
      )}
    </>
  )
  return (
    <>
      <section className="pf-card pf-stack">
        <h2>Данные компании</h2>
        <Copy path={path} company={w} />
      </section>
      <section className="pf-card pf-stack">
        <h2>Сроки и права покупателей</h2>
        <p>
          Для новых заявок действующий срок хранения · {w.data.policy.retentionDays} дней с последнего
          изменения. По истечении срока удаляются рабочие контакты и проекты. Факт использования теста
          остаётся. Финансовый архив хранится отдельно, настроено {d.years} полных календарных лет после
          отчётного года.
        </p>
        <p>
          Покупатель может запросить выписку, изменить сведения, отказаться от предложений и удалить
          заявку через страницу обработки данных витрины. Сверяйте запросы со своими выгрузками и внешней
          CRM.
        </p>
        <div className="pf-row">
          <button onClick={() => w.go('setup')}>Исправить сведения о компании</button>
          <button onClick={() => w.go('site')}>Ссылки на предпросмотр</button>
          <button onClick={() => w.go('leads')}>Просмотр заявок</button>
        </div>
        <details>
          <summary>Запросы по данным · {d.requests.length}</summary>
          {d.requests.map((r) => (
            <div key={r.id} className="pf-item">
              <div>
                <b>
                  {kinds[r.kind] || r.kind} · {r.subject.slice(0, 8)}
                </b>
                <small>
                  {date(r.created, zone)} · {r.resolved ? 'Выполнено' : 'На проверке'} · №{' '}
                  {r.id.slice(0, 8)}
                </small>
              </div>
            </div>
          ))}
        </details>
        <details>
          <summary>История согласий покупателей · {d.consents.length}</summary>
          {d.consents.map((r, i) => (
            <div key={i} className="pf-item">
              <div>
                <b>
                  № {r.subject.slice(0, 8)} · {r.purpose === 'marketing' ? 'Предложения' : 'Расчёт'} ·{' '}
                  {r.decision ? 'Да' : 'Нет'}
                </b>
                <small>
                  {date(r.created, zone)} · версия страницы {r.version}
                </small>
              </div>
            </div>
          ))}
        </details>
        <small>Здесь показано до 200 последних записей. Все доступные записи входят в выгрузку.</small>
      </section>
      <Erase
        w={w}
        refresh={() => {
          q.refresh()
          w.refresh()
        }}
      />
      <section className="pf-card pf-stack">
        <h2>Прекратить обслуживание</h2>
        {effect}
        <Remove path={path} w={w}>
          {effect}
        </Remove>
      </section>
    </>
  )
}
