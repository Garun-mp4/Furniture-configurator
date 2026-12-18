import type { Showroom } from './schema'
export function Contacts({ site }: { site: Showroom }) {
  return (
    <aside className="pf-alert" role="status">
      <strong>Приём проектов приостановлен.</strong> Сохраните проект. Уточнить сроки можно у компании.
      Контакты и проект автоматически не передаются.
      <div className="pf-row">
        {site.phone && <a href={'tel:' + site.phone}>{site.phone}</a>}
        {site.email && <a href={'mailto:' + site.email}>{site.email}</a>}
      </div>
    </aside>
  )
}
