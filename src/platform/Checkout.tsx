import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Download } from 'lucide-react'
import { uid, type Project } from '../core/model'
import { download } from '../core/storage'
import { labelAmount, type Quote, type Zone } from './schema'
import type { Store } from './shopContext'
import { api, RequestError, useAction, useCountdown, message } from './api'
import { Field, Check, Feedback, Select, Text, submit } from './common'
import { Continue } from './Continue'
import { Contacts } from './Intake'
import { track, tracking } from './tracking'

type Priced = { quote: Quote; signature: string }
type Change = Priced & { consent: string; privacy: string; zones: Zone[] }
type Result = { number: string; quote: Quote; chatUrl?: string }
export function Breakdown({ q }: { q: Quote }) {
  return (
    <div className="pf-order-lines">
      {q.items.map((row) => (
        <details key={row.id}>
          <summary>
            <span>
              {row.name} · {row.sku}
            </span>
            <b>{labelAmount(row.amount)}</b>
          </summary>
          {row.lines.map((l, i) => (
            <div key={i}>
              <span>{l.name}</span>
              <span>{labelAmount(l.value)}</span>
            </div>
          ))}
          {!row.lines.length && <p>Стоимость уточнит компания.</p>}
        </details>
      ))}
      {q.pending &&
        (['delivery', 'assembly'] as const).map(
          (k) =>
            !q[k] && (
              <div key={k}>
                {k === 'delivery' ? 'Доставка' : 'Монтаж'}{' '}
                <span>{q.pending?.includes(k) ? 'После замера' : 'Включено'}</span>
              </div>
            ),
        )}
      {q.serviceTerms && <p>{q.serviceTerms}</p>}
      {q.delivery > 0 && (
        <div>
          Доставка <span>{labelAmount(q.delivery)}</span>
        </div>
      )}
      {q.assembly > 0 && (
        <div>
          Монтаж <span>{labelAmount(q.assembly)}</span>
        </div>
      )}
      <div>
        <strong>{q.partial ? 'Известная часть' : 'Предварительно'}</strong>
        <strong>{labelAmount(q.total)}</strong>
      </div>
      {q.partial && <p>Итог неполный. Уточните у компании стоимость позиций и работ без цены.</p>}
    </div>
  )
}
export function Checkout({
  s,
  project,
  stored,
  manager,
  onVersion,
  onQuote,
  onLock,
}: {
  onLock?: (busy: boolean) => void
  s: Store
  project: Project
  stored?: Quote
  manager?: { id: string; lead: string }
  onVersion?: (id: string) => void
  onQuote?: (project: Project, quote: Quote) => void
}) {
  const [priced, price] = useState<Priced>(),
    [changed, review] = useState<Change>()
  const [error, warn] = useState(''),
    [tick, retry] = useState(0)
  const [available, allow] = useState<boolean | undefined>(s.site.preview ? true : undefined)
  const [offline, network] = useState(false)
  const [delivery, setDelivery] = useState<'pending' | 'sent' | 'unavailable'>('pending')
  const [step, stage] = useState<'start' | 'contacts' | 'code' | 'ready' | 'finished'>('start')
  const [phone, number] = useState(''),
    [name, introduce] = useState(''),
    [comment, write] = useState('')
  const [city, locate] = useState(''),
    [consent, agree] = useState(false),
    [advertising, ads] = useState(false)
  const [ticket, issued] = useState(''),
    [code, enter] = useState(''),
    [proof, verify] = useState('')
  const [result, done] = useState<Result>(),
    [uncertain, unknown] = useState(false)
  const [request, next] = useState(uid)
  const task = useAction(),
    timer = useCountdown()
  const enabled = project.items.length > 0
  const simulated = s.site.preview && !manager && !stored
  const rules = changed || s.site
  const cities = rules.zones.filter((z) => !z.exclude)
  const exportProject = () =>
    download('Проект.json', JSON.stringify(project, null, 2), 'application/json')
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    price(undefined)
    warn('')
    review(undefined)
    agree(false)
    stage('start')
    next(uid())
    unknown(false)
    issued('')
    enter('')
    verify('')
    done(undefined)
    task.clear()
    if (stored) price({ quote: stored, signature: '' })
    else
      s.estimate(project, controller.signal)
        .then((q) => {
          if (controller.signal.aborted) return
          if (!manager) track(s, 'quote', '', project.room.id)
          price(q)
          onQuote?.(project, q.quote)
        })
        .catch((e) => {
          if (!controller.signal.aborted) warn(message(e))
        })
    return () => controller.abort()
  }, [project, tick])
  useEffect(() => {
    onLock?.(task.busy || uncertain)
    return () => onLock?.(false)
  }, [task.busy, uncertain, onLock])
  useEffect(() => {
    if (simulated || step !== 'code' || !ticket) return
    const controller = new AbortController()
    let handle = 0
    const poll = async () => {
      try {
        const { state } = await api<{ state: typeof delivery }>(
          s.path + '/code-status',
          { id: ticket },
          'POST',
          controller.signal,
        )
        if (controller.signal.aborted) return
        setDelivery(state)
        if (state !== 'pending') return
      } catch {
        if (controller.signal.aborted) return
      }
      handle = window.setTimeout(poll, 3000)
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(handle)
    }
  }, [ticket, step])
  useEffect(() => {
    if (s.site.preview || !enabled || step === 'finished') return
    let active: AbortController | undefined
    const refresh = async () => {
      active?.abort()
      const controller = (active = new AbortController())
      try {
        const r = await api<{ accepting: boolean }>(
          s.path + '/availability',
          undefined,
          'GET',
          controller.signal,
        )
        if (!controller.signal.aborted) {
          allow(r.accepting)
          network(false)
        }
      } catch {
        if (!controller.signal.aborted) network(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 20000)
    window.addEventListener('focus', refresh)
    return () => {
      active?.abort()
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [enabled, tick, step])
  if (!enabled)
    return (
      <div className="pf pf-order">
        <p>Сначала добавьте изделие в комнату. Примерка не включена в расчёт.</p>
      </div>
    )
  if (!priced)
    return (
      <div className="pf pf-order">
        {error ? (
          <>
            <Feedback error={error} />
            {!manager && !stored && !simulated && <Contacts site={s.site} offline />}
            <button onClick={() => retry(tick + 1)}>Обновить расчёт</button>
          </>
        ) : (
          <p role="status">Уточняем цену у компании…</p>
        )}
        <button onClick={exportProject}>
          <Download />
          Скачать JSON
        </button>
      </div>
    )
  const current = priced
  const base = () => ({
    project,
    signature: current.signature,
    phone,
    city,
    consent,
    consentVersion: current.quote.release,
  })
  const sendCode = async () => {
    if (simulated) {
      stage('code')
      return
    }
    const res = await api<{ id: string; wait: number }>(s.path + '/request-code', {
      ...base(),
      track: tracking(s, project.room.id),
    })
    timer.start(res.wait)
    setDelivery('pending')
    issued(res.id)
    enter('')
    stage('code')
  }
  const action = async (resend = false) => {
    try {
      if (resend) {
        await sendCode()
        return
      }
      if (step === 'start') {
        if (!simulated && !manager) {
          const res = await api<{ accepting: boolean }>(s.path + '/availability')
          allow(res.accepting)
          if (!res.accepting) return
        }
        track(s, 'form', '', project.room.id)
        stage('contacts')
      } else if (step === 'contacts') await sendCode()
      else if (step === 'code') {
        if (!simulated) {
          const answer = await api<{ proof: string }>(s.path + '/verify', { phone, code, id: ticket })
          verify(answer.proof)
        }
        enter('')
        stage('ready')
      } else if (step === 'ready') {
        if (!simulated) {
          const r = await api<Result>(s.path + '/submit', {
            ...base(),
            proof,
            request,
            send: true,
            name,
            comment,
            advertising,
          })
          done(r)
        }
        stage('finished')
        number('')
        introduce('')
        write('')
        verify('')
        unknown(false)
      }
    } catch (e) {
      if (e instanceof RequestError) {
        if (e.status === 423) {
          allow(false)
          number('')
          verify('')
          enter('')
          issued('')
          unknown(false)
          stage('start')
        }
        if (e.status === 409 && e.details) {
          review(e.details as Change)
          agree(false)
          stage('contacts')
          verify('')
          next(uid())
          unknown(false)
        }
        if (e.status === 410) {
          stage('contacts')
          verify('')
          issued('')
          enter('')
          next(uid())
          unknown(false)
        }
      }
      if (step === 'ready' && (!(e instanceof RequestError) || e.status >= 500)) {
        unknown(true)
        throw Error('Подтверждение не получено. Повторите отправку с тем же номером заявки.')
      }
      throw e
    }
  }
  if (step === 'finished')
    return (
      <div className="pf pf-order pf-stack">
        <h3>
          <CheckCircle2 />
          {result ? 'Проект отправлен' : 'Тест завершён'}
        </h3>
        {result ? (
          <>
            <p>
              «{s.site.name}» получила заявку № {result.number.slice(0, 8)}. Сохраните полный номер для
              связи и запросов по данным.
            </p>
            <Field
              label="Полный номер заявки"
              readOnly
              value={result.number}
              on={() => {}}
              onFocus={(e) => e.target.select()}
            />
            <div className="pf-row">
              <button
                type="button"
                onClick={() =>
                  download(
                    'Номер заявки.txt',
                    s.site.name +
                      '\n' +
                      s.site.slug +
                      '\n№ ' +
                      result.number +
                      '\n' +
                      location.origin +
                      s.base +
                      '/privacy',
                  )
                }
              >
                Сохранить номер
              </button>
              <a target="_blank" rel="noopener noreferrer" href={s.base + '/privacy'}>
                Мои данные
              </a>
            </div>
            <Breakdown q={result.quote} />
            {result.chatUrl && (
              <a href={result.chatUrl} target="_blank" rel="noopener noreferrer" className="pf-btn">
                Открыть чат
              </a>
            )}
          </>
        ) : (
          <p>Это предпросмотр. Контакты не отправлены, место не потрачено.</p>
        )}
      </div>
    )
  return (
    <div className="pf pf-order pf-stack">
      <div>
        <h3>{s.site.name}</h3>
        <small>
          Проект · {project.items.length} поз. · версия {current.quote.release || 'предпросмотр'}
        </small>
      </div>
      <Breakdown q={current.quote} />
      {step === 'start' && !stored && !manager && !s.site.preview && (
        <Continue key={project.room.id} s={s} project={project} />
      )}
      {changed && changed.signature !== current.signature && (
        <div className="pf-card pf-stack">
          <b>Обновлённая смета · было {labelAmount(current.quote.total)}</b>
          <Breakdown q={changed.quote} />
          <button
            onClick={() => {
              price(changed)
              onQuote?.(project, changed.quote)
              task.clear()
            }}
          >
            Принимаю изменения
          </button>
        </div>
      )}
      {stored ? (
        <p>
          Сохранённая версия проекта.{' '}
          {manager
            ? 'Измените проект, чтобы рассчитать и сохранить отдельную версию.'
            : 'Для изменения обратитесь к компании.'}
        </p>
      ) : manager ? (
        <button
          className="pf-primary"
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              const result = await api<{ id: string }>(
                'team/' + s.site.company + '/leads/' + manager.lead + '/version',
                { project, source: manager.id },
              )
              onVersion?.(result.id)
            }, 'Новая версия доступна в заявке. Исходный проект сохранён.')
          }
        >
          Сохранить версию в заявке
        </button>
      ) : available === undefined && !offline ? (
        <p role="status">Проверяем доступность приёма…</p>
      ) : offline && step === 'start' ? (
        <>
          <p role="alert">
            Нет связи с компанией. Ваш проект можно скачать, пока соединение восстанавливается.
          </p>
          <Contacts site={s.site} offline />
          <button onClick={exportProject}>Скачать проект</button>
          <button onClick={() => retry(tick + 1)}>Проверить приём</button>
        </>
      ) : !available && !uncertain ? (
        <>
          <p>Приём проектов временно приостановлен. Проект не отправлен.</p>
          <Contacts site={s.site} />
          <button onClick={exportProject}>Скачать проект</button>
          <button onClick={() => retry(tick + 1)}>Проверить приём</button>
        </>
      ) : (
        <form className="pf-stack" onSubmit={submit(() => task.run(action))}>
          {step !== 'start' && (
            <div className="pf-order-steps">
              {(['contacts', 'code', 'ready'] as const).map((id, i) => (
                <span
                  key={id}
                  aria-current={step === id ? 'step' : undefined}
                  data-past={step === 'ready' || (step === 'code' && i === 0)}
                >
                  {['Контакты', 'Код', 'Проверка'][i]}
                </span>
              ))}
            </div>
          )}
          {simulated && (
            <p className="pf-alert">Предпросмотр. Номер вводить не нужно. Никаких SMS и списаний.</p>
          )}
          {step === 'contacts' && (
            <>
              <p>
                Компания свяжется с вами для уточнения размеров и точной стоимости. Телефон нужен для
                подтверждения запроса. Код из SMS подтверждает только номер. В конце отдельно отправьте
                проект, выбранный город, телефон и указанные вами имя и комментарий в «{s.site.name}».{' '}
                {s.site.responseTime && 'Срок ответа · ' + s.site.responseTime}
              </p>
              <Select
                label="Где установить или доставить мебель"
                disabled={task.busy}
                value={city}
                options={{
                  '': 'Выберите населённый пункт',
                  ...Object.fromEntries(cities.map((z) => [z.id, z.city + ' · ' + z.region])),
                }}
                on={locate}
              />
              {!simulated && (
                <>
                  <Field
                    label="Телефон"
                    type="tel"
                    disabled={task.busy}
                    required
                    autoComplete="tel"
                    placeholder="+7 900 000 00 00"
                    value={phone}
                    on={number}
                  />
                  <Field
                    label="Имя, если хотите"
                    autoComplete="given-name"
                    maxLength={80}
                    value={name}
                    on={introduce}
                  />
                  <Text label="Комментарий" value={comment} on={write} rows={2} maxLength={1000} />
                </>
              )}
              <details>
                <summary>Обработка данных и согласие</summary>
                <div className="pf-prose">{rules.consent}</div>
                <div className="pf-prose">{rules.privacy}</div>
              </details>
              <Check required checked={consent} on={agree}>
                Согласен на обработку данных для расчёта проекта
              </Check>
              {!simulated && (
                <Check checked={advertising} on={ads}>
                  Хочу получать предложения компании. Необязательно
                </Check>
              )}
            </>
          )}
          {step === 'code' && (
            <>
              {!simulated && (
                <>
                  <p role="status">
                    {delivery === 'pending'
                      ? 'Отправляем код на ' + phone + '.'
                      : delivery === 'sent'
                        ? 'Код передан для отправки на ' + phone + '.'
                        : 'Не удалось подтвердить отправку кода. Если SMS не придёт, проверьте номер и запросите код ещё раз.'}{' '}
                    Подтверждение номера ещё не отправляет проект.
                  </p>
                  <Field
                    label="Код из SMS"
                    value={code}
                    on={enter}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    autoFocus
                    required
                  />
                  <button
                    type="button"
                    disabled={task.busy || !!timer.seconds}
                    onClick={() => task.run(() => action(true))}
                  >
                    Повторить отправку {timer.seconds ? 'через ' + timer.seconds + ' с' : ''}
                  </button>
                </>
              )}
            </>
          )}
          {step === 'ready' && (
            <p>
              Проверьте состав и сумму. {cities.find((z) => z.id === city)?.city} {phone}.
            </p>
          )}
          <button
            className="pf-primary"
            disabled={
              task.busy ||
              (changed !== undefined && changed.signature !== current.signature) ||
              (step === 'contacts' && (!consent || !cities.some((z) => z.id === city)))
            }
          >
            {step === 'start'
              ? 'Отправить на расчёт'
              : step === 'contacts'
                ? simulated
                  ? 'Проверить форму'
                  : 'Получить код'
                : step === 'code'
                  ? simulated
                    ? 'Проверить подтверждение'
                    : 'Подтвердить номер'
                  : (uncertain ? 'Повторить отправку в ' : 'Отправить проект в ') + s.site.name}
            <ArrowRight />
          </button>
          {['code', 'ready'].includes(step) && !uncertain && (
            <button
              type="button"
              disabled={task.busy}
              onClick={() => {
                stage('contacts')
                verify('')
                enter('')
                task.clear()
              }}
            >
              Изменить {simulated ? 'данные' : 'номер'}
            </button>
          )}
        </form>
      )}
      <Feedback {...task} />
    </div>
  )
}
