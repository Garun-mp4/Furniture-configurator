import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, GraduationCap } from 'lucide-react'
import { createPortal } from 'react-dom'
import { money, type Dash, type Info } from './api'
import { applications } from './common'
import './guide.css'

type Step = [target: string, title: string, text: string]

function rate({ policy, local }: Info) {
  const price = money(policy.price) + (policy.price ? ' в месяц' : '')
  return local ? `Тестовый тариф · ${price}. Реальных списаний нет.` : price + '.'
}

export function BusinessGuide({ info }: { info: Info }) {
  const { quota } = info.policy
  return (
    <Guide
      name="business"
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

export function OfficeGuide({ data, info, auto }: { data: Dash; info: Info; auto: boolean }) {
  const { role, policy } = data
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
        'site',
        'Посмотрите, что увидит покупатель',
        'Здесь можно изменить оформление и наполнение сайта. Вернитесь в «Настройку витрины» → «К проверке» и откройте предпросмотр. Из него заявки в кабинет не поступают.',
      ],
    )
    if (owner)
      steps.push([
        'setup',
        'Откройте сайт для покупателей',
        'На вкладке «Запуск» нажмите «Проверить ещё раз», исправьте ошибки и выберите «Опубликовать». Нажмите «Перейти на сайт», чтобы открыть витрину.' +
          (info.local ? ' Сейчас она доступна только на этом компьютере.' : ''),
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
  return <Guide name={role} auto={auto} menu steps={steps} />
}

function Guide({
  name,
  steps,
  auto = true,
  menu = false,
}: {
  name: string
  steps: Step[]
  auto?: boolean
  menu?: boolean
}) {
  const storage = 'forma:business-guide:v1:' + name
  const [index, move] = useState(() => {
    try {
      return auto && !localStorage.getItem(storage) ? 0 : -1
    } catch {
      return auto ? 0 : -1
    }
  })
  const open = index >= 0
  const ref = useRef<HTMLDialogElement>(null)
  const [target, title, text] = steps[index] || []
  const selector = menu ? `.pf-side nav [data-section="${target}"]` : target
  function dismiss() {
    try {
      localStorage.setItem(storage, '1')
    } catch {
      // The guide remains usable without storage.
    }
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
    const element = document.querySelector<HTMLElement>(selector)
    const card = dialog.querySelector<HTMLElement>('.pf-tip')!
    const ring = dialog.querySelector<HTMLElement>('.pf-ring')!
    card.scrollTop = 0
    function place() {
      if (!element) return
      element.scrollIntoView({ block: 'center', behavior: 'instant' })
      let r = element.getBoundingClientRect()
      const { clientWidth: w, clientHeight: h } = dialog
      const side = r.right + 24 + card.offsetWidth < w || r.left > card.offsetWidth + 24
      if (!menu && !side && Math.max(h - r.bottom, r.top) < card.scrollHeight + 30) {
        window.scrollBy({ top: r.top - 14, behavior: 'instant' })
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
    if (element) observer.observe(element)
    observer.observe(card)
    return () => observer.disconnect()
  }, [open, selector, index, menu])
  const last = index === steps.length - 1
  return (
    <>
      <button
        type="button"
        className="pf-learn"
        aria-label="Обучение"
        title="Обучение"
        onClick={() => move(0)}
      >
        <GraduationCap />
        <span>Обучение</span>
      </button>
      {open &&
        createPortal(
          <div className="pf" style={{ display: 'contents' }}>
            <dialog
              className="pf-guide"
              ref={ref}
              aria-label="Обучение"
              aria-describedby="pf-step"
              onCancel={dismiss}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' && !last) move(index + 1)
                if (e.key === 'ArrowLeft' && index) move(index - 1)
              }}
            >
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
