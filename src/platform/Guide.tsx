import { instructions, channels } from './Channels'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, GraduationCap } from 'lucide-react'
import { createPortal } from 'react-dom'
import { money, type Dash, type Info } from './api'
import { applications, Modal } from './common'
import './guide.css'

export type Step = [target: string, title: string, text: string, scene?: ReactNode]

function rate({ policy, local }: Info) {
  const price = money(policy.price) + (policy.price ? ' в месяц' : '')
  return local ? `Тестовый тариф · ${price}. Реальных списаний нет.` : price + '.'
}

export function BusinessGuide({ info }: { info: Info }) {
  const { quota } = info.policy
  return (
    <Guide
      name="business"
      detailed={[
        [
          '.pf-intro h1',
          'Что получает компания',
          'Готовый сайт, блок для вашей страницы или ссылка на конфигуратор. Цены и товары общие, все заявки приходят в один кабинет.',
        ],
        [
          '.pf-intro .pf-demo',
          'Попробуйте без регистрации',
          'Откройте демо, выберите отделку и нажмите «Рассчитать в 3D». В комнате можно поменять размеры шкафа и проверить, как он встанет у стены.',
        ],
        [
          '#features .pf-segments',
          'Что получит менеджер',
          'Покупатель выбирает мебель и видит предварительную смету. Когда он подтвердит телефон и отправит проект, менеджер увидит комплектацию и контакт в кабинете.',
        ],
        [
          '#pricing .pf-plan b',
          'Как работает пробный период',
          `${quota} ${applications(quota)} бесплатно. Повторные обращения с одного подтверждённого номера не расходуют лимит. Карта не нужна, ограничения по дням нет.`,
        ],
        [
          '#pricing .pf-plan strong',
          'Что будет после теста',
          `Новые заявки перестанут поступать, но прежние останутся в кабинете. Чтобы продолжить приём, выберите подписку. ${rate(info)}`,
        ],
        [
          '.pf-intro .pf-primary',
          'Как начать',
          'Нажмите «Создать витрину». Для регистрации нужны почта и пароль. Адрес сайта и ссылку на 3D вы получите в Forma. Свой домен можно подключить позже.',
        ],
      ]}
      auto={!location.hash}
      steps={[
        [
          '.pf-intro h1',
          'Ваша мебель в комнате покупателя',
          'Вы задаёте ассортимент и цены. Покупатель расставляет мебель в 3D, видит смету и отправляет проект с телефоном в ваш кабинет.',
        ],
        [
          '.pf-intro .pf-demo',
          'Посмотрите глазами покупателя',
          'В демо можно поменять отделку шкафа и добавить его в комнату. Заявки приходят только с опубликованной витрины компании.',
        ],
        [
          '#pricing .pf-plan b',
          'Когда понадобится подписка',
          `${quota} ${applications(quota)} бесплатно без карты и ограничения по времени. С каждого подтверждённого номера учитываем первую заявку. Затем приём новых заявок приостановится до оплаты. ${rate(info)}`,
        ],
        [
          '.pf-intro .pf-primary',
          'Создайте свою витрину',
          'Начните с почты и пароля. Затем укажите название и адрес компании. До публикации покупатели не увидят черновик. Если у вас уже есть аккаунт, выберите «Войти в кабинет».',
        ],
      ]}
    />
  )
}

export function RegistrationGuide({ info }: { info: Info }) {
  return (
    <Guide
      name="register"
      detailed={[
        [
          '.pf-access .pf-terms',
          'Условия сервиса',
          'Нажмите на тариф, чтобы посмотреть, что входит в подписку и как считаются заявки. При регистрации деньги не списываются.',
        ],
        [
          '.pf-access input[type=email]',
          'Почта для входа',
          info.local
            ? 'Используйте вымышленный адрес, например studio@example.test. Для локальной проверки письма остаются на компьютере.'
            : 'Укажите рабочий адрес. На него придут код подтверждения и письма для восстановления доступа.',
        ],
        [
          '.pf-access input[autocomplete=new-password]',
          'Пароль',
          'Придумайте пароль от 12 символов. Значок справа позволяет проверить, что вы ввели. Для приглашения сотрудников у каждого будет свой вход.',
        ],
        [
          '.pf-access .pf-legal',
          'Проверьте документы',
          'Откройте политику обработки данных и согласие. Если вы согласны с документами и условиями, отметьте оба пункта и нажмите «Зарегистрироваться».',
        ],
      ]}
      steps={[
        [
          '.pf-access input[type=email]',
          'Создайте аккаунт владельца',
          (info.local
            ? 'Для проверки возьмите вымышленную почту, например studio@example.test. '
            : 'Укажите почту, к которой у вас есть доступ. ') +
            'Придумайте пароль от 12 символов. Перед публикацией потребуется подтвердить почту и телефон.',
        ],
        [
          '.pf-access .pf-legal',
          'Ознакомьтесь с условиями',
          'Откройте условия тарифа под заголовком и документы под полями. Если согласны, отметьте оба пункта и нажмите «Зарегистрироваться». Карта не нужна.',
        ],
      ]}
    />
  )
}

export function CompanyGuide({ auto }: { auto: boolean }) {
  return (
    <Guide
      name="company"
      detailed={[
        [
          '.pf-new-company input[aria-label="Название компании"]',
          'Название для покупателей',
          'Напишите, как называется ваша мастерская. Это название появится в шапке сайта. Его можно изменить в кабинете.',
        ],
        [
          '#company-slug',
          'Выберите короткий адрес',
          'Используйте от 3 до 40 букв латиницы, цифр и дефисов, например mebel-ast. Если имя занято, добавьте название города.',
        ],
        [
          '.pf-new-company .pf-channels button[aria-pressed=true]',
          'Выберите, с чего начать',
          'Для своего сайта выберите 3D-виджет или кнопку. Для продаж в чате подойдёт ссылка. Позже можно добавить другие способы в разделе «Подключение».',
        ],
        [
          '.pf-address-sample',
          'Где будет ваш конфигуратор',
          'Адрес с окончанием /edit откроет ваш конфигуратор. Если включить готовый сайт, он появится по адресу без /edit. Домен покупать не нужно.',
        ],
        [
          '.pf-new-company .pf-primary',
          'Сохраните настройки',
          'Прочтите условия и подтвердите их, если согласны. После сохранения у вас появится черновик сайта. Публикацию нужно подтвердить отдельно.',
        ],
      ]}
      auto={auto}
      steps={[
        [
          '#company-slug',
          'Выберите адрес витрины',
          'Напишите название компании и короткий адрес латиницей, например master-test. Под полем появится ссылка для покупателей. Она заработает после публикации.',
        ],
        [
          '.pf-new-company .pf-primary',
          'Сохраните черновик',
          'Проверьте условия пробного периода и подтвердите их, если согласны. После сохранения откроется кабинет. Там вы добавите контакты, товары и цены.',
        ],
      ]}
    />
  )
}

export function OfficeGuide({
  data,
  info,
  auto,
  detailed,
}: {
  detailed: Step[]
  data: Dash
  info: Info
  auto: boolean
}) {
  const { role, policy } = data
  const launch = data.draft?.launch || 'site'
  const owner = role === 'owner'
  const steps: Step[] = [
    [
      'account',
      'Подтвердите контакты',
      'В «Моём аккаунте» запросите и введите коды для почты и телефона.' +
        (info.local
          ? ' Здесь письма и SMS остаются на компьютере. После каждого запроса выполните в папке проекта npm.cmd run forma -- inbox.'
          : ''),
    ],
  ]
  if (role !== 'manager') {
    steps.push(
      [
        'setup',
        'Заполните витрину',
        'В разделе «Компания» укажите рабочие контакты и получателя заявок. В «Доставке» добавьте зону обслуживания, в «Формах» заполните согласие и политику конфиденциальности.',
      ],
      [
        'catalog',
        'Добавьте первый товар',
        'Нажмите «Создать товар». Выберите модель, размеры и отделку. Укажите цену, нажмите «Проверить цену», затем «Сделать доступным».',
      ],
      [
        owner ? 'domains' : 'site',
        owner ? 'Подключение · ' + channels[launch][1] : 'Посмотрите, что увидит покупатель',
        owner
          ? instructions[launch]
          : 'Настройте блоки сайта. В предпросмотре проверьте страницу на компьютере, планшете и телефоне.',
      ],
    )
    if (owner)
      steps.push([
        'setup',
        'Откройте конфигуратор для покупателей',
        'На вкладке «Запуск» проверьте данные и нажмите «Опубликовать». В «Подключении» возьмите ссылку, QR-код или код для сайта.' +
          (info.local ? ' Здесь всё работает только на этом компьютере.' : ''),
      ])
    else
      steps.push([
        'media',
        'Подготовьте материалы',
        'В «Медиа и 3D» загрузите фотографии или модели товаров. Когда всё готово, передайте владельцу ссылку на предпросмотр для проверки и публикации.',
      ])
  }
  if (role !== 'editor') {
    steps.push(
      [
        'leads',
        'Как получить первую заявку',
        'На витрине покупатель выбирает мебель, нажимает «Получить точный расчёт», выбирает зону и подтверждает телефон. Заявка появится здесь только после кнопки «Отправить проект».',
      ],
      [
        'leads',
        'Возьмите проект в работу',
        'Откройте карточку заявки. Проверьте телефон, комплектацию и смету, назначьте ответственного и срок следующего действия.',
      ],
    )
    if (owner)
      steps.push([
        'billing',
        'Следите за остатком и оплатой',
        `Здесь видны срок доступа, платежи и автопродление. После бесплатного лимита для новых заявок нужна подписка. Полученные проекты останутся доступны. ${rate({ ...info, policy })}`,
      ])
    else
      steps.push([
        'analytics',
        'Проверьте результат',
        'В «Аналитике» выберите период и сравните источники обращений. Сумма предварительных смет не равна сумме продаж.',
      ])
  }
  return <Guide detailed={detailed} name={role} auto={auto} menu steps={steps} />
}

function Guide({
  name,
  steps: quick,
  detailed,
  auto = true,
  menu = false,
}: {
  name: string
  steps: Step[]
  detailed: Step[]
  auto?: boolean
  menu?: boolean
}) {
  const storage = 'forma:business-guide:v2:' + name
  const follow = name === 'register' || name === 'company'
  const preference = 'forma:intro-mode'
  const [long, choose] = useState<boolean | null>(() => {
    try {
      const saved = follow && sessionStorage.getItem(preference)
      if (saved === 'quick' || saved === 'detailed') return saved === 'detailed'
    } catch {}
    return null
  })
  const steps = long ? detailed : quick
  const [index, move] = useState(() => {
    try {
      return auto && !localStorage.getItem(storage) ? 0 : -1
    } catch {
      return auto ? 0 : -1
    }
  })
  const open = index >= 0 && long !== null
  const ref = useRef<HTMLDialogElement>(null)
  const [target, title, text, scene] = steps[index] || []
  const inMenu = menu && !scene
  const selector = inMenu ? `.pf-side nav [data-section="${target}"]` : target
  function dismiss() {
    try {
      if (!menu && long !== null) sessionStorage.setItem(preference, long ? 'detailed' : 'quick')
      localStorage.setItem(storage, '1')
    } catch {
      // The guide remains usable without storage.
    }
    choose(null)
    move(-1)
  }
  useLayoutEffect(() => {
    if (!open) return
    const dialog = ref.current!
    const y = window.scrollY
    const nav = document.querySelector('.pf-side nav')
    const top = nav?.scrollTop
    dialog.showModal()
    return () => {
      dialog.close()
      window.scrollTo({ top: y, behavior: 'instant' })
      if (nav && top !== undefined) nav.scrollTop = top
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    const dialog = ref.current!
    const lesson = dialog.querySelector<HTMLElement>('.pf-lesson')
    const find = () => (lesson || document).querySelector<HTMLElement>(selector)
    const card = dialog.querySelector<HTMLElement>('.pf-tip')!
    const ring = dialog.querySelector<HTMLElement>('.pf-ring')!
    card.scrollTop = 0
    function place() {
      const element = find()
      if (!element || !element.clientWidth) {
        ring.hidden = true
        card.style.cssText = 'top:50%;left:50%;transform:translate(-50%,-50%);max-height:90%'
        return
      }
      card.style.transform = ''
      ring.hidden = false
      element.scrollIntoView({ block: 'center', behavior: 'instant' })
      let r = element.getBoundingClientRect()
      const { clientWidth: w, clientHeight: h } = dialog
      const side = r.right + 24 + card.offsetWidth < w || r.left > card.offsetWidth + 24
      if (!inMenu && !side && Math.max(h - r.bottom, r.top) < card.scrollHeight + 30) {
        if (lesson) lesson.scrollTop += r.top - 14
        else window.scrollBy({ top: r.top - 14, behavior: 'instant' })
        r = element.getBoundingClientRect()
      }
      const below = h - r.bottom >= r.top
      const space = side ? h - 24 : (below ? h - r.bottom : r.top) - 30
      card.style.maxHeight = Math.max(110, space) + 'px'
      const x = side
        ? r.right + 24 + card.offsetWidth < w
          ? r.right + 20
          : r.left - card.offsetWidth - 20
        : (w - card.offsetWidth) / 2
      const y = side
        ? r.top + (r.height - card.offsetHeight) / 2
        : below
          ? r.bottom + 18
          : r.top - card.offsetHeight - 18
      card.style.left = x + 'px'
      card.style.top = Math.max(10, Math.min(y, h - card.offsetHeight - 10)) + 'px'
      Object.assign(ring.style, {
        left: r.left - 4 + 'px',
        top: r.top - 4 + 'px',
        width: r.width + 8 + 'px',
        height: r.height + 8 + 'px',
      })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(dialog)
    const element = find()
    if (element) observer.observe(element)
    if (lesson) observer.observe(lesson.firstElementChild!)
    observer.observe(card)
    return () => observer.disconnect()
  }, [open, selector, index, inMenu])
  const last = index === steps.length - 1
  return (
    <>
      <button
        type="button"
        className="pf-learn"
        aria-label="Обучение"
        title="Обучение"
        onClick={() => {
          choose(null)
          move(0)
        }}
      >
        <GraduationCap />
        <span>Обучение</span>
      </button>
      {index >= 0 &&
        long === null &&
        createPortal(
          <div className="pf" style={{ display: 'contents' }}>
            <Modal title="Пройти обучение?" close={dismiss}>
              <div className="pf-stack pf-choose-guide">
                <p>Можно вернуться к подсказкам в любой момент по кнопке «Обучение».</p>
                <button onClick={() => choose(false)} aria-label="Быстрое обучение">
                  <strong>Быстрое обучение</strong>
                  <small>
                    {quick.length} {quick.length < 5 ? 'шага' : 'шагов'} ·{' '}
                    {menu ? 'Где искать основные разделы' : 'Короткий обзор страницы'}
                  </small>
                  <ArrowRight />
                </button>
                <button onClick={() => choose(true)} aria-label="Подробное обучение">
                  <strong>Подробное обучение</strong>
                  <small>
                    {detailed.length} {detailed.length < 5 ? 'шага' : 'шагов'} ·{' '}
                    {menu
                      ? 'Примеры на экранах кабинета без изменения ваших данных'
                      : 'Что заполнить и как начать работу'}
                  </small>
                  <ArrowRight />
                </button>
                <button className="pf-link" onClick={dismiss}>
                  Пропустить
                </button>
              </div>
            </Modal>
          </div>,
          document.body,
        )}
      {open &&
        createPortal(
          <div className="pf" style={{ display: 'contents' }}>
            <dialog
              className="pf-guide"
              data-menu={inMenu}
              ref={ref}
              aria-label="Обучение"
              aria-describedby="pf-step"
              onCancel={dismiss}
              onKeyDown={(e) => {
                if (e.target instanceof HTMLSelectElement) return
                if (e.key === 'ArrowRight' && !last) move(index + 1)
                if (e.key === 'ArrowLeft' && index) move(index - 1)
              }}
            >
              {scene && (
                <div className="pf-lesson" aria-hidden="true" inert>
                  <div>{scene}</div>
                </div>
              )}
              <div className="pf-ring" />
              <section className="pf-tip">
                <header>
                  <strong>
                    Шаг {index + 1} из {steps.length}
                  </strong>
                  <button type="button" className="pf-link" onClick={dismiss}>
                    Пропустить
                  </button>
                </header>
                <progress value={index + 1} max={steps.length} aria-label="Ход обучения" />
                {long && menu && (
                  <select
                    aria-label="Перейти к шагу"
                    value=""
                    onChange={(e) => move(Number(e.target.value))}
                  >
                    <option value="" disabled>
                      Перейти к другому шагу
                    </option>
                    {steps.map((step, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {step[1]}
                      </option>
                    ))}
                  </select>
                )}
                <article id="pf-step" aria-live="polite" aria-atomic="true">
                  <h2>{title}</h2>
                  <p>{text}</p>
                </article>
                <section className="pf-row between">
                  <button type="button" disabled={!index} onClick={() => move(index - 1)}>
                    Назад
                  </button>
                  <button
                    type="button"
                    className="pf-primary"
                    onClick={() => (last ? dismiss() : move(index + 1))}
                  >
                    {last ? 'Готово' : 'Далее'} <ArrowRight />
                  </button>
                </section>
              </section>
            </dialog>
          </div>,
          document.body,
        )}
    </>
  )
}
