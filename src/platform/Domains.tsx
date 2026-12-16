import { useState } from 'react'
import { Clipboard, Copy, Maximize2, RefreshCw } from 'lucide-react'
import type { domainData } from '../../server/domains'
import { api, date, useQuery, type Workplace } from './api'
import { Field, Loading, Select, External, submit } from './common'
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
  const path = w.path + '/domains'
  const { data, error, refresh } = useQuery<DomainsData>(path)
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
      <Addresses w={w} />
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
            Локально адрес начинается с /s/. На сервере компания получит поддомен {w.data.company.slug}.
          </small>
        )}
        {w.data.company.published && <External href={data.main}>Открыть сайт</External>}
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
          Для переноса сначала добавьте и проверьте новый адрес, затем назначьте его основным и отвяжите
          старый. При передаче другой компании отвяжите адрес и замените TXT на новый. Не удаляйте
          подтверждение у действующего сайта.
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
            <Code label="Проверка владельца" body={'_forma.' + r.host + ' TXT ' + r.challenge} w={w} />
            <Code label="Направление трафика" body={r.host + ' CNAME ' + data.target + '.'} w={w} />
            <p>
              Если для корня домена CNAME недоступна, используйте ALIAS на {data.target} или подключите
              отдельный поддомен. Выключите проксирование на время проверки и убедитесь, что все адреса
              ведут на сервер Forma.
            </p>
            <small>
              Проверено {time(r.checked)} · HTTPS до {time(r.tls)} · обновление через сервер сертификатов
            </small>
            {r.error && <p className="pf-alert bad">{r.error}</p>}
            <div className="pf-row">
              <button onClick={() => run('check', r.host)} disabled={w.busy || r.checking > data.now}>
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
      <section className="pf-card pf-stack">
        <h2>Где можно встроить редактор</h2>
        <p>
          Добавьте точный адрес внешнего сайта. Разрешение или отзыв вступят в силу после публикации
          витрины.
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
          <button disabled={!w.data.access.edit || d.embeds.length >= 20}>Разрешить в черновике</button>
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
          <button onClick={() => w.go('site')}>К публикации</button>
          <button onClick={refresh}>Проверить подключение</button>
        </div>
      </section>
      {w.data.company.published ? (
        <Widget w={w} data={data} />
      ) : (
        <p>Публикация откроет ссылки на товары и код виджета.</p>
      )}
    </>
  )
}
function Widget({ w, data }: { w: Workplace; data: DomainsData }) {
  const [target, set] = useState(''),
    [label, write] = useState('Открыть в отдельной вкладке'),
    [source, pick] = useState('direct'),
    [campaign, enter] = useState('')
  const [mode, show] = useState('link')
  const [kind, id] = target.split(':')
  const links = storefrontLinks(
    data.main,
    kind === 'item' ? id : '',
    kind === 'room' ? id : '',
    source,
    campaign,
  )
  const code = snippet(links, label || 'Открыть редактор', w.draft.name)
  return (
    <section className="pf-card pf-stack">
      <h2>Подключение на своём сайте</h2>
      <div className="pf-toolbar">
        <Select
          label="Что открыть"
          value={target}
          on={set}
          options={{
            '': 'Пустая комната',
            ...Object.fromEntries(data.products.map((p) => ['item:' + p.id, p.name + ' · ' + p.sku])),
            ...Object.fromEntries(data.rooms.map((b) => ['room:' + b.id, 'Комната · ' + b.title])),
          }}
        />
        <Select
          label="Источник"
          value={source}
          on={pick}
          options={{ direct: 'Прямая ссылка', advert: 'Реклама', manager: 'Ссылка менеджера' }}
        />
        {source === 'advert' && (
          <Field
            label="Метка кампании"
            value={campaign}
            on={(v) => enter(v.replace(/[^\w-]/g, '').replace(/\d{7,}/g, ''))}
            maxLength={48}
            help="Не добавляйте номера и данные покупателей"
          />
        )}
      </div>
      <div className="pf-segments">
        {Object.entries({ link: 'Ссылка', button: 'Кнопка', frame: 'Виджет' }).map(([v, text]) => (
          <button key={v} onClick={() => show(v)} aria-pressed={mode === v}>
            {text}
          </button>
        ))}
      </div>
      {mode !== 'link' && <Field label="Подпись ссылки" value={label} on={write} maxLength={60} />}
      {mode === 'frame' && (
        <p>
          Вставьте фрагмент на разрешённый сайт. Во фрейме доступен полноэкранный режим. На случай
          блокировки остаётся ссылка в отдельную вкладку. Помощник виджета сообщает о подключении только
          после проверки источника.
        </p>
      )}
      <Code
        label={mode === 'link' ? 'Прямая ссылка' : 'Фрагмент HTML'}
        body={mode === 'link' ? links.direct : mode === 'button' ? code.button : code.frame}
        w={w}
      />
      {mode === 'link' && <Code label="Упрощённая форма" body={links.form} w={w} />}
      <div className="pf-row">
        <External href={links.direct}>Открыть ссылку</External>
        <small>
          Публичные ссылки ведут на опубликованную версию. Для учебной отправки используйте предпросмотр.
        </small>
      </div>
    </section>
  )
}
