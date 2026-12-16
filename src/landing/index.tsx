import '../favicon'
import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ArrowUp, Menu, MessageCircle, Send, X } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import { counts, Models } from './Catalog'
import { Studio, Tour } from './Studio'
import { studioName, contacts, chatLink, configurator } from '../contact'
import { Modal } from './ShowDialog'
import { Hero } from './Hero'
import { Ideas, Order, FAQ, Collections } from './Sections'
import './animations.css'
import './site.css'
import './sections.css'
import './dialog.css'

const nav = [
  ['catalog', 'Каталог'],
  ['studio', '3D-конфигуратор'],
  ['ideas', 'Интерьеры'],
  ['process', 'Как заказать'],
  ['faq', 'Вопросы'],
]

const photo = (name: string) => '/interiors/' + name + '.webp'
const tab = { target: '_blank', rel: 'noopener noreferrer' }
function Brand() {
  return (
    <a className="brand" href="#home">
      <img src="/mark.svg" width="32" height="32" alt="" />
      {studioName}
    </a>
  )
}
function Header({ contact }: { contact: () => void }) {
  const [menu, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [scrolled, setScrolled] = useState(false)
  const [active, setActive] = useState('')
  useEffect(() => {
    const sections = nav.map(([key]) => document.getElementById(key)!)
    let frame = 0
    const update = () => {
      frame = 0
      setScrolled(window.scrollY > 24)
      const y = Math.min(220, innerHeight * 0.34)
      setActive(
        sections.find((section) => {
          const rect = section.getBoundingClientRect()
          return rect.top <= y && rect.bottom > y
        })?.id ?? '',
      )
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [])
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (!(e.target as Element).closest('header')) toggle(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toggle(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    document.addEventListener('focusin', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('focusin', close)
    }
  }, [menu])
  return (
    <header className={scrolled || menu ? 'solid' : ''}>
      <div
        className="wrap mast"
        onClick={(e) => {
          if ((e.target as Element).closest('a')) toggle(false)
        }}
      >
        <Brand />
        <nav id="navigation" className={menu ? 'expanded' : ''}>
          {nav.map(([key, text]) => (
            <a href={'#' + key} key={key} aria-current={key === active ? 'location' : undefined}>
              {text}
            </a>
          ))}
        </nav>
        <button
          className="contact"
          onClick={() => {
            toggle(false)
            contact()
          }}
        >
          Связаться <ArrowUpRight />
        </button>
        <button
          className="menu"
          ref={trigger}
          aria-expanded={menu}
          aria-controls="navigation"
          aria-label="Меню"
          onClick={() => toggle(!menu)}
        >
          {menu ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  )
}
function Messengers() {
  return (
    <div className="chats">
      {contacts.map((c, i) => (
        <a href={chatLink(c)} key={c.name} {...tab}>
          {i ? <MessageCircle /> : <Send />}
          <div>
            <strong>{c.name}</strong>
            <small>{c.label}</small>
          </div>
          <ArrowUpRight />
        </a>
      ))}
    </div>
  )
}
function Landing() {
  const [modal, open] = useState<number | 'contact' | 'overview' | null>(null)
  const contact = () => open('contact')
  // An initial fragment may be resolved before React has inserted the sections.
  useLayoutEffect(() => {
    const id = location.hash.slice(1)
    if (window.scrollY === 0 && nav.some(([key]) => key === id)) {
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant' })
    }
  }, [])
  useEffect(() => {
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('entered')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -18px 0px' },
    )
    document.querySelectorAll('[data-enter]').forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <Header contact={contact} />
      <main>
        <Hero
          href={(finish) => configurator + '?room=living&finish=' + finish}
          covered={modal !== null}
        />
        <div id="catalog">
          <Collections counts={counts} show={open} />
        </div>
        <Studio
          trial={{
            id: 'trial-width',
            href: (finish, width) => configurator + '?room=cabinet&finish=' + finish + '&width=' + width,
          }}
          tour={() => open('overview')}
        />
        <Ideas show={open} href={(room) => configurator + '?room=' + room} />
        <Order contact={contact} />
        <FAQ contact={contact} />
      </main>
      <footer>
        <div className="bottom">
          <div className="wrap" data-enter="">
            <h2>Обсудим ваш проект?</h2>
            <p>
              Пришлите план комнаты или фото места под мебель. Поможем с&nbsp;размерами, отделкой
              и&nbsp;расчётом.
            </p>
            <Messengers />
          </div>
          <img src={photo('detail')} alt="Крупный план отделки выдвижного ящика" loading="lazy" />
        </div>
        <div className="wrap floor">
          <Brand />
          <a href={configurator} {...tab}>
            3D-конфигуратор <ArrowUpRight />
          </a>
          <a href="#home">
            Наверх <ArrowUp />
          </a>
        </div>
      </footer>
      {modal !== null && (
        <Modal
          close={() => open(null)}
          kind={typeof modal === 'number' ? 'catalog-modal' : modal + '-modal'}
        >
          {modal === 'contact' ? (
            <>
              <h2 id="modal-title">Связаться с нами</h2>
              <p>Выберите, где вам удобнее обсудить проект с&nbsp;менеджером.</p>
              <Messengers />
            </>
          ) : modal === 'overview' ? (
            <Tour href={configurator} />
          ) : (
            <Models category={modal} />
          )}
        </Modal>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Landing />)
