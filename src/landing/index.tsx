import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Layers3,
  Scan,
  Box,
  ChevronLeft,
  ChevronRight,
  Menu,
  MessageCircle,
  Plus,
  Send,
  X,
  ZoomIn,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import { catalog, type Family } from '../core/products'
import { studioName, contacts, chatLink, configurator } from '../contact'
import { Hero } from './Hero'
import { rooms, finishes } from '../rooms'
import './site.css'

const nav = [
  ['catalog', 'Каталог'],
  ['studio', '3D-конфигуратор'],
  ['ideas', 'Интерьеры'],
  ['process', 'Как заказать'],
  ['faq', 'Вопросы'],
]
const collections: { title: string; photo: string; types: Family[]; text: string }[] = [
  {
    title: 'Шкафы',
    photo: 'wardrobe',
    types: ['wardrobe'],
    text: 'Подберите ширину секций, полки и штанги. Посмотрите, сколько места останется перед открытыми дверями.',
  },
  {
    title: 'Комоды и тумбы',
    photo: 'drawer',
    types: ['chest', 'night'],
    text: 'Сравните высоту комода и тумбы. Выберите отделку для корпуса, фасадов и ручек.',
  },
  {
    title: 'Столы',
    photo: 'desk',
    types: ['desk', 'dining'],
    text: 'Примерьте к комнате рабочий или обеденный стол. Выберите форму столешницы и опоры.',
  },
  {
    title: 'Стеллажи и полки',
    photo: 'rack',
    types: ['rack', 'wall', 'shelf'],
    text: 'Подберите глубину полок под книги, наметьте перегородки и решите, какие секции оставить открытыми.',
  },
]
const previews = [
  ['plan', 'План сверху', 'Нарисуйте комнату по своим размерам. Добавьте ниши, окна и двери.', Scan],
  ['room', 'Комната в 3D', 'Расставьте мебель и проверьте, где останется место для прохода.', Box],
  [
    'inside',
    'Наполнение',
    'Выберите материал дверей, добавьте полки и ящики. Сумма обновится сразу.',
    Layers3,
  ],
] as const
const steps = [
  [
    'Начните с размеров',
    'Укажите размеры комнаты в 3D-конфигураторе или пришлите нам фото и примерные размеры места под мебель. Поможем подобрать конструкцию.',
  ],
  [
    'Обсудите проект с менеджером',
    'Если вы работали в 3D, выберите «Сохранить проект» → «Отправить менеджеру». Прикрепите скачанный ZIP к сообщению в Telegram или WhatsApp. Мы увидим план, наполнение и отделку.',
  ],
  [
    'Согласуйте чертёж и цену',
    'Вместе сверим размеры, материалы и фурнитуру. До оплаты согласуем чертёж, стоимость изготовления и монтажа, сроки и условия доставки.',
  ],
  [
    'Выберите день установки',
    'После оплаты изготовим мебель, свяжемся с вами и договоримся об удобном времени доставки и сборки.',
  ],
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
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 24)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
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
            <a href={'#' + key} key={key}>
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
function Arrows({
  index,
  size,
  move,
  label,
}: {
  index: number
  size: number
  move: (next: number) => void
  label: string
}) {
  const jump = (n: number) => move((index + n + size) % size)
  return (
    <div className="arrows" role="group" aria-label={label}>
      <button onClick={() => jump(-1)} aria-label="Назад">
        <ChevronLeft />
      </button>
      <button onClick={() => jump(1)} aria-label="Вперёд">
        <ChevronRight />
      </button>
      <span aria-live="polite">0{index + 1}</span>
      <div className="line">
        <i style={{ transform: 'translateX(' + index * 100 + '%)', width: 100 / size + '%' }} />
      </div>
      <span>0{size}</span>
    </div>
  )
}
function Collections({ show }: { show: (i: number) => void }) {
  return (
    <section id="catalog" className="wrap section">
      <div className="heading">
        <h2>Выберите мебель</h2>
        <button className="more" onClick={() => show(-1)}>
          Все модели <ChevronRight />
        </button>
      </div>
      <div className="collection">
        {collections.map(({ title, photo: name }, i) => (
          <button key={title} onClick={() => show(i)}>
            <div>
              <img src={photo(name)} alt="" width="628" height="628" loading="lazy" />
            </div>
            <strong>
              {title}
              <ChevronRight />
            </strong>
          </button>
        ))}
      </div>
    </section>
  )
}
function Models({ category }: { category: number }) {
  const item = collections[category]
  return (
    <>
      <h2 id="modal-title">{item?.title ?? 'Все модели'}</h2>
      <p>{item?.text ?? 'Откройте модель в 3D, чтобы узнать стоимость и подобрать отделку.'}</p>
      <small className="sizes">Ширина × высота × глубина</small>
      <div className="models">
        {Object.entries(catalog)
          .filter(([, v]) => !item || item.types.includes(v.family))
          .map(([key, v]) => (
            <a key={key} href={configurator + '?model=' + key} {...tab}>
              <img src={'/models/' + key + '.webp'} loading="lazy" alt="" />
              <div>
                <strong>{v.name}</strong>
                <small>{[v.w, v.h, v.d].join(' × ')} мм</small>
                <small>{v.fixed ? 'Готовая модель' : 'По вашим размерам'}</small>
              </div>
              <ArrowUpRight />
            </a>
          ))}
      </div>
    </>
  )
}
function Studio({ zoom }: { zoom: (key: number) => void }) {
  const [view, setView] = useState(1)
  const [pic, title, caption] = previews[view]
  return (
    <section id="studio" className="studio section">
      <div className="wrap studio-grid">
        <div className="studio-copy">
          <h2>
            Примерьте мебель <br />в своей комнате
          </h2>
          <p>
            Проверьте размеры и&nbsp;узнайте предварительную стоимость до&nbsp;заказа. Прямо
            в&nbsp;браузере, без&nbsp;регистрации.
          </p>
        </div>
        <div className="showcase">
          <button className="screen" aria-label="Увеличить превью" onClick={() => zoom(view)}>
            <img key={pic} src={photo('preview-' + pic)} alt={title} loading="lazy" />
            <span>
              <ZoomIn />
            </span>
          </button>
          <div className="views" role="group" aria-label="Возможности конфигуратора">
            {previews.map(([key, text, , Icon], i) => (
              <button key={key} aria-pressed={i === view} onClick={() => setView(i)}>
                <Icon />
                {text}
              </button>
            ))}
          </div>
          <p aria-live="polite">{caption}</p>
        </div>
        <a className="primary" href={configurator} {...tab}>
          Перейти в конфигуратор <ArrowUpRight />
        </a>
      </div>
    </section>
  )
}

const pins = [
  [
    [0, 50, 45],
    [3, 76, 34],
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
  return (
    <section className="section wrap ideas" id="ideas">
      <div className="heading">
        <h2>Идеи для дома</h2>
        <Arrows label="Смена интерьера" index={index} size={rooms.length} move={move} />
      </div>
      <div className="interior">
        <div
          className="scene"
          onTouchStart={(e) => {
            start.current = [e.touches[0].clientX, e.touches[0].clientY]
          }}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - start.current[0],
              dy = e.changedTouches[0].clientY - start.current[1]
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)
              move((index + (dx < 0 ? 1 : rooms.length - 1)) % rooms.length)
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
                aria-label={collections[cat].title}
                className="pin"
                style={{ left: x + '%', top: y + '%' }}
                onClick={() => show(cat)}
              >
                <Plus />
                <span>{collections[cat].title}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="scene-caption" aria-live="polite" key={scene.id}>
          <small>{finishes[scene.finish]}</small>
          <h3>{scene.title}</h3>
          <p>{scene.description}</p>
          <a className="more" href={configurator + '?room=' + scene.id} {...tab}>
            Открыть пример в 3D <ArrowUpRight />
          </a>
        </div>
      </div>
    </section>
  )
}
function Questions({ list, active = false }: { list: string[][]; active?: boolean }) {
  return (
    <div className="questions">
      {list.map(([title, text], i) => (
        <details name={active ? 'steps' : 'answers'} key={title} open={active && i === 0}>
          <summary>
            {active && <small>0{i + 1}</small>}
            {title}
            <Plus />
          </summary>
          <p>{text}</p>
        </details>
      ))}
    </div>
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
function Modal({
  children,
  close,
  wide = false,
}: {
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const preview = dialog.querySelector('.enlarged')
    if (preview) preview.scrollLeft = (preview.scrollWidth - preview.clientWidth) / 2
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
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
  const [modal, open] = useState<number | 'contact' | { view: number } | null>(null)
  const contact = () => open('contact')
  return (
    <>
      <Header contact={contact} />
      <main>
        <Hero covered={modal !== null} />
        <Collections show={open} />
        <Studio zoom={(view) => open({ view })} />
        <Ideas show={open} />
        <section id="process" className="wrap split section">
          <img src={photo('detail')} alt="Крупный план отделки мебели" loading="lazy" />
          <div>
            <h2>Как заказать мебель</h2>
            <Questions list={steps} active />
            <button className="more" onClick={contact}>
              Обсудить проект <ChevronRight />
            </button>
          </div>
        </section>
        <section id="faq" className="wrap section split">
          <h2>Частые вопросы</h2>
          <Questions list={faqs} />
        </section>
      </main>
      <footer>
        <div className="wrap">
          <div className="bottom">
            <div>
              <h2>Обсудим ваш проект?</h2>
              <p>
                Пришлите план комнаты или фото места под мебель.
                <br />
                Поможем с размерами, отделкой и расчётом.
              </p>
            </div>
            <Messengers />
          </div>
          <div className="floor">
            <Brand />
            <a href={configurator} {...tab}>
              3D-конфигуратор <ArrowUpRight />
            </a>
            <a href="#home">Наверх ↑</a>
          </div>
        </div>
      </footer>
      {modal !== null && (
        <Modal close={() => open(null)} wide={typeof modal === 'object'}>
          {modal === 'contact' ? (
            <>
              <h2 id="modal-title">Связаться с нами</h2>
              <p>Выберите, где вам удобнее обсудить проект с&nbsp;менеджером.</p>
              <Messengers />
            </>
          ) : typeof modal === 'number' ? (
            <Models category={modal} />
          ) : (
            <>
              <h2 id="modal-title">{previews[modal.view][1]}</h2>
              <div className="enlarged">
                <img src={photo('preview-' + previews[modal.view][0])} alt={previews[modal.view][2]} />
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Landing />)
