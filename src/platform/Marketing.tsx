import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Brand, External, Plan } from './common'
import type { Info } from './api'
import './welcome.css'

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
  const [finish, choose] = useState(0)
  const [view, show] = useState(0)
  return (
    <div className="pf-marketing">
      <header className="pf-global">
        <nav aria-label="Основное меню">
          <Brand />
          <div>
            <a href="#features">Возможности</a>
            <a href="#pricing">Тариф</a>
          </div>
          <a href="/app">
            Войти в кабинет <ChevronRight />
          </a>
        </nav>
      </header>
      <main>
        <section className="pf-cover">
          <div className="pf-scenes">
            {finishes.map(([file], i) => (
              <img
                key={file}
                alt=""
                fetchPriority={i === 0 ? 'high' : 'low'}
                className={finish === i ? 'current' : ''}
                src={'/interiors/forma-' + file + '.webp'}
              />
            ))}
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
              <span aria-live="polite">{finishes[finish][1]}</span>
              {finishes.map(([file, label, color], i) => (
                <button
                  key={file}
                  aria-pressed={i === finish}
                  aria-label={label}
                  title={label}
                  onClick={() => choose(i)}
                >
                  <span style={{ backgroundColor: color }} />
                </button>
              ))}
            </div>
          </div>
        </section>
        <section id="features" className="pf-tour">
          <h2>От каталога до готового проекта</h2>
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
        <section id="pricing" className="pf-price">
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
