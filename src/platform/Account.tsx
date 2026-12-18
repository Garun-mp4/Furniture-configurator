import { Channels, channels } from './Channels'
import type { Launch } from './schema'
import { useEffect, useState } from 'react'
import { ArrowRight, Mail, ShieldCheck, Smartphone } from 'lucide-react'
import {
  api,
  appUrl,
  date,
  roles,
  useAction,
  money,
  useCountdown,
  type Info,
  type Profile,
  type Run,
  type Workplace,
  type Session,
} from './api'
import {
  applications,
  Brand,
  Check,
  External,
  Feedback,
  Field,
  Modal,
  Plan,
  Select,
  submit,
} from './common'
import { zoneSchema, zones, type Zone } from './schema'
import { uid } from '../core/model'
import { Personal } from './Privacy'

import { CompanyGuide, RegistrationGuide } from './Guide'

export function SignIn({
  info,
  admin = false,
  done,
  confirm = false,
}: {
  info: Info
  admin?: boolean
  done: () => void
  confirm?: boolean
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(
    !admin && new URLSearchParams(location.search).get('register') === '1' ? 'register' : 'login',
  )
  const [personal, allow] = useState(false)
  const [email, mail] = useState(''),
    [password, pass] = useState(''),
    [code, setCode] = useState(''),
    [id, ticket] = useState(''),
    [accept, agree] = useState(false)
  const task = useAction(),
    timer = useCountdown()
  const register = mode === 'register',
    reset = mode === 'reset'
  const [documentKind, openDocument] = useState<'privacy' | 'consent' | 'terms' | null>(null)
  const heading = confirm
    ? 'Подтвердите личность'
    : register
      ? 'Создайте аккаунт'
      : reset
        ? 'Восстановление доступа'
        : admin
          ? 'Вход в CRM'
          : 'С возвращением'
  useEffect(() => {
    if (!confirm) document.title = heading + ' — Forma'
  }, [heading, confirm])
  function change(m: typeof mode) {
    if (m === mode) return
    const url = new URL(location.href)
    if (m === 'register') url.searchParams.set('register', '1')
    else url.searchParams.delete('register')
    history.replaceState(history.state, '', url)
    setMode(m)
    pass('')
    setCode('')
    ticket('')
    task.clear()
    allow(false)
    agree(false)
  }
  async function send() {
    const reply = await api<{ id: string; wait: number }>('reset/request', { email })
    ticket(reply.id)
    setCode('')
    timer.start(reply.wait)
  }
  async function action() {
    if (reset) {
      if (!id) return send()
      await api('reset/finish', { email, password, code, id })
      change('login')
      return
    }
    await api(admin ? 'control/' + (confirm ? 'confirm' : 'login') : mode, {
      email,
      password,
      code,
      policy: info.policy.id,
      accept,
      personal,
    })
    done()
  }
  return (
    <div className={confirm ? 'pf-stack' : 'pf-login'}>
      {!confirm && (
        <header className="pf-global">
          <nav aria-label="Основное меню">
            <Brand />
            {register && <RegistrationGuide info={info} />}
            {admin ? (
              <span>Управление платформой</span>
            ) : (
              <External href="/" className="pf-demo">
                Открыть демо
              </External>
            )}
          </nav>
        </header>
      )}
      <div className={confirm ? 'pf-stack' : 'pf-auth'}>
        {!confirm && (
          <div className="pf-auth-photo">
            <img alt="" src={admin ? '/interiors/detail.webp' : '/interiors/desk.webp'} />
          </div>
        )}
        <form
          className="pf-stack pf-access"
          onSubmit={submit(() =>
            task.run(action, reset && id ? 'Пароль обновлён. Войдите заново.' : ''),
          )}
        >
          {!admin && !reset && (
            <div className="pf-segments pf-switch" role="group" aria-label="Доступ в кабинет">
              <button
                type="button"
                aria-pressed={!register}
                disabled={task.busy}
                onClick={() => change('login')}
              >
                Вход
              </button>
              <button
                type="button"
                aria-pressed={register}
                disabled={task.busy}
                onClick={() => change('register')}
              >
                Регистрация
              </button>
            </div>
          )}
          <div className="pf-access-title">
            {confirm ? <h2>{heading}</h2> : <h1>{heading}</h1>}
            {register ? (
              <button className="pf-terms" type="button" onClick={() => openDocument('terms')}>
                <span>
                  {info.policy.quota} {applications(info.policy.quota)} бесплатно, без карты и срока
                </span>
                <span>
                  {money(info.policy.price)}
                  {info.policy.price ? ' в месяц' : ''} · Условия тарифа
                </span>
              </button>
            ) : (
              !confirm && (
                <p>
                  {admin
                    ? 'Доступ для владельца платформы'
                    : reset
                      ? 'Укажите почту, с которой вы зарегистрировались.'
                      : 'Войдите, чтобы управлять витриной и заявками.'}
                </p>
              )
            )}
          </div>
          <Field
            label="Электронная почта"
            labelAbove
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            required
            disabled={task.busy}
            value={email}
            on={(v) => {
              mail(v)
              if (reset) {
                ticket('')
                setCode('')
                pass('')
                task.clear()
              }
            }}
          />
          {(!reset || id) && (
            <Field
              key={mode}
              label={reset ? 'Новый пароль' : 'Пароль'}
              labelAbove
              type="password"
              autoComplete={register || reset ? 'new-password' : 'current-password'}
              minLength={12}
              maxLength={128}
              required
              value={password}
              on={pass}
              help={register || reset ? 'Не меньше 12 символов' : ''}
            />
          )}
          {(admin || (reset && id)) && (
            <Field
              label={admin ? 'Код из приложения' : 'Код из письма'}
              labelAbove
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              placeholder="000000"
              maxLength={6}
              required
              value={code}
              on={setCode}
              help={
                admin
                  ? 'Используйте новый шестизначный код.'
                  : 'Если адрес найден, на него отправлен код.'
              }
            />
          )}
          {register && (
            <div className="pf-agreements">
              <Check required checked={accept} on={agree}>
                Принимаю условия сервиса версии {info.policy.id} и правила теста
              </Check>
              <Check required checked={personal} on={allow}>
                Согласен на обработку данных для регистрации и работы в&nbsp;Forma
              </Check>
              <div className="pf-legal">
                <button type="button" onClick={() => openDocument('privacy')}>
                  Политика обработки данных
                </button>
                <button type="button" onClick={() => openDocument('consent')}>
                  Текст согласия
                </button>
              </div>
            </div>
          )}
          <Feedback {...task} />
          <button className="pf-primary" disabled={task.busy || (register && !info.policy.price)}>
            {confirm
              ? 'Подтвердить'
              : register
                ? 'Зарегистрироваться'
                : reset
                  ? id
                    ? 'Задать пароль'
                    : 'Получить код'
                  : 'Войти'}{' '}
            <ArrowRight />
          </button>
          {reset && id && (
            <button type="button" disabled={task.busy || !!timer.seconds} onClick={() => task.run(send)}>
              Отправить ещё раз {timer.seconds || ''}
            </button>
          )}
          {!admin && !register && (
            <button
              type="button"
              className="pf-link"
              disabled={task.busy}
              onClick={() => change(reset ? 'login' : 'reset')}
            >
              {reset ? 'Вернуться ко входу' : 'Не помню пароль'}
            </button>
          )}
          {info.local && !admin && (
            <details className="pf-local">
              <summary>Тестовая среда</summary>
              <small>
                Письма и SMS доступны в локальной консоли через <code>npm run forma -- inbox</code>.
              </small>
            </details>
          )}
        </form>
      </div>
      {documentKind && (
        <Modal
          title={
            documentKind === 'terms'
              ? 'Условия тарифа'
              : documentKind === 'privacy'
                ? 'Политика обработки данных'
                : 'Согласие на обработку данных'
          }
          close={() => openDocument(null)}
        >
          {documentKind === 'terms' ? (
            <Plan policy={info.policy} expanded />
          ) : (
            <div className="pf-prose">{info.policy[documentKind]}</div>
          )}
        </Modal>
      )}
    </div>
  )
}
function Contact({
  profile,
  purpose,
  reload,
}: {
  profile: Profile
  purpose: 'email' | 'phone'
  reload: () => void
}) {
  const user = profile.user,
    email = purpose === 'email'
  const verified = email ? user.email_ok : !!user.phone
  const [address, change] = useState(user[purpose]),
    [edit, editing] = useState(!verified)
  const [password, pass] = useState(''),
    [code, setCode] = useState(''),
    [id, ticket] = useState('')
  const task = useAction(),
    timer = useCountdown()
  async function send() {
    const result = await api<{ id: string; wait: number }>('team/code', { purpose, address, password })
    ticket(result.id)
    timer.start(result.wait)
    setCode('')
  }
  async function confirm() {
    if (!id) return send()
    await api('team/confirm', { purpose, address, code, id })
    pass('')
    ticket('')
    editing(false)
    reload()
  }
  return (
    <form className="pf-card pf-stack" onSubmit={submit(() => task.run(confirm))}>
      <h3>
        {email ? <Mail /> : <Smartphone />}
        {email ? 'Почта' : 'Телефон'} {verified && <ShieldCheck className="pf-green" />}
      </h3>
      {edit ? (
        <>
          <Field
            label={email ? 'Email' : 'Телефон +7'}
            autoComplete={email ? 'email' : 'tel'}
            type={email ? 'email' : 'tel'}
            required
            value={address}
            disabled={task.busy}
            on={(v) => {
              change(v)
              ticket('')
              setCode('')
              task.clear()
            }}
          />
          {verified && (
            <Field
              label="Текущий пароль"
              type="password"
              value={password}
              on={pass}
              autoComplete="current-password"
              required
            />
          )}
          {id && (
            <Field
              label={email ? 'Код из письма' : 'Код из SMS'}
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              on={setCode}
            />
          )}
          <Feedback {...task} />
          <div className="pf-row">
            <button className="pf-primary" disabled={task.busy}>
              {id ? 'Подтвердить' : email ? 'Отправить письмо' : 'Получить SMS'}
            </button>
            {id && (
              <button type="button" disabled={!!timer.seconds} onClick={() => task.run(send)}>
                Повторить {timer.seconds || ''}
              </button>
            )}
            {verified && (
              <button
                type="button"
                disabled={task.busy}
                onClick={() => {
                  editing(false)
                  change(user[purpose])
                  ticket('')
                  pass('')
                  setCode('')
                  task.clear()
                }}
              >
                Отмена
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="pf-row between">
          <span>{user[purpose]}</span>
          <button type="button" onClick={() => editing(true)}>
            Изменить
          </button>
        </div>
      )}
    </form>
  )
}
export function SessionList({
  sessions,
  run,
  reload,
  admin = false,
}: {
  sessions: Session[]
  run: Run
  reload: () => void
  admin?: boolean
}) {
  const root = admin ? 'control' : 'team'
  return (
    <section className="pf-card pf-stack">
      <h2>Устройства</h2>
      {sessions.map((s) => (
        <div className="pf-item" key={s.id}>
          <div>
            <strong>{s.current ? 'Это устройство' : 'Другой сеанс'}</strong> · {date(s.last_seen)}
            <small>{s.agent}</small>
          </div>
          <button
            onClick={() =>
              run(async () => {
                await api(root + '/revoke-session', { id: s.id })
                reload()
              })
            }
          >
            Завершить
          </button>
        </div>
      ))}
      <button
        className="pf-danger"
        onClick={() =>
          run(async () => {
            await api(root + '/logout', { all: true })
            location.reload()
          })
        }
      >
        Выйти на всех устройствах
      </button>
    </section>
  )
}
export function Account({
  profile,
  reload,
  info,
}: {
  profile: Profile
  reload: () => void
  info: Info
}) {
  const task = useAction()
  return (
    <div className="pf-stack">
      <p>
        Для публикации и вступления в команду подтвердите оба контакта. При смене данных завершатся
        остальные сеансы.
      </p>
      {info.local && (
        <p className="pf-alert">
          Коды приходят в тестовый ящик. Откройте его командой npm run forma -- inbox.
        </p>
      )}
      <div className="pf-split">
        <Contact purpose="email" profile={profile} reload={reload} />
        <Contact purpose="phone" profile={profile} reload={reload} />
      </div>
      <Feedback {...task} />
      {profile.invites.map((i) => (
        <div className="pf-card pf-item" key={i.id}>
          <div>
            <strong>
              {i.name} · {roles[i.role]}
            </strong>
            <small>Приглашение до {date(i.expires)}</small>
          </div>
          <button
            onClick={() =>
              task.run(async () => {
                const r = await api<{ id: string }>('team/join', { id: i.id })
                location.assign(appUrl(r.id))
              })
            }
          >
            Принять приглашение
          </button>
        </div>
      ))}
      <SessionList sessions={profile.sessions} run={task.run} reload={reload} />
      <Personal profile={profile} />
    </div>
  )
}
export function NewCompany({ info, invited }: { info: Info; invited: boolean }) {
  const [launch, choose] = useState<Launch>('site')
  const [name, set] = useState(''),
    [slug, address] = useState(''),
    [accept, agree] = useState(false)
  const task = useAction()
  return (
    <form
      className="pf-card pf-stack pf-new-company"
      onSubmit={submit(() =>
        task.run(async () => {
          const r = await api<{ id: string }>('team/create', {
            name,
            slug,
            launch,
            accept,
            policy: info.policy.id,
          })
          location.assign(appUrl(r.id, 'setup'))
        }),
      )}
    >
      <div className="pf-row between">
        <h2>Новая компания</h2>
        <CompanyGuide auto={!invited} />
      </div>
      <h3>Как хотите начать?</h3>
      <Channels value={launch} on={choose} />
      <small>
        {channels[launch][2]}. Позже можно подключить и остальные способы в рамках той же подписки.
      </small>
      <Field label="Название компании" required value={name} on={set} maxLength={90} />
      <Field
        label="Адрес витрины"
        id="company-slug"
        patternHint="Проверьте адрес. Дефис можно поставить только между буквами или цифрами"
        pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
        required
        value={slug}
        on={(v) => address(v.toLowerCase())}
        placeholder="mebel"
        minLength={3}
        maxLength={40}
        help="От 3 до 40 символов. Используйте латинские буквы, цифры и дефис внутри адреса."
      />
      <div className="pf-address-sample">
        <strong>Домен покупать не нужно</strong>
        <p>Ссылки заработают после публикации{info.local ? ' на этом компьютере' : ''}.</p>
        {launch === 'site' ? (
          <>
            <small>Сайт компании</small>
            {info.origin}/s/{slug || 'mebel'}
          </>
        ) : (
          <small>Сайт останется в черновике. Его можно подключить позже.</small>
        )}
        <small>3D-конфигуратор</small>
        {info.origin}/s/{slug || 'mebel'}/edit
      </div>
      <Plan policy={info.policy} />
      <Check required checked={accept} on={agree}>
        Согласен с условиями для компании. Этот бизнес получает тест однократно.
      </Check>
      <Feedback {...task} />
      <button className="pf-primary" disabled={task.busy || !info.policy.price}>
        Сохранить и продолжить
      </button>
    </form>
  )
}
export function Team({ w }: { w: Workplace }) {
  const [email, mail] = useState(''),
    [role, roleSet] = useState('manager'),
    [appeal, write] = useState('')
  const manage = w.data.role === 'owner'
  const [recipient, choose] = useState('')
  const [password, pass] = useState('')
  const transfer = useAction()
  const next = w.data.members.find((m) => m.id === recipient && m.role !== 'owner')
  function close() {
    if (transfer.busy) return
    pass('')
    choose('')
    transfer.clear()
  }
  function change(id: string, action: string) {
    if (['remove', 'revoke'].includes(action) && !confirm('Отозвать доступ?')) return
    w.run(async () => {
      await api(w.path + '/members', { id, action })
      w.refresh()
    })
  }
  return (
    <div className="pf-stack">
      {manage && next && (
        <Modal title="Передать владение" close={close}>
          <form
            className="pf-stack"
            onSubmit={submit(() =>
              transfer.run(async () => {
                await w.flush()
                await api(w.path + '/members', { id: next.id, action: 'transfer', password })
                pass('')
                location.replace(appUrl(w.data.company.id, 'team'))
              }),
            )}
          >
            <p>
              Владельцем компании «{w.data.company.name}» станет <strong>{next.email}</strong>. Вы
              станете редактором и потеряете доступ к оплате и заявкам. Автопродление отключится,
              привязка карты будет удалена.
            </p>
            <Field
              label="Текущий пароль"
              type="password"
              autoComplete="current-password"
              value={password}
              on={pass}
              required
              maxLength={128}
            />
            <Feedback {...transfer} />
            <div className="pf-row">
              <button type="button" onClick={close} disabled={transfer.busy}>
                Отмена
              </button>
              <button className="pf-danger" disabled={transfer.busy}>
                Подтвердить передачу
              </button>
            </div>
          </form>
        </Modal>
      )}
      <section className="pf-card pf-stack">
        <div className="pf-row between">
          <h2>Сотрудники</h2>
          <button onClick={w.refresh}>Обновить список</button>
        </div>
        {w.data.members.map((m) => (
          <div className="pf-item" key={m.id}>
            <div>
              <b>{m.email}</b>
              <small>
                {roles[m.role]} · с {date(m.joined, w.draft.timezone)}
              </small>
            </div>
            {manage && m.role !== 'owner' && (
              <div className="pf-row">
                <button onClick={() => change(m.id, m.role === 'manager' ? 'editor' : 'manager')}>
                  Сделать {m.role === 'manager' ? 'редактором' : 'менеджером'}
                </button>
                <button onClick={() => choose(m.id)}>Передать владение</button>
                <button className="pf-danger" onClick={() => change(m.id, 'remove')}>
                  Удалить
                </button>
              </div>
            )}
          </div>
        ))}
        {manage && (
          <form
            className="pf-stack"
            onSubmit={submit(() =>
              w.run(async () => {
                await api(w.path + '/invite', { email, role })
                mail('')
                w.refresh()
              }, 'Приглашение создано на семь дней'),
            )}
          >
            <div className="pf-split">
              <Field label="Почта сотрудника" type="email" value={email} on={mail} required />
              <Select
                label="Права"
                value={role}
                on={roleSet}
                options={{ manager: 'Менеджер · заявки', editor: 'Редактор · каталог и сайт' }}
              />
            </div>
            <button>Пригласить в команду</button>
          </form>
        )}
        {w.data.invites.map((i) => (
          <div className="pf-item" key={i.id}>
            <span>
              {i.email} · до {date(i.expires, w.draft.timezone)}
            </span>
            <button onClick={() => change(i.id, 'revoke')}>Отозвать</button>
          </div>
        ))}
      </section>
      {manage && ['denied', 'pending'].includes(w.data.company.review) && (
        <div className="pf-card pf-stack">
          <h2>Проверка права на тест</h2>
          <p>
            Обнаружено совпадение подтверждённых данных. Если это независимая фабрика, поясните связь
            между компаниями.
          </p>
          <Field label="Пояснение" value={appeal} on={write} />
          <button
            onClick={() =>
              w.run(async () => {
                await api(w.path + '/appeal', { appeal })
                write('')
              }, 'Пояснение отправлено')
            }
          >
            Запросить проверку
          </button>
        </div>
      )}
    </div>
  )
}
