import { useEffect, useState } from 'react'
import { ArrowUpRight, Mail, MessageCircle, Phone } from 'lucide-react'
import { Hero } from '../landing/Hero'
import { Studio, Tour } from '../landing/Studio'
import { Ideas, Order, FAQ, Collections, collections } from '../landing/Sections'
import { Modal, ModelList } from '../landing/ShowDialog'
import { catalog } from '../core/products'
import { editorUrl, photo, type Store } from './shopContext'
import { showcaseProject } from './showcase'
import { labelAmount, type Block, type Showroom } from './schema'

export function ContactLinks({ site }: { site: Showroom }) {
  const { phone, chat, email, address } = site
  return (
    <div className="chats">
      {[chat, site.secondChat].map(
        (chat) =>
          chat && (
            <a key={chat} href={chat} target="_blank" rel="noopener noreferrer">
              <MessageCircle />
              <strong>{chat.startsWith('https://wa.me/') ? 'WhatsApp' : 'Telegram'}</strong>
              <ArrowUpRight />
            </a>
          ),
      )}
      {phone && (
        <a href={'tel:' + phone}>
          <Phone />
          <strong data-edit="phone">{phone}</strong>
        </a>
      )}
      {email && (
        <a href={'mailto:' + email}>
          <Mail />
          <strong data-edit="email">{email}</strong>
        </a>
      )}
      {address && <span data-edit="address">{address}</span>}
    </div>
  )
}

type Props = { b: Block; s: Store }
function Estimate({ b, s, finish, width }: Props & { finish: string; width: number }) {
  const [price, set] = useState('Расчёт…')
  useEffect(() => {
    if (s.design) return
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const project = showcaseProject(s.site, b, new URLSearchParams({ finish, width: String(width) }))
        const { quote } = await s.estimate(project, abort.signal)
        if (!abort.signal.aborted) set(labelAmount(quote.items[0].amount))
      } catch {
        if (!abort.signal.aborted) set('Цена недоступна')
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [s, b, finish, width])
  return s.design ? 'В предпросмотре' : price
}
export function ShowcaseBlock({ s, b }: Props) {
  const { site } = s
  const [modal, open] = useState<number | 'overview' | null>(null)
  const destination = (kind: string) => site.blocks.find((row) => !row.hidden && row.kind === kind)
  const contact = destination('contacts')
  const catalogBlock = destination('catalog') || destination('categories')
  function href(args: Record<string, string>) {
    const url = new URL(editorUrl(s, undefined, undefined, b.id), location.origin)
    for (const [k, v] of Object.entries(args)) url.searchParams.set(k, v)
    return url.pathname + url.search + url.hash
  }
  const panel = {
    prefix: b.id,
    heading: b.title,
    button: b.button,
    rows: b.entries.map((e) => [e.label, e.description]),
    contact: contact ? () => document.getElementById(contact.id)?.scrollIntoView() : undefined,
  }
  const models = () =>
    site.products.map((p) => {
      const group = collections.findIndex((c) => c.types.includes(catalog[p.template]?.family))
      return {
        id: p.id,
        name: p.name,
        group,
        fixed: [p.w, p.h, p.d].every((r) => r.min === r.max),
        w: p.w.value,
        h: p.h.value,
        d: p.d.value,
        image: photo(s, p),
        href: editorUrl(s, p),
      }
    })
  function content() {
    switch (b.kind) {
      case 'hero':
        return (
          <Hero
            sameTab
            covered={!!s.design}
            href={(finish) => href({ finish })}
            title={b.title}
            description={b.subtitle}
            button={b.button}
            catalog={catalogBlock ? '#' + catalogBlock.id : ''}
          />
        )
      case 'catalog': {
        const list = models()
        return (
          <Collections
            counts={collections.map((_, i) => list.filter((m) => m.group === i).length)}
            title={b.title}
            button={b.button}
            show={open}
          />
        )
      }
      case 'try':
        return (
          <Studio
            heading={b.title}
            description={b.subtitle}
            tour={() => open('overview')}
            trial={{
              design: s.thumbnail,
              id: 'trial-' + b.id,
              button: b.button,
              href: (finish, width) => href({ finish, width: String(width) }),
              price: (finish, width) => (
                <Estimate key={finish + width} b={b} s={s} finish={finish} width={width} />
              ),
            }}
          />
        )
      case 'gallery':
        return (
          <Ideas
            sameTab
            entries={b.entries}
            title={b.title}
            button={b.button}
            show={open}
            href={(scene) => href({ scene })}
          />
        )
      case 'steps':
        return <Order {...panel} />
      case 'faq':
        return <FAQ {...panel} />
      case 'contacts':
        return (
          <div className="bottom">
            <div className="wrap">
              <h2>{b.title}</h2>
              <p>{b.subtitle}</p>
              <ContactLinks site={site} />
              {!site.phone && !site.email && !site.chat && !site.secondChat && (
                <a className="primary" href={editorUrl(s)}>
                  Открыть конфигуратор <ArrowUpRight />
                </a>
              )}
            </div>
            <img
              data-edit="media"
              src={b.media ? s.media(b.media) : '/interiors/detail.webp'}
              alt="Отделка выдвижного ящика"
              loading="lazy"
            />
          </div>
        )
    }
  }
  return (
    <div className="pf-showcase" inert={s.design}>
      {content()}
      {modal !== null && (
        <Modal close={() => open(null)} kind={modal === 'overview' ? 'overview-modal' : 'catalog-modal'}>
          {modal === 'overview' ? (
            <Tour sameTab href={editorUrl(s)} />
          ) : (
            <ModelList
              sameTab
              models={models()}
              prices={Object.fromEntries(site.products.map((p) => [p.id, p.base]))}
              category={modal}
            />
          )}
        </Modal>
      )}
    </div>
  )
}
