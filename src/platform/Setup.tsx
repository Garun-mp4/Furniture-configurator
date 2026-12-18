import { Breakdown, Meter, percent } from './Dashboard'
import { stages } from './reportUtils'
import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, ExternalLink, Globe, Plus, Trash2 } from 'lucide-react'
import { api, date, money, type Workplace } from './api'
import { Check, External, Field, Metric, Plan, Select, Text } from './common'
import { zones, zoneSchema, type Zone } from './schema'
import { uid } from '../core/model'
import { channels, instructions } from './Channels'
import { Preview } from './Preview'
import { Rehearsal } from './Rehearsal'
import { Addresses } from './Addresses'

export function Home({ w }: { w: Workplace }) {
  const { company: c, counts, access: a, policy, usage, connections } = w.data
  const sales = w.data.role !== 'editor',
    owner = w.data.role === 'owner'
  const used = usage.bytes / 1048576
  return (
    <div className="pf-stack">
      <Rehearsal w={w} />
      <div className="pf-metrics pf-home">
        <Metric
          name={c.pageLive || w.draft.publishPage !== false ? 'Витрина' : 'Конфигуратор'}
          value={c.published ? (c.pageLive ? 'Опубликована' : 'Опубликован') : 'Черновик'}
          hint={
            c.published
              ? (a.accepting ? 'Приём заявок открыт' : 'Приём заявок остановлен') + ' · № ' + c.published
              : 'Начните настройку'
          }
          alert={!!c.published && !a.accepting}
          click={sales && !owner ? undefined : () => w.go('setup')}
        />
        {owner && (
          <Metric
            name={a.paid || a.grace ? a.label : 'Остаток теста'}
            value={
              a.paid || a.grace
                ? date(a.paid ? c.paidUntil : c.graceUntil, c.timezone).split(',')[0]
                : a.mode === 'expired' || a.mode === 'blocked'
                  ? a.label
                  : a.remaining + ' из ' + a.capacity
            }
            alert={a.mode === 'limit' || a.mode === 'expired' || a.mode === 'grace'}
            hint={
              a.paid || a.grace ? (
                c.auto ? (
                  'Автопродление включено'
                ) : (
                  'Без автоматических списаний'
                )
              ) : a.mode === 'expired' || a.mode === 'blocked' ? (
                'Проверьте доступ'
              ) : (
                <>
                  Бесплатные заявки
                  <Meter value={a.remaining} max={a.capacity} />
                </>
              )
            }
            click={() => w.go('billing')}
          />
        )}
        {counts && (
          <>
            <Metric
              name="Новые заявки"
              value={counts.fresh}
              hint={
                counts.total
                  ? percent(counts.fresh, counts.total) + ' из ' + counts.total
                  : 'Пока нет заявок'
              }
              click={() => w.go('leads#new')}
            />
            <Metric
              name="Просроченные действия"
              value={counts.late}
              alert={!!counts.late}
              hint={counts.late ? 'Проверить сроки' : 'Всё в срок'}
              click={() => w.go('leads#late')}
            />
          </>
        )}
        {!sales && (
          <Metric
            name="Хранилище"
            value={used.toFixed(1) + ' МБ'}
            hint={
              <>
                из {policy.storageMb} МБ
                <Meter value={used} max={policy.storageMb} limit />
              </>
            }
            click={() => w.go('media')}
          />
        )}
      </div>
      {!!counts?.total && w.data.stages && (
        <section className="pf-card pf-stack">
          <div className="pf-row between">
            <h2>Заявки по этапам · {counts.total}</h2>
            <button className="pf-link" onClick={() => w.go('leads')}>
              К заявкам →
            </button>
          </div>
          <Breakdown
            parts={Object.entries(stages)
              .map(([stage, label], i) => ({
                label,
                value: w.data.stages!.find((s) => s.stage === stage)?.total || 0,
                color: ['#286ade', '#688aca', '#9062b7', '#c67a28', '#2b889c', '#14846e', '#7c8798'][i],
              }))
              .filter((p) => p.value)}
          />
        </section>
      )}
      <Addresses w={w} />
      {owner && a.remaining <= 1 && !a.paid && !a.grace && (
        <div className="pf-card pf-item">
          <div>
            <b>
              {a.remaining === 1 && !c.paidUntil
                ? 'Осталось одно бесплатное обращение'
                : 'Приём новых проектов остановлен'}
            </b>
            <p>Все полученные проекты доступны команде.</p>
          </div>
          <button onClick={() => w.go('billing')}>Выбрать оплату</button>
        </div>
      )}
      {used >= 0.8 * policy.storageMb && w.data.role !== 'manager' && (
        <div className="pf-item pf-card">
          <span>Использовано {Math.ceil((used / policy.storageMb) * 100)}% хранилища</span>
          <button onClick={() => w.go('media')}>Проверить файлы</button>
        </div>
      )}
      {owner && w.data.proposed && (
        <div className="pf-card pf-item">
          <p>Предложен новый тариф. До вашего решения действуют согласованные условия.</p>
          <button onClick={() => w.go('billing')}>Сравнить условия</button>
        </div>
      )}
      {connections && (
        <section className="pf-card pf-stack">
          <div className="pf-row between">
            <h2>Подключения</h2>
            <button onClick={() => w.go('connections')}>Проверить отправку</button>
          </div>
          <div className="pf-row">
            <span className="pf-badge">
              {connections.smtp && connections.mail
                ? 'Почта · ' + connections.mail
                : 'Почта не подключена'}
            </span>
            <span className="pf-badge">{connections.sms ? 'SMS настроены' : 'SMS не подключены'}</span>
            {connections.telegram && <span className="pf-badge">Telegram</span>}
            {connections.webhook && <span className="pf-badge">Вебхук</span>}
          </div>
          {w.info.local && <small>Тестовая среда. Внешней доставки нет.</small>}
          {connections.mail && connections.mail !== w.draft.notify.toLowerCase() && (
            <div className="pf-item">
              <span>Получатель в настройках недоступен. Уведомления получает владелец.</span>
              <button onClick={() => w.go('setup')}>Сменить получателя</button>
            </div>
          )}
          {!!connections.failed && (
            <div className="pf-item">
              <span>Ошибки доставки за сутки · {connections.failed}</span>
              <button onClick={() => w.go('connections')}>Открыть историю</button>
            </div>
          )}
          {!!connections.domains && (
            <div className="pf-item">
              <span>Домены для проверки · {connections.domains}</span>
              <button onClick={() => w.go('domains')}>Проверить адреса</button>
            </div>
          )}
        </section>
      )}
      {owner && (
        <details
          className="pf-card"
          open={
            usage.models.count >= policy.modelsPerDay * 0.8 || usage.sms.count >= policy.smsPerDay * 0.8
          }
        >
          <summary>Лимиты за сутки и хранилище</summary>
          <small>Отметка на шкале показывает 80% лимита.</small>
          <p>
            Загрузки GLB · {usage.models.count} из {policy.modelsPerDay}{' '}
            {usage.models.expires ? '· обновится ' + date(usage.models.expires, c.timezone) : ''}
          </p>
          <Meter value={usage.models.count} max={policy.modelsPerDay} limit />
          <p>
            Попытки SMS · {usage.sms.count} из {policy.smsPerDay}{' '}
            {usage.sms.expires ? '· обновится ' + date(usage.sms.expires, c.timezone) : ''}
          </p>
          <Meter value={usage.sms.count} max={policy.smsPerDay} limit />
          <p>
            Файлы · {used.toFixed(1)} из {policy.storageMb} МБ
          </p>
          <Meter value={used} max={policy.storageMb} limit />
          {(usage.models.count >= policy.modelsPerDay * 0.8 ||
            usage.sms.count >= policy.smsPerDay * 0.8) && (
            <div className="pf-alert">
              Осталось мало ресурсов. Проверьте подключения или обратитесь в поддержку до достижения
              лимита.
            </div>
          )}
          <div className="pf-row">
            <button onClick={() => w.go('connections')}>Проверить уведомления</button>
            <button onClick={() => w.go('media')}>Проверить медиатеку</button>
          </div>
        </details>
      )}
      <div className="pf-split">
        <section className="pf-card pf-stack">
          <h2>Быстрые действия</h2>
          {c.pageLive && <External href={w.site}>Открыть витрину</External>}
          {owner && <button onClick={() => w.go('domains')}>Выбрать способ подключения</button>}
          {w.data.role !== 'manager' && (
            <>
              <button className="pf-primary" onClick={() => w.go('setup')}>
                Настроить витрину <ArrowRight />
              </button>
              <button onClick={() => w.go('catalog')}>Управлять каталогом</button>
            </>
          )}
          {sales && <button onClick={() => w.go('leads')}>Посмотреть заявки</button>}
          {owner && (
            <button onClick={() => w.go('billing')}>
              {c.auto ? 'Следующий платёж ' + date(c.paidUntil, c.timezone) : 'Условия и оплата'}
            </button>
          )}
        </section>
        <section className="pf-card pf-stack">
          <h2>Уведомления</h2>
          {!w.data.notices.length && <p>Здесь появятся сообщения о заявках и работе сайта.</p>}
          {w.data.notices.slice(0, 12).map((n) => (
            <div key={n.id}>
              <small>{date(n.created, c.timezone)}</small>
              <b>{n.title}</b>
              <p>{n.body}</p>
              {n.link && (
                <button className="pf-link" onClick={() => w.go(n.link)}>
                  Перейти <ArrowRight />
                </button>
              )}
            </div>
          ))}
        </section>
      </div>
      {owner && (
        <section className="pf-card pf-stack">
          <h2>Использование теста</h2>
          <p>
            {a.used} из {a.capacity} · {a.label}.{' '}
            {c.auto
              ? 'Следующее списание запланировано на ' + date(c.paidUntil, c.timezone)
              : 'Автопродление выключено.'}
          </p>
          {w.data.quota.map((q, i) => (
            <div className="pf-item" key={i}>
              <div>
                {q.reason} · № {q.lead.slice(0, 8)}
                <small>{date(q.created, c.timezone)}</small>
              </div>
              <b>{q.delta > 0 ? '+1' : '−1'}</b>
            </div>
          ))}
          <details>
            <summary>Условия, принятые {date(c.accepted, c.timezone)}</summary>
            <Plan policy={policy} />
          </details>
        </section>
      )}
    </div>
  )
}
function Regions({ w }: { w: Workplace }) {
  const items = w.draft.zones
  const [chosen, pick] = useState(zones[0].id),
    [city, setCity] = useState(''),
    [region, setRegion] = useState(''),
    [exclude, toggle] = useState(false)
  const next = zones.find((x) => x.id === chosen) ?? { id: uid(), city, region, exclude }
  const duplicate = items.some(
    (z) =>
      z.id === next.id ||
      (z.city.toLowerCase() === next.city.trim().toLowerCase() &&
        z.region.toLowerCase() === next.region.trim().toLowerCase()),
  )
  function add() {
    w.edit({ zones: [...items, { ...zoneSchema.parse(next), exclude }] })
    setCity('')
    setRegion('')
  }
  return (
    <section className="pf-card pf-stack">
      <h2>Зоны обслуживания</h2>
      <p>
        Покупатель выберет населённый пункт и регион. Для одноимённых городов уточните область. У каждой
        записи есть постоянный идентификатор.
      </p>
      <Select
        label="Населённый пункт"
        value={chosen}
        on={pick}
        options={{
          ...Object.fromEntries(zones.map((z) => [z.id, z.city + ' · ' + z.region])),
          custom: 'Добавить свой населённый пункт или зону',
        }}
      />
      {chosen === 'custom' && (
        <div className="pf-split">
          <Field label="Город или зона" maxLength={160} value={city} on={setCity} />
          <Field label="Регион" maxLength={160} value={region} on={setRegion} />
        </div>
      )}
      <div className="pf-row between">
        <Check checked={exclude} on={toggle}>
          Исключить из обслуживания
        </Check>
        <button disabled={duplicate || !zoneSchema.safeParse(next).success} onClick={add}>
          <Plus />
          Добавить зону
        </button>
      </div>
      {items.map((z) => (
        <div className="pf-item" key={z.id}>
          <div>
            {z.city} · {z.region}
            <small>{z.exclude ? 'Исключена' : 'Обслуживается'}</small>
          </div>
          <button
            aria-label={'Убрать ' + z.city}
            onClick={() => w.edit({ zones: items.filter((i) => i.id !== z.id) })}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </section>
  )
}
export function Setup({ w, initialStep = 0 }: { w: Workplace; initialStep?: number }) {
  const d = w.draft
  const [step, choose] = useState(initialStep)
  const times = Array.from(
    new Set([
      d.timezone,
      'Europe/Astrakhan',
      'Europe/Moscow',
      ...Intl.supportedValuesOf('timeZone').filter(
        (v) => v.startsWith('Europe/') || v.startsWith('Asia/'),
      ),
    ]),
  )
  const steps = ['Компания', 'Доставка', 'Формы', 'Запуск']
  return (
    <div className="pf-stack">
      <div className="pf-segments">
        {steps.map((s, i) => (
          <button key={i} aria-pressed={i === step} onClick={() => choose(i)}>
            {i + 1}. {s}
          </button>
        ))}
      </div>
      {step === 0 && w.data.role === 'owner' && (
        <div className="pf-install pf-stack">
          <strong>Ваш способ запуска · {channels[d.launch || 'site'][1]}</strong>
          <p>{instructions[d.launch || 'site']}</p>
          <div>
            <button onClick={() => w.go('domains')}>Все способы подключения</button>
          </div>
        </div>
      )}
      {step === 0 && (
        <section className="pf-card pf-stack">
          <h2>Как вас найдут покупатели</h2>
          <div className="pf-split">
            <Field
              label="Название компании"
              value={d.name}
              on={(name) => w.edit({ name })}
              maxLength={90}
            />
            <Select
              label="Часовой пояс"
              value={d.timezone}
              on={(timezone) => w.edit({ timezone })}
              options={Object.fromEntries(times.map((t) => [t, t]))}
            />
            <Field
              label="Рабочий телефон"
              maxLength={32}
              type="tel"
              value={d.phone}
              on={(phone) => w.edit({ phone })}
              placeholder="+7 900 000 00 00"
            />
            <Field
              label="Почта для клиентов"
              maxLength={160}
              type="email"
              value={d.email}
              on={(email) => w.edit({ email })}
            />
            <Field
              label="Адрес или часы работы"
              maxLength={160}
              value={d.address}
              on={(address) => w.edit({ address })}
            />
            <Select
              label="Получатель заявок"
              value={d.notify}
              on={(notify) => w.edit({ notify })}
              options={{
                [d.notify]: d.notify,
                ...Object.fromEntries(w.data.members.map((m) => [m.email, m.email])),
              }}
            />
          </div>
          <Field
            label="Чат Telegram или WhatsApp"
            maxLength={150}
            pattern="https://(?:t\.me/\w{5,64}|wa\.me/\d{10,15})"
            patternHint="Укажите ссылку в формате https://t.me/username или https://wa.me/79000000000"
            value={d.chat}
            on={(chat) => w.edit({ chat })}
            placeholder="https://t.me/…"
            help="Необязательно. После регистрации обращения можно открыть чат."
          />
          {(d.chat || d.secondChat) && (
            <Field
              label="Второй мессенджер на сайте"
              value={d.secondChat || ''}
              on={(secondChat) => w.edit({ secondChat })}
              maxLength={150}
              pattern="https://(?:t\.me/\w{5,64}|wa\.me/\d{10,15})"
              patternHint="Укажите ссылку Telegram или WhatsApp"
              placeholder={d.chat.startsWith('https://t.me/') ? 'https://wa.me/…' : 'https://t.me/…'}
              help="Чтобы показать оба мессенджера, укажите здесь ссылку на второй чат."
            />
          )}
          <div className="pf-row">
            <button onClick={() => w.go('account')}>Подтвердить контакты</button>
            <button onClick={() => w.go('site')}>Логотип и оформление</button>
          </div>
        </section>
      )}
      {step === 1 && <Regions w={w} />}
      {step === 0 && <Addresses w={w} />}
      {step === 2 && (
        <section className="pf-card pf-stack">
          <h2>Согласие покупателя</h2>
          <p>
            Укажите сведения об операторе, целях, составе данных, сроках и порядке отзыва. Используйте
            согласованные тексты вашей организации. Согласие на рекламу запрашивается отдельно.
          </p>
          <Text
            label="Согласие на обработку персональных данных"
            rows={6}
            maxLength={20000}
            value={d.consent}
            on={(consent) => w.edit({ consent })}
          />
          <Text
            label="Политика конфиденциальности"
            rows={9}
            maxLength={30000}
            value={d.privacy}
            on={(privacy) => w.edit({ privacy })}
          />
        </section>
      )}
      {step === 3 && (
        <>
          <section className="pf-card pf-stack">
            <h2>Каталог и подключение</h2>
            <p>
              Доступно товаров · {d.products.filter((p) => p.status === 'available').length}. Черновики и
              архив скрыты от покупателей.
            </p>
            <div className="pf-row">
              <button onClick={() => w.go('catalog')}>Настроить товары и цены</button>
              {d.publishPage !== false && <button onClick={() => w.go('site')}>Настроить сайт</button>}
              {w.data.role === 'owner' && (
                <button onClick={() => w.go('domains')}>Настроить подключение</button>
              )}
            </div>
          </section>
          <Publish
            w={w}
            fix={(text) =>
              choose(
                text.includes('зон') || text.includes('территор')
                  ? 1
                  : text.includes('согласие')
                    ? 2
                    : 0,
              )
            }
          />
        </>
      )}
      {step !== 3 && (
        <div className="pf-row between">
          <button onClick={() => choose(3)}>К проверке</button>
          <button className="pf-primary" onClick={() => choose(step + 1)}>
            Далее <ArrowRight />
          </button>
        </div>
      )}
    </div>
  )
}
export function Publish({
  w,
  fix,
  compact = false,
}: {
  w: Workplace
  fix?: (text: string) => void
  compact?: boolean
}) {
  const [issues, show] = useState<{ tab: string; message: string }[]>()
  const [warnings, warn] = useState<{ message: string }[]>([])
  const data = w.data,
    owner = data.role === 'owner'
  useEffect(() => {
    show(undefined)
  }, [data.company.revision])
  const [published, done] = useState(false)
  type Review = ReturnType<typeof import('../../server/review').priceReview>
  const [review, setReview] = useState<{ rows: Review; source?: number; revision: number }>()
  const [confirmed, mark] = useState<string[]>([])
  const latest = issues ?? data.errors
  function request(action: string, source?: number) {
    if (
      !(review && (action === 'publish' || action === 'rollback') && review.source === source) &&
      ['publish', 'unpublish', 'rollback', 'contacts'].includes(action) &&
      !confirm(
        action === 'contacts'
          ? 'Опубликовать только новые контакты?'
          : action === 'unpublish'
            ? 'Остановить все подключения? Сайт, виджеты и ссылки на конфигуратор перестанут работать.'
            : action === 'rollback'
              ? 'Вернуть версию ' + source + ' вместе с ценами? Заявки и доступ сохранятся.'
              : w.draft.publishPage === false
                ? 'Опубликовать конфигуратор, каталог и включённые виджеты? ' +
                  (data.company.pageLive
                    ? 'Прежний сайт закроется. Его адрес откроет конфигуратор.'
                    : 'Сайт останется в черновике.')
                : 'Опубликовать сайт, каталог, конфигуратор и включённые виджеты?',
      )
    )
      return
    done(false)
    w.run(
      async () => {
        const revision = await w.flush()
        if (action === 'publish' || action === 'rollback') {
          const rows = await api<Review>(w.path + '/site', { revision, action: 'review', source })
          if (
            rows.length &&
            (!review ||
              review.source !== source ||
              review.revision !== revision ||
              rows.some((r) => !confirmed.includes(r.key)))
          ) {
            mark([])
            setReview({ rows, revision, source })
            return
          }
        }
        const result = await api<{
          id?: number
          errors?: typeof latest
          warnings?: typeof warnings
        }>(w.path + '/site', { revision, action, source, confirmations: confirmed })
        if (result.errors) {
          show(result.errors)
          warn(result.warnings || [])
        }
        if (action !== 'validate') {
          setReview(undefined)
          mark([])
          done(true)
          show(undefined)
          w.refresh()
        }
      },
      action === 'validate' ? 'Проверка завершена' : undefined,
    )
  }
  return (
    <section className="pf-card pf-stack">
      <h2>Проверка перед публикацией</h2>
      {published && <p role="status">Состояние сайта обновлено</p>}
      {review && (
        <section className="pf-card pf-stack" data-price-review="">
          <h3>Сверьте цены с прайсом фабрики</h3>
          <p>
            Сравните малый, базовый и максимальный размеры с наполнением в пределах доступного места.
            Отделка базовая. Другие материалы могут изменить сумму. При несовместимости шаблона добавлена
            отдельная модель.
          </p>
          {review.rows.map((r) => (
            <article key={r.key} className="pf-card pf-stack">
              <strong>
                {r.sku} · {r.name}
                {r.auto ? ' · добавлено автоматически' : ''}
                {r.example ? ' · учебные ставки' : ''}
              </strong>
              <small>
                {r.scenes.join(' · ') || 'Каталог'} · {r.services}
              </small>
              {r.details.length > 0 && (
                <details>
                  <summary>Ставки, доплаты и ограничения</summary>
                  {r.details.map((d, i) => (
                    <div key={i}>{d}</div>
                  ))}
                </details>
              )}
              {r.samples.map((v, i) => (
                <div key={i}>
                  {v.sku} · {{ min: 'Минимум', value: 'База', max: 'Максимум' }[v.side]} ·{' '}
                  {'error' in v
                    ? v.error
                    : v.size +
                      ' мм · секций ' +
                      v.sections +
                      ' · ' +
                      v.contents +
                      ' · ' +
                      (v.amount === null
                        ? 'по запросу'
                        : (v.amount ?? 0).toLocaleString('ru-RU') + ' ₽')}
                </div>
              ))}
              <Check
                checked={confirmed.includes(r.key)}
                on={(yes) => mark((old) => (yes ? [...old, r.key] : old.filter((x) => x !== r.key)))}
              >
                Подтверждаю {r.sku}, ставки и услуги{r.fixed ? ' и единую цену при смене размеров' : ''}
              </Check>
            </article>
          ))}
          <button
            disabled={w.busy || confirmed.length !== review.rows.length}
            onClick={() => request(review.source ? 'rollback' : 'publish', review.source)}
          >
            Выпустить проверенные позиции
          </button>
          <button onClick={() => setReview(undefined)}>Вернуться к правкам</button>
        </section>
      )}
      <Check
        checked={w.draft.publishPage !== false}
        on={(publishPage) => {
          show(undefined)
          w.edit({ publishPage })
        }}
      >
        Публиковать сайт вместе с конфигуратором
      </Check>
      <p>
        {w.draft.publishPage === false
          ? 'Сайт останется в черновике. Покупатели смогут открыть конфигуратор по ссылке или на вашем сайте.'
          : 'Сайт и конфигуратор будут доступны по отдельным ссылкам.'}{' '}
        Все способы подключения используют один каталог и общий лимит заявок.
      </p>
      {latest.length ? (
        latest.map(({ message, tab }, i) => (
          <div className="pf-item" key={i}>
            <div>{message}</div>
            <button onClick={() => (fix && tab === 'setup' ? fix(message) : w.go(tab))}>
              Исправить
            </button>
          </div>
        ))
      ) : (
        <div className="pf-alert good">
          <CheckCircle2 />
          Обязательные поля заполнены
        </div>
      )}
      {(issues ? warnings : data.warnings).map((x, i) => (
        <p key={i}>{x.message}</p>
      ))}
      <div className="pf-row">
        <button onClick={() => request('validate')}>Проверить ещё раз</button>
        {!compact && <Preview w={w} target={w.draft.publishPage === false ? 'editor' : 'site'} />}
        {owner && (
          <button
            className="pf-primary"
            disabled={w.busy || !data.access.publish}
            data-lesson="publish"
            onClick={() => request('publish')}
          >
            <Globe />
            Опубликовать
          </button>
        )}
      </div>
      {data.company.published && (
        <div className="pf-row">
          {data.company.pageLive ? (
            <External href={w.site}>Перейти на сайт</External>
          ) : (
            <External href={w.site + '/edit'}>Открыть конфигуратор</External>
          )}
          {owner && (
            <>
              <button onClick={() => request('contacts')}>Обновить только контакты</button>
              <button className="pf-danger" onClick={() => request('unpublish')}>
                Снять с публикации
              </button>
            </>
          )}
        </div>
      )}
      {!compact && <Addresses w={w} />}
      {owner && data.company.published && w.info.local && data.counts?.total === 0 && (
        <section className="pf-stack pf-card">
          <h3>Контрольная отправка с расходом места</h3>
          <p>
            Откройте форму покупателя, нажмите «Отправить на расчёт» и выберите зону. Возьмите
            вымышленный номер, которого нет у команды. Запросите код и выполните в папке проекта{' '}
            <code>npm.cmd run forma -- inbox</code>.
          </p>
          <p>
            После подтверждения номера нажмите «Отправить проект» и откройте «Заявки» в кабинете.
            Отправка займёт одно место в локальном тесте.
          </p>
          <External href={w.site + '/form'}>Открыть форму покупателя</External>
        </section>
      )}
      <details>
        <summary>История публикаций и доступ к предпросмотрам</summary>
        {data.history.map((h) => (
          <div className="pf-item" key={h.id}>
            <span>
              № {h.id} · {date(h.created, data.company.timezone)}{' '}
              {h.source ? '· из версии ' + h.source : ''}
            </span>
            {owner && h.id !== data.company.published && (
              <button onClick={() => request('rollback', h.id)}>Вернуть</button>
            )}
          </div>
        ))}
        {data.links
          .filter((l) => l.kind === 'preview')
          .map((l) => (
            <div className="pf-item" key={l.id}>
              <span>Превью до {date(l.expires, data.company.timezone)}</span>
              <button
                onClick={() =>
                  w.run(async () => {
                    await api(w.path + '/revoke', { id: l.id })
                    w.refresh()
                  })
                }
              >
                Отозвать
              </button>
            </div>
          ))}
        {!data.history.length && !data.links.length && <p>История пока пуста.</p>}
      </details>
    </section>
  )
}
