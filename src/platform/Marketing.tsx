import { useRef, useState } from 'react'
import { ChevronRight, Menu, X } from 'lucide-react'
import { Brand, External, Plan } from './common'
import type { Info } from './api'
import { BusinessGuide } from './Guide'

const finishes = [
  ['walnut', 'Орех', '#855339'],
  ['ash', 'Ясень', '#d2a576'],
  ['sand', 'Песок', '#ead8bd'],
  ['graphite', 'Графит', '#383636'],
]
const views = [
  [
    'room',
    'Комната',
    'Покупатель расставляет мебель в своей комнате и видит стоимость проекта без регистрации.',
  ],
  [
    'inside',
    'Наполнение',
    'Покупатель выбирает отделку и наполнение. Цены и доступные размеры задаёте вы.',
  ],
  [
    'plan',
    'План',
    'После подтверждения телефона покупатель отправляет проект. Менеджер может уточнить детали в 3D и сохранить новую версию.',
  ],
]
export function Marketing({ info }: { info: Info }) {
  const [menu, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [finish, choose] = useState(0)
  const [visible, display] = useState(0)
  const [previous, retain] = useState(-1)
  const [failed, fail] = useState<number>()
  const [attempt, retry] = useState(0)
  const selected = useRef(0)
  function select(index: number) {
    selected.current = index
    choose(index)
    if (failed === index && visible === index) retry((n) => n + 1)
    fail(undefined)
  }
  function unavailable(index: number) {
    if (index !== selected.current) return
    select(visible)
    fail(index)
  }
  const [view, show] = useState(0)
  return (
    <div className="pf-marketing">
      <header className="pf-global">
        <nav
          aria-label="Основное меню"
          onKeyDown={(e) => {
            if (menu && e.key === 'Escape') {
              toggle(false)
              trigger.current?.focus()
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
          }}
        >
          <Brand />
          <button
            ref={trigger}
            className="pf-section-toggle"
            aria-label="Разделы страницы"
            aria-expanded={menu}
            aria-controls="business-sections"
            onClick={() => toggle(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <div id="business-sections" className={menu ? 'open' : ''} onClick={() => toggle(false)}>
            <a href="#features">Возможности</a>
            <a href="#pricing">Тариф</a>
          </div>
          <BusinessGuide info={info} />
          <a href="/app">
            Войти в кабинет <ChevronRight />
          </a>
        </nav>
      </header>
      <main>
        <section className="pf-cover">
          <div className="pf-scenes">
            {finishes.map(([file], i) => {
              if (i !== finish && i !== visible && i !== previous) return null
              const path = '/interiors/forma-' + file
              return (
                <img
                  key={file + attempt}
                  alt=""
                  fetchPriority="high"
                  className={visible === i ? 'current' : previous === i ? 'previous' : ''}
                  onTransitionEnd={() => {
                    if (i === visible) retain(-1)
                  }}
                  src={path + '.webp'}
                  srcSet={
                    import.meta.env.PROD
                      ? path + '-640.webp 640w, ' + path + '-1120.webp 1120w, ' + path + '.webp 1774w'
                      : undefined
                  }
                  sizes="(max-width: 640px) 150vw, (max-width: 833px) 110vw, 1774px"
                  onError={() => unavailable(i)}
                  onLoad={async (e) => {
                    const image = e.currentTarget
                    try {
                      await image.decode()
                    } catch {
                      if (image.isConnected && !image.naturalWidth) unavailable(i)
                      return
                    }
                    if (image.isConnected && selected.current === i && visible !== i) {
                      retain(visible)
                      display(i)
                    }
                  }}
                />
              )
            })}
          </div>
          <div className="pf-cover-inner">
            <div className="pf-intro">
              <strong>Для мебельных компаний</strong>
              <h1>Покажите мебель в&nbsp;комнате покупателя</h1>
              <p>
                Откройте витрину или добавьте на сайт 3D‑конфигуратор. Получайте проекты с размерами,
                отделкой и предварительной сметой.
              </p>
              <div className="pf-row">
                <a className="pf-btn pf-primary" href="/app?register=1">
                  Создать витрину
                </a>
                <External href="/" className="pf-demo">
                  Попробовать демо
                </External>
              </div>
            </div>
            <div className="pf-finishes" role="group" aria-label="Отделка шкафа">
              <span aria-live="polite">
                {failed !== undefined
                  ? 'Ошибка'
                  : finish === visible
                    ? finishes[finish][1]
                    : 'Загрузка…'}
              </span>
              {finishes.map(([file, label, color], i) => (
                <button
                  key={file}
                  aria-pressed={i === finish}
                  aria-label={label}
                  title={failed === i ? 'Не удалось загрузить. Нажмите ещё раз' : label}
                  aria-description={failed === i ? 'Не удалось загрузить. Нажмите ещё раз' : undefined}
                  onClick={() => {
                    if (i === previous) {
                      retain(visible)
                      display(i)
                    }
                    select(i)
                  }}
                >
                  <span style={{ backgroundColor: color }} />
                </button>
              ))}
            </div>
          </div>
        </section>
        <section id="features" tabIndex={-1} className="pf-tour">
          <h2>От каталога до готового проекта</h2>
          <article className="pf-card pf-stack pf-example">
            <strong>Демонстрационная заявка · условные цены</strong>
            <p>
              Покупатель выбрал распашной шкаф 1800 × 2400 × 600 мм, кашемир, три секции и два ящика.
              Предварительно 48 000 ₽.
            </p>
            <p>
              Менеджер сохранил оригинал и предложил фасады из ореха за 53 000 ₽. Покупатель открывает
              версию по ссылке и запрашивает замер. Итог зависит от работ и проверки размеров.
            </p>
            <p>
              Начните с одного изделия. Вы задаёте цены, отделки, ограничения и зону, проверяете смету и
              назначаете менеджера. Для подключения выберите ссылку на изделие, виджет или свою витрину.
              Передачу в производство согласуйте отдельно.
            </p>
            <p>
              Без карты и ограничения по дням. Три подходящих обращения с разных подтверждённых
              телефонов. Третья заявка остаётся доступной, приём следующих приостанавливается до
              восстановления доступа.
            </p>
          </article>
          <div className="pf-segments" role="group" aria-label="Режим просмотра">
            {views.map(([file, title], i) => (
              <button key={file} aria-pressed={i === view} onClick={() => show(i)}>
                {title}
              </button>
            ))}
          </div>
          <div className="pf-captions" aria-live="polite">
            {views.map(([file, , description], i) => (
              <p key={file} aria-hidden={i !== view}>
                {description}
              </p>
            ))}
          </div>
          <div className="pf-scenes">
            {views.map(([file, title], i) => (
              <img
                key={file}
                loading="lazy"
                className={i === view ? 'current' : ''}
                src={'/interiors/preview-' + file + '.webp'}
                alt={i === view ? 'Редактор Forma. ' + title : ''}
              />
            ))}
          </div>
        </section>
        <section id="pricing" tabIndex={-1} className="pf-price">
          <div>
            <h2>Тариф Forma</h2>
            <Plan policy={info.policy} />
            {info.local && <small>Локальная проверка. Цена и оплата тестовые.</small>}
            <a className="pf-btn pf-primary" href="/app?register=1">
              Начать бесплатно
            </a>
          </div>
        </section>
      </main>
      <footer>
        <Brand />
        <a href="/data">Запрос по данным покупателя</a>
      </footer>
    </div>
  )
}
