import '../favicon'
import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Menu,
  MessageCircle,
  Plus,
  Send,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import { Collections, Models, categories } from './Catalog'
import { Studio, Tour } from './Studio'
import { studioName, contacts, chatLink, configurator } from '../contact'
import { Hero } from './Hero'
import { rooms, finishes } from '../rooms'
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
const faqs = [
  [
    'С чего начать, если у меня ещё нет замеров?',
    'Выберите готовый пример комнаты и расставьте мебель на глаз. Позже можно уточнить длину каждой стены или обсудить замер с менеджером.',
  ],
  [
    'А если в комнате есть ниша или выступ?',
    'В разделе «Комната» выберите подходящую форму или нарисуйте контур по точкам. На плане можно отдельно добавить колонны, трубы и другие препятствия.',
  ],
  [
    'Можно ли продолжить проект на другом устройстве?',
    'Да. В меню сохранения выберите «Скачать проект». На другом устройстве откройте конфигуратор и выберите «Проект» → «Импорт ZIP или JSON». Распаковывать архив не нужно.',
  ],
  [
    'Что входит в стоимость на экране?',
    'Предварительный расчёт учитывает материалы, наполнение, фурнитуру и изготовление. Сейчас используются демонстрационные тарифы. Точную цену, доставку и монтаж согласуем отдельно.',
  ],
  [
    'Как передать проект менеджеру?',
    'В конфигураторе нажмите «Сохранить проект» → «Отправить менеджеру». Выберите Telegram или WhatsApp. В открывшемся чате прикрепите ZIP из загрузок и отправьте сообщение. Файлы автоматически не пересылаются.',
  ],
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
const pins = [
  [
    [0, 50, 45],
    [3, 76, 34],
    [1, 70, 72],
  ],
  [[0, 64, 43]],
  [
    [2, 64, 63],
    [3, 78, 32],
  ],
]
function Ideas({ show }: { show: (i: number) => void }) {
  const [index, move] = useState(0)
  const start = useRef<[number, number]>([0, 0])
  const scene = rooms[index]
  const advance = (by: number) => move((i) => (i + by + rooms.length) % rooms.length)
  return (
    <section className="section wrap ideas" id="ideas">
      <div className="heading" data-enter="">
        <h2>Идеи для дома</h2>
        <div className="switcher" role="group" aria-label="Интерьеры">
          {rooms.map((r, i) => (
            <button key={r.id} aria-pressed={i === index} onClick={() => move(i)}>
              {r.title}
            </button>
          ))}
        </div>
      </div>
      <div
        className="interior"
        data-enter=""
        role="group"
        aria-label="Галерея интерьеров"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            advance(e.key === 'ArrowRight' ? 1 : -1)
          }
        }}
      >
        <div
          className="scene"
          onTouchStart={(e) => {
            start.current = [e.touches[0].clientX, e.touches[0].clientY]
          }}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - start.current[0],
              dy = e.changedTouches[0].clientY - start.current[1]
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) advance(dx < 0 ? 1 : -1)
          }}
        >
          <div className="frame">
            {rooms.map((r, i) => (
              <img
                key={r.id}
                className={index === i ? 'current' : ''}
                aria-hidden={i !== index}
                alt={r.alt}
                loading="lazy"
                src={photo(r.id)}
              />
            ))}
            {pins[index].map(([cat, x, y]) => (
              <button
                key={scene.id + cat}
                aria-label={categories[cat]}
                className="pin"
                style={{ left: x + '%', top: y + '%' }}
                onClick={() => show(cat)}
              >
                <Plus />
                <span>{categories[cat]}</span>
              </button>
            ))}
          </div>
          <div className="arrows">
            <button onClick={() => advance(-1)} aria-label="Назад">
              <ChevronLeft />
            </button>
            <button onClick={() => advance(1)} aria-label="Вперёд">
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="scene-caption" aria-live="polite">
          <div key={scene.id}>
            <small>{finishes[scene.finish]}</small>
            <h3>{scene.title}</h3>
            <p>{scene.description}</p>
            <a className="more" href={configurator + '?room=' + scene.id} {...tab}>
              Открыть пример в 3D <ArrowUpRight />
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
const steps = [
  [
    'Размеры комнаты',
    'Наметьте стены, окна и двери в конфигураторе. Если замеров пока нет, пришлите фото и примерные размеры места под мебель.',
    'Рулетка и чертёж встроенного шкафа',
  ],
  [
    'Проект и отделка',
    'Выберите материал и наполнение вместе с менеджером. Если у вас есть проект из конфигуратора, скачайте ZIP и прикрепите его в чате.',
    'Образцы шпона, матовых фасадов и ручек',
  ],
  [
    'Согласование и изготовление',
    'Сверим чертёж, фурнитуру, стоимость и сроки. После согласования и оплаты изготовим мебель по вашим размерам.',
    'Сборка выдвижного ящика в мастерской',
  ],
  [
    'Доставка и установка',
    'Договоримся об удобном дне, привезём и соберём мебель. Вместе с вами проверим, как открываются дверцы и выдвигаются ящики.',
    'Готовая прихожая с нишей и местом для обуви',
  ],
]
function Order({ contact }: { contact: () => void }) {
  const [step, choose] = useState(0)
  return (
    <section id="process" className="section">
      <div className="order wrap" data-enter="">
        <h2>Как заказать мебель</h2>
        <div className="album" role="img" aria-label={steps[step][2]}>
          {steps.map(([title], i) => (
            <div key={title} className={i === step ? 'shown' : ''}>
              <img src="/interiors/order.webp" loading="lazy" alt="" />
            </div>
          ))}
        </div>
        <div className="guide">
          {steps.map(([title, text], i) => (
            <div key={title} className={step === i ? 'open' : ''}>
              <button aria-pressed={step === i} aria-controls={'step-' + i} onClick={() => choose(i)}>
                <span>0{i + 1}</span>
                {title}
                <ChevronRight />
              </button>
              <div className="answer" id={'step-' + i} aria-hidden={step !== i}>
                <div>
                  <p>{text}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
        <button className="primary" onClick={contact}>
          Обсудить проект
          <ArrowUpRight />
        </button>
      </div>
    </section>
  )
}
function FAQ({ contact }: { contact: () => void }) {
  return (
    <section id="faq" className="wrap section" data-enter="">
      <h2>Частые вопросы</h2>
      <div className="questions">
        {faqs.map(([title, text]) => (
          <details key={title} name="answers">
            <summary>
              {title}
              <Plus />
            </summary>
            <p>{text}</p>
          </details>
        ))}
      </div>
      <button className="more" onClick={contact}>
        Задать свой вопрос <ChevronRight />
      </button>
    </section>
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
function Modal({ children, close, kind }: { children: ReactNode; close: () => void; kind: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={kind}
      aria-labelledby="modal-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <button onClick={close} className="close" aria-label="Закрыть">
          <X />
        </button>
        {children}
      </div>
    </dialog>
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
        <Hero covered={modal !== null} />
        <Collections show={open} />
        <Studio tour={() => open('overview')} />
        <Ideas show={open} />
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
            <Tour />
          ) : (
            <Models category={modal} />
          )}
        </Modal>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Landing />)
