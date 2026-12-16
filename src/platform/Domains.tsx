import { QRCodeSVG } from 'qrcode.react'
import { download } from '../core/storage'
import { csv } from './reportUtils'
import { newWidget, type Launch, type WidgetDesign } from './schema'
import { Design } from './Site'
import { Preview } from './Preview'
import { Publish } from './Setup'
import { Channels, instructions, channels } from './Channels'
import { useRef, useState } from 'react'
import { Copy, Download, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { domainData } from '../../server/domains'
import { api, date, useQuery, type Workplace } from './api'
import { Check, Field, Loading, Select, External, submit } from './common'
import { snippet, storefrontLinks } from './widget'
import { Addresses } from './Addresses'

type DomainsData = ReturnType<typeof domainData>
function Code({ label, body, w }: { label: string; body: string; w: Workplace }) {
  return (
    <div className="pf-stack">
      <div className="pf-row between">
        <strong>{label}</strong>
        <button
          onClick={() => w.run(() => navigator.clipboard.writeText(body), 'Скопировано в буфер обмена')}
        >
          <Copy />
          Копировать
        </button>
      </div>
      <textarea
        readOnly
        aria-label={label}
        rows={Math.min(8, body.split('\n').length + 1)}
        style={{ fontFamily: 'monospace', fontSize: 13, width: '100%' }}
        value={body}
        onFocus={(e) => e.target.select()}
      />
    </div>
  )
}
export function Domains({ w }: { w: Workplace }) {
  const [host, set] = useState(''),
    [origin, enter] = useState('')
  const [mode, choose] = useState<Launch>(w.draft.launch || 'site')
  const [selected, select] = useState('')
  const widgets = w.draft.widgets || []
  const widget = widgets.find((x) => x.id === selected) || widgets[0]
  function addWidget(extended: boolean) {
    const next = newWidget(extended)
    if (widgets.length) next.name += ' ' + (widgets.length + 1)
    w.edit({ widgets: [...widgets, next] })
    select(next.id)
  }
  const embedded = mode === 'widget' || mode === 'iframe'
  const path = w.path + '/domains'
  const { data, error, refresh } = useQuery<DomainsData>(path, w.data.company.published || 0)
  const d = w.draft
  if (!data) return <Loading error={error} retry={refresh} />
  function run(action: string, value = '') {
    if (
      action === 'detach' &&
      !confirm(
        'Адрес ' +
          value +
          ' перестанет открывать витрину сразу. Уберите его DNS-записи после отключения.',
      )
    )
      return
    w.run(async () => {
      await api(path, { action, host: value })
      refresh()
      w.refresh()
      set('')
    })
  }
  const time = (v: number | null) => date(v, d.timezone)
  const add = () =>
    w.run(async () => {
      let u: URL
      try {
        u = new URL(origin)
      } catch {
        throw Error('Введите HTTPS-адрес сайта')
      }
      if (
        u.protocol !== 'https:' ||
        u.port ||
        u.username ||
        u.password ||
        u.pathname !== '/' ||
        u.hash ||
        u.search
      )
        throw Error('Укажите HTTPS-адрес без порта, пути и параметров')
      if (!d.embeds.includes(u.origin)) w.edit({ embeds: [...d.embeds, u.origin] })
      await w.flush()
      enter('')
    })
  return (
    <>
      <Channels value={mode} on={choose} />
      <div className="pf-row between">
        <p className="pf-channel-title">{instructions[mode]}</p>
        <div className="pf-row">
          {mode !== d.launch && (
            <button className="pf-link" onClick={() => w.edit({ launch: mode })}>
              Открывать этот способ первым
            </button>
          )}
          <button onClick={() => document.getElementById('publish')?.scrollIntoView()}>
            К публикации
          </button>
        </div>
      </div>
      {mode !== 'site' && d.publishPage !== false && (
        <small>
          Сайт тоже включён. Для запуска только конфигуратора снимите галочку «Публиковать сайт вместе с
          конфигуратором» внизу.
        </small>
      )}
      {mode === 'site' && (
        <>
          <div className="pf-row">
            <button className="pf-primary" onClick={() => w.go('site')}>
              Открыть дизайн сайта
            </button>
            <Preview w={w} target="site" />
          </div>
          {d.publishPage === false && (
            <div className="pf-alert">
              Сейчас выбран запуск без сайта. При публикации включите сайт, чтобы открыть его
              покупателям.
            </div>
          )}
          <Addresses w={w} />
        </>
      )}
      {mode === 'widget' && (
        <>
          {widgets.length < 12 && (
            <div className="pf-row">
              <strong>{widget ? 'Добавить виджет' : 'Начните с шаблона'}</strong>
              <button onClick={() => addWidget(false)}>
                <Plus />
                Только модель
              </button>
              <button onClick={() => addWidget(true)}>
                <Plus />
                Модель и шаги заказа
              </button>
            </div>
          )}
          {widget && <WidgetBuilder key={widget.id} w={w} widget={widget} select={select} />}
        </>
      )}
      {embedded && (mode === 'iframe' || widget) && (
        <section className="pf-card pf-stack">
          <h2>Разрешите встраивание</h2>
          <p>
            Добавьте точный адрес внешнего сайта. Разрешение или отзыв вступят в силу после публикации.
            Введите адрес страницы без пути, например https://mebel.ru.
          </p>
          <form className="pf-toolbar" onSubmit={submit(add)}>
            <Field
              label="Адрес сайта для встраивания"
              type="url"
              required
              placeholder="https://example.ru"
              value={origin}
              on={enter}
            />
            <button disabled={!w.data.access.edit || d.embeds.length >= 20}>
              Разрешить в черновике
            </button>
          </form>
          {Array.from(new Set([...d.embeds, ...data.embeds])).map((url) => {
            const live = data.embeds.includes(url),
              draft = d.embeds.includes(url)
            const at = data.checks.find((c) => c.origin === url)?.checked
            return (
              <div className="pf-item" key={url}>
                <div>
                  <b>{url}</b>
                  <small>
                    {live ? (draft ? 'Разрешено' : 'Будет отозвано') : 'Дождитесь публикации'} ·
                    подключение {at ? time(at) : 'ещё не зафиксировано'}
                  </small>
                </div>
                {draft && (
                  <button onClick={() => w.edit({ embeds: d.embeds.filter((h) => h !== url) })}>
                    Убрать
                  </button>
                )}
              </div>
            )
          })}
          <div className="pf-row">
            <button onClick={refresh}>Проверить подключение</button>
          </div>
        </section>
      )}
      {mode !== 'site' && (mode !== 'widget' || widget) && (
        <Install key={mode + (widget?.id || '')} mode={mode} w={w} data={data} widget={widget} />
      )}
      <div id="publish">
        <Publish compact w={w} />
      </div>
      <details className="pf-card">
        <summary>Свой домен и DNS</summary>
        <div className="pf-stack">
          <section className="pf-card pf-stack">
            <h2>Свой домен по желанию</h2>
            <p>
              Можно оставить адрес Forma. Подключайте свой домен, если хотите, чтобы покупатели открывали
              сайт по вашему адресу.
            </p>
            <div className="pf-row between">
              <strong>{data.service}</strong>
              {data.service === data.main ? (
                <span className="pf-badge">Основной</span>
              ) : (
                <button onClick={() => run('reset')}>Сделать основным</button>
              )}
            </div>
            {w.info.local && (
              <small>
                Локально адрес начинается с /s/. На сервере компания получит поддомен{' '}
                {w.data.company.slug}.
              </small>
            )}
            {w.data.company.published && (
              <External href={data.main + (w.data.company.pageLive ? '' : '/edit')}>
                Открыть основной адрес
              </External>
            )}
            <form className="pf-toolbar" onSubmit={submit(() => run('add', host))}>
              <Field
                label="Собственный домен или поддомен"
                value={host}
                on={set}
                placeholder="mebel.example.ru"
                required
              />
              <button disabled={w.busy || !w.data.access.edit}>Подключить адрес</button>
            </form>
            <p>
              Для переноса сначала добавьте и проверьте новый адрес, затем назначьте его основным и
              отвяжите старый. При передаче другой компании отвяжите адрес и замените TXT на новый. Не
              удаляйте подтверждение у действующего сайта.
            </p>
          </section>
          {data.domains.map((r) => {
            const ok = r.verified && r.verified > data.now - 86400000 && r.tls && r.tls > data.now
            return (
              <section className="pf-card pf-stack" key={r.host}>
                <div className="pf-row between">
                  <h2>{r.host}</h2>
                  <span className={'pf-badge' + (ok ? '' : ' warn')}>
                    {ok
                      ? r.is_primary
                        ? 'Основной'
                        : 'Подключён'
                      : r.verified
                        ? 'Ожидает HTTPS'
                        : 'Нет подтверждения'}
                  </span>
                </div>
                <Code
                  label="Проверка владельца"
                  body={'_forma.' + r.host + ' TXT ' + r.challenge}
                  w={w}
                />
                <Code label="Направление трафика" body={r.host + ' CNAME ' + data.target + '.'} w={w} />
                <p>
                  Если для корня домена CNAME недоступна, используйте ALIAS на {data.target} или
                  подключите отдельный поддомен. Выключите проксирование на время проверки и убедитесь,
                  что все адреса ведут на сервер Forma.
                </p>
                <small>
                  Проверено {time(r.checked)} · HTTPS до {time(r.tls)} · обновление через сервер
                  сертификатов
                </small>
                {r.error && <p className="pf-alert bad">{r.error}</p>}
                <div className="pf-row">
                  <button
                    onClick={() => run('check', r.host)}
                    disabled={w.busy || r.checking > data.now}
                  >
                    <RefreshCw />
                    Проверить DNS и HTTPS
                  </button>
                  {ok && !r.is_primary && (
                    <button onClick={() => run('main', r.host)}>Сделать основным</button>
                  )}
                  <button className="pf-danger" onClick={() => run('detach', r.host)}>
                    Отвязать
                  </button>
                </div>
              </section>
            )
          })}
        </div>
      </details>
      <section className="pf-card pf-row between">
        <div>
          <h2>Интеграции</h2>
          <p>Настройте отправку заявок в Telegram, на почту или в CRM через вебхук.</p>
        </div>
        <button onClick={() => w.go('connections')}>Настроить уведомления</button>
      </section>
    </>
  )
}

function WidgetBuilder({
  w,
  widget,
  select,
}: {
  w: Workplace
  widget: WidgetDesign
  select: (id: string) => void
}) {
  const widgets = w.draft.widgets!
  function update(patch: Partial<WidgetDesign>) {
    w.edit({ widgets: widgets.map((it) => (it.id === widget.id ? { ...it, ...patch } : it)) })
  }
  return (
    <>
      <div className="pf-toolbar">
        {widgets.length > 1 && (
          <Select
            label="Выберите виджет"
            value={widget.id}
            options={Object.fromEntries(widgets.map((x, i) => [x.id, i + 1 + ' · ' + x.name]))}
            on={select}
          />
        )}
        <Field
          label="Название виджета"
          maxLength={80}
          value={widget.name}
          on={(name) => update({ name })}
        />
        <Check checked={widget.enabled} on={(enabled) => update({ enabled })}>
          Публиковать виджет
        </Check>
        <Preview w={w} target={'widget-' + widget.id} label="Предпросмотр виджета" />
        <button
          title="Удалить виджет"
          aria-label="Удалить виджет"
          className="pf-danger"
          onClick={() => {
            if (confirm('Удалить виджет? После публикации его код перестанет работать.')) {
              w.edit({ widgets: widgets.filter((x) => x.id !== widget.id) })
              select('')
            }
          }}
        >
          <Trash2 />
        </button>
      </div>
      <Design
        key={widget.id}
        w={{
          ...w,
          theme: w.data.company.theme,
          canUpload: w.data.access.upload,
          widget: true,
          libraryDraft: w.draft,
          draft: { ...w.draft, blocks: widget.blocks },
          edit: (patch) => {
            if (patch.blocks) update({ blocks: patch.blocks })
            else if (
              patch.labels ||
              patch.phone !== undefined ||
              patch.email !== undefined ||
              patch.address !== undefined
            )
              w.edit(patch)
          },
        }}
      />
    </>
  )
}
function QR({ url, name }: { url: string; name: string }) {
  const code = useRef<SVGSVGElement>(null)
  return (
    <div className="pf-code-print">
      <QRCodeSVG value={url} ref={code} size={512} marginSize={4} level="M" title={name} />
      <button
        onClick={() => {
          const svg = code.current!.cloneNode(true) as SVGSVGElement
          svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
          download('Forma-' + name + '.svg', svg.outerHTML, 'image/svg+xml')
        }}
      >
        <Download />
        Скачать QR-код
      </button>
    </div>
  )
}
function Install({
  w,
  data,
  mode,
  widget,
}: {
  w: Workplace
  data: DomainsData
  mode: Launch
  widget?: WidgetDesign
}) {
  const isWidget = mode === 'widget'
  const frame = isWidget || mode === 'iframe'
  const share = mode === 'link' || mode === 'salon'
  const products = w.data.company.published
    ? data.products
    : w.draft.products.filter((p) => p.status === 'available')
  const rooms = w.data.company.published
    ? data.rooms
    : w.draft.publishPage === false
      ? []
      : w.draft.blocks.filter((b) => b.kind === 'rooms' && !b.hidden)
  const [target, set] = useState(() =>
      (mode === 'button' || mode === 'salon') && products.length ? 'item:' + products[0].id : '',
    ),
    [source, pick] = useState(mode === 'salon' ? 'salon' : 'link'),
    [campaign, enter] = useState('')
  const [label, write] = useState(mode === 'button' ? 'Изменить в 3D' : 'Открыть конфигуратор')
  const [color, tint] = useState(w.draft.accent)
  const [kind, id] = target.split(':')
  const current = kind === 'item' ? products.find((p) => p.id === id) : undefined
  const room = kind === 'room' ? rooms.find((r) => r.id === id) : undefined
  const via = share ? source : mode
  const links = storefrontLinks(
    data.main,
    current?.id || '',
    room?.id || '',
    via,
    campaign,
    isWidget ? widget?.id : '',
  )
  const qr = new URL(links.direct)
  const tablet = new URL(links.direct)
  tablet.searchParams.set('tablet', '1')
  qr.searchParams.set('via', mode === 'salon' ? 'salon' : 'qr')
  const code = snippet(links, label || 'Открыть в 3D', w.draft.name, color)
  const live = w.data.access.visible && (!isWidget || data.widgets.some((x) => x.id === widget?.id))
  const ready = live && (!frame || data.embeds.length > 0)
  return (
    <section className="pf-card pf-stack">
      <div className="pf-row between">
        <h2>
          {channels[mode][1]} · {isWidget ? widget?.name : w.draft.name}
        </h2>
        <span className="pf-badge">{ready ? 'Опубликовано' : 'Подготовка'}</span>
      </div>
      {frame && (
        <details className="pf-install">
          <summary>Как вставить код на Tilda, WordPress, Битрикс или свой сайт</summary>
          <ol>
            <li>
              В Tilda откройте «Другое» → T123 «HTML-код». В WordPress добавьте блок «Произвольный HTML»
              с разрешёнными скриптами. В Битриксе или на собственном сайте откройте исходный HTML
              страницы.
            </li>
            <li>
              Вставьте весь фрагмент на отдельную строку в нужном месте. Поставьте ширину блока 100%.
              Сохраните и опубликуйте страницу.
            </li>
            <li>
              Откройте страницу как покупатель. В Tilda код заработает после публикации. Вернитесь сюда и
              нажмите «Проверить подключение».
            </li>
          </ol>
        </details>
      )}
      {!isWidget && (
        <>
          <div className="pf-toolbar">
            <Select
              label="Что открыть"
              value={current || room ? target : ''}
              on={set}
              options={{
                '': 'Пустая комната',
                ...Object.fromEntries(products.map((p) => ['item:' + p.id, p.name + ' · ' + p.sku])),
                ...Object.fromEntries(rooms.map((b) => ['room:' + b.id, 'Комната · ' + b.title])),
              }}
            />
            {mode === 'link' && (
              <Select
                label="Источник"
                value={source}
                on={pick}
                options={{
                  link: 'Прямая ссылка',
                  advert: 'Реклама',
                  social: 'Соцсети',
                  manager: 'Ссылка менеджера',
                }}
              />
            )}
            {source === 'advert' && (
              <Field
                label="Метка кампании"
                value={campaign}
                on={(v) => enter(v.replace(/[^\w-]/g, '').replace(/\d{7,}/g, ''))}
                maxLength={48}
                help="Не добавляйте номера и данные покупателей"
              />
            )}
            {!share && <Field label="Подпись кнопки" value={label} on={write} maxLength={80} />}
            {mode === 'button' && <Field label="Цвет кнопки" type="color" value={color} on={tint} />}
            <Preview
              w={w}
              target="editor"
              query={new URL(links.direct).search}
              label="Проверить редактор"
            />
          </div>
          {mode === 'button' && (
            <div>
              <span
                className="pf-btn"
                style={{ color: 'white', background: color, borderRadius: 28, padding: '14px 22px' }}
              >
                {label || 'Открыть в 3D'}
              </span>
            </div>
          )}
        </>
      )}
      {w.info.local && (
        <small>
          Локальный режим. Этот адрес доступен только на компьютере с Forma. Для телефона и внешнего
          сайта нужен публичный адрес.
        </small>
      )}
      {!ready ? (
        <p className="pf-alert">
          {!live
            ? 'Опубликуйте изменения, чтобы получить код, ссылку или QR-код.'
            : 'Добавьте адрес сайта выше и опубликуйте изменения, чтобы получить код.'}
        </p>
      ) : (
        <>
          <small>
            Здесь показана опубликованная версия. После правок опубликуйте её снова.
            {isWidget && ' Код на странице менять не придётся.'}
          </small>
          {!frame && (
            <div className="pf-channel-layout">
              <div className="pf-stack">
                <Code label="Прямая ссылка" body={links.direct} w={w} />
                <div className="pf-row">
                  <External href={mode === 'salon' ? tablet.href : links.direct}>
                    {mode === 'salon' ? 'Открыть в салоне' : 'Открыть ссылку'}
                  </External>
                </div>
                {share && (
                  <details>
                    <summary>Ссылка на форму без 3D</summary>
                    <Code label="Упрощённая форма" body={links.form} w={w} />
                  </details>
                )}
              </div>
              {share && <QR url={qr.href} name={current?.sku || w.data.company.slug} />}
            </div>
          )}
          {!share && <Code label="Фрагмент HTML" body={frame ? code.frame : code.button} w={w} />}
          {mode === 'button' && (
            <button
              onClick={() =>
                download(
                  'Кнопки.csv',
                  csv([
                    ['Артикул', 'Товар', 'Ссылка', 'HTML'],
                    ...data.products.map((p) => {
                      const product = storefrontLinks(data.main, p.id, '', 'button', '')
                      return [
                        p.sku,
                        p.name,
                        product.direct,
                        snippet(product, label || 'Открыть в 3D', w.draft.name, color).button,
                      ]
                    }),
                  ]),
                  'text/csv;charset=utf-8',
                )
              }
            >
              <Download />
              Скачать кнопки для всех товаров · CSV
            </button>
          )}
        </>
      )}
    </section>
  )
}
