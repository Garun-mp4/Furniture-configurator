import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  Box,
  ChevronDown,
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
import './site.css'

const nav = [
  ['catalog', 'Каталог'],
  ['studio', '3D-конфигуратор'],
  ['process', 'Как заказать'],
  ['reviews', 'Отзывы'],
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
const rooms = [
  {
    photo: 'living',
    title: 'Гостиная со шкафом из светлого дуба и открытыми полками',
    pins: [
      [0, 50, 45],
      [3, 76, 34],
    ],
  },
  { photo: 'sleep', title: 'Спальня с гардеробной зоной', pins: [[0, 64, 43]] },
  {
    photo: 'work',
    title: 'Рабочее место со столом и полками из ореха',
    pins: [
      [2, 64, 63],
      [3, 74, 32],
    ],
  },
]
const previews = [
  ['room', 'Комната в 3D', 'Расставьте мебель и посмотрите, как она сочетается в интерьере.'],
  ['plan', 'План сверху', 'Начертите стены по замерам, добавьте окна, двери и ниши.'],
  ['inside', 'Наполнение', 'Выберите секцию шкафа и настройте полки, штанги и ящики.'],
]
const steps = [
  [
    'Соберите проект',
    'Начните с плана комнаты и укажите размеры в миллиметрах. Добавьте мебель, подберите материалы и проверьте предварительную стоимость.',
  ],
  [
    'Пришлите его менеджеру',
    'Нажмите «Сохранить проект», выберите «Отправить менеджеру» и мессенджер. Прикрепите скачанный ZIP к сообщению. Мы откроем вашу комнату со всеми настройками.',
  ],
  [
    'Согласуем детали',
    'Уточним размеры, отделку и фурнитуру. До оплаты согласуем чертежи, итоговую стоимость и сроки.',
  ],
  [
    'Изготовим и установим',
    'После согласования и оплаты изготовим детали, договоримся о дате доставки и соберём мебель на месте.',
  ],
]
const faqs = [
  [
    'С чего начать, если у меня ещё нет замеров?',
    'Попробуйте демокомнату в конфигураторе. Позже можно уточнить длину каждой стены или обсудить замер с менеджером.',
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
const reviews = [
  [
    'Долго не могли решить, как обыграть нишу в спальне. В итоге уместили и длинные платья, и ящики для белья. А снаружи просто ровная стена.',
    'Анна',
    'Шкаф в спальню',
  ],
  [
    'Передвигали стол на плане, пока не нашли место у окна. Теперь в рабочей зоне светло, а проход к балкону остался свободным.',
    'Михаил',
    'Рабочее место',
  ],
  [
    'Хотелось поставить на одну полку и альбомы, и детские книжки. Задали в проекте высоту под самую большую книгу. Всё поместилось.',
    'Елена',
    'Домашняя библиотека',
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
    <header>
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
function Hero({ show }: { show: (i: number) => void }) {
  const [index, move] = useState(0)
  const start = useRef<[number, number]>([0, 0])
  const scene = rooms[index]
  return (
    <section className="hero" aria-label="Интерьеры">
      <div className="wrap pitch">
        <h1>
          Мебель по вашим
          <br />
          размерам
        </h1>
        <p>Соберите свой интерьер в&nbsp;3D. Изготовление и&nbsp;установку мы возьмём на&nbsp;себя.</p>
        <div className="actions">
          <a className="primary" href={configurator} {...tab}>
            <Box />
            Создать проект в 3D
          </a>
          <a className="more" href="#catalog">
            В каталог <ChevronDown />
          </a>
        </div>
      </div>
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
              key={r.photo}
              className={index === i ? 'current' : ''}
              aria-hidden={i !== index}
              fetchPriority={i === 0 ? 'high' : 'low'}
              alt={r.title}
              src={photo(r.photo)}
            />
          ))}
          {scene.pins.map(([cat, x, y]) => (
            <button
              key={scene.photo + cat}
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
      <div className="wrap control">
        <Arrows label="Смена интерьера" index={index} size={rooms.length} move={move} />
      </div>
    </section>
  )
}
function Collections({ show }: { show: (i: number) => void }) {
  return (
    <section id="catalog" className="wrap section">
      <div className="heading">
        <h2>Каталог мебели</h2>
        <button className="more" onClick={() => show(-1)}>
          Все модели <ChevronRight />
        </button>
      </div>
      <div className="collection">
        {collections.map(({ title, photo: name }, i) => (
          <button key={title} onClick={() => show(i)}>
            <div>
              <img src={photo(name)} alt="" loading="lazy" />
            </div>
            <strong>
              {title}
              <ArrowUpRight />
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
      <p>{item?.text ?? 'Выберите модель, чтобы открыть её в 3D-конфигураторе.'}</p>
      <div className="models">
        {Object.entries(catalog)
          .filter(([, v]) => !item || item.types.includes(v.family))
          .map(([key, v]) => (
            <a key={key} href={configurator + '?model=' + key} {...tab}>
              <img src={'/models/' + key + '.webp'} loading="lazy" alt="" />
              <div>
                <strong>{v.name}</strong>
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
  const [view, setView] = useState(0)
  const [pic, title, caption] = previews[view]
  return (
    <section className="studio section" id="studio">
      <div className="wrap">
        <h2>Ваша комната в 3D</h2>
        <p>
          Задайте размеры, примерьте мебель и&nbsp;узнайте предварительную стоимость прямо
          в&nbsp;браузере.
        </p>
        <a href={configurator} {...tab} className="primary">
          Перейти в конфигуратор <ArrowUpRight />
        </a>
        <div className="showcase">
          <button className="screen" aria-label="Увеличить превью" onClick={() => zoom(view)}>
            <img loading="lazy" src={photo('preview-' + pic)} alt={title} />
            <span>
              <ZoomIn />
            </span>
          </button>
          <div className="views">
            {previews.map(([key, text], i) => (
              <button key={key} aria-pressed={i === view} onClick={() => setView(i)}>
                {text}
              </button>
            ))}
          </div>
          <p aria-live="polite">{caption}</p>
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
function Reviews() {
  const [index, move] = useState(0)
  const [text, person, item] = reviews[index]
  return (
    <section className="reviews section" id="reviews">
      <div className="wrap">
        <h2>Примеры отзывов</h2>
        <figure key={index} aria-live="polite">
          <blockquote>«{text}»</blockquote>
          <figcaption>
            {person} <span>·</span> {item}
          </figcaption>
        </figure>
        <Arrows label="Смена отзыва" index={index} size={reviews.length} move={move} />
      </div>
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
        <Hero show={open} />
        <Collections show={open} />
        <Studio zoom={(view) => open({ view })} />
        <section id="process" className="wrap split section">
          <img src={photo('detail')} alt="Крупный план отделки мебели" loading="lazy" />
          <div>
            <h2>Как заказать</h2>
            <Questions list={steps} active />
            <button className="more" onClick={contact}>
              Обсудить проект <ChevronRight />
            </button>
          </div>
        </section>
        <Reviews />
        <section id="faq" className="wrap section split">
          <h2>Частые вопросы</h2>
          <Questions list={faqs} />
        </section>
      </main>
      <footer>
        <div className="wrap">
          <div className="bottom">
            <h2>Обсудим ваш проект?</h2>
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
