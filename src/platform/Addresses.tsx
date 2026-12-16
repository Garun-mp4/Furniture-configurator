import { Copy, ArrowUpRight } from 'lucide-react'
import type { Workplace } from './api'

export function Addresses({ w }: { w: Workplace }) {
  const c = w.data.company
  const base = w.info.origin + '/s/' + c.slug
  const live = w.data.access.visible
  return (
    <section className="pf-card pf-stack pf-addresses">
      <div className="pf-row between">
        <h2>Ссылки для покупателей</h2>
        <span className="pf-badge">{live ? 'Опубликовано' : 'До публикации'}</span>
      </div>
      <p>
        Адреса уже закреплены за вашей компанией. Покупать домен не нужно.{' '}
        {!live && !w.info.local && 'Ссылки заработают после публикации.'}
      </p>
      {w.info.local && (
        <small>В локальном режиме после публикации ссылки откроются только на этом компьютере.</small>
      )}
      {[
        ...((live ? c.pageLive : w.draft.publishPage !== false) ? [['Сайт компании', base]] : []),
        ['3D-конфигуратор', base + '/edit'],
      ].map(([title, url]) => (
        <div className="pf-row pf-address" key={url}>
          <div>
            <strong>{title}</strong>
            {live ? (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {url} <ArrowUpRight />
              </a>
            ) : (
              <span>{url}</span>
            )}
          </div>
          <button
            aria-label={'Скопировать · ' + title}
            onClick={() => w.run(() => navigator.clipboard.writeText(url), 'Ссылка скопирована')}
          >
            <Copy />
            Копировать
          </button>
        </div>
      ))}
      {base !== w.site && (
        <small>Основной адрес для поиска и публикаций — {w.site}. Ссылки Forma тоже работают.</small>
      )}
    </section>
  )
}
