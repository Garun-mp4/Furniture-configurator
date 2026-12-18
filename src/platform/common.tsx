import { Skeleton } from './Skeleton'
import {
  useLayoutEffect,
  useEffect,
  useState,
  useId,
  useRef,
  type ReactNode,
  type FormEvent,
  type InputHTMLAttributes,
} from 'react'
import {
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Eye,
  EyeOff,
  Search,
  Menu,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import { message, money, type Policy } from './api'
export function Sidebar({ children }: { children: ReactNode }) {
  const key = 'forma:sidebar:compact'
  const [compact, fold] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  const title = compact ? 'Развернуть меню' : 'Свернуть меню'
  const [tip, hint] = useState<{ label: string; top: number }>()
  function describe(el: EventTarget) {
    const button = (el as HTMLElement).closest('button[aria-label]')
    if (!compact || !button || button.classList.contains('pf-fold')) return hint(undefined)
    const rect = button.getBoundingClientRect()
    hint({ label: button.getAttribute('aria-label')!, top: rect.top + rect.height / 2 })
  }
  return (
    <aside
      className="pf-side"
      data-compact={compact}
      onPointerOver={(e) => describe(e.target)}
      onFocus={(e) => describe(e.target)}
      onPointerLeave={() => hint(undefined)}
      onBlur={() => hint(undefined)}
      onScrollCapture={() => hint(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hint(undefined)
      }}
    >
      <div className="pf-side-head">
        <Brand />
        <button
          className="pf-fold"
          aria-label={title}
          aria-expanded={!compact}
          title={title}
          onClick={() => {
            fold(!compact)
            hint(undefined)
            try {
              localStorage.setItem(key, compact ? '0' : '1')
            } catch {}
          }}
        >
          {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </div>
      {children}
      {compact && tip && (
        <span aria-hidden="true" className="pf-side-tip" style={{ top: tip.top }}>
          {tip.label}
        </span>
      )}
    </aside>
  )
}
export function SectionNav({
  active,
  label,
  children,
}: {
  active: string
  label: string
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const item = ref.current!.querySelector<HTMLElement>('[aria-current=page]')
    if (!item) return
    document.title = item.textContent + ' — Forma'
    const nav = ref.current!
    function reveal() {
      const bounds = nav.getBoundingClientRect()
      const target = item!.getBoundingClientRect()
      if (target.top < bounds.top || target.bottom > bounds.bottom)
        nav.scrollTop += target.top - bounds.top
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [active])
  return (
    <div className="pf-sections">
      <button
        className="pf-all"
        aria-label="Все разделы"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Menu />
        <span>Разделы</span>
      </button>
      <nav ref={ref} aria-label={label}>
        {children}
      </nav>
      {open && (
        <Modal title={label} close={() => setOpen(false)}>
          <div
            className="pf-menu"
            onClick={(e) => {
              if ((e.target as Element).closest('button')) setOpen(false)
            }}
          >
            {children}
          </div>
        </Modal>
      )}
    </div>
  )
}
export function Brand() {
  return (
    <a className="pf-logo" href="/business">
      <img width={32} height={32} src="/mark.svg" alt="" />
      Forma
    </a>
  )
}
export function Feedback({ error, notice, busy }: { error?: string; notice?: string; busy?: boolean }) {
  if (error)
    return (
      <div role="alert" className="pf-alert bad">
        <AlertCircle />
        {error}
      </div>
    )
  if (notice)
    return (
      <div role="status" className="pf-alert good">
        <CheckCircle2 />
        {notice}
      </div>
    )
  return busy ? <div className="pf-progress" role="status" aria-label="Сохраняем" /> : null
}
export function Loading({
  error,
  retry,
  full,
  view,
}: {
  error?: unknown
  retry?: () => void
  full?: boolean
  view?: string
}) {
  if (!error) return <Skeleton full={full} view={view} />
  return (
    <div className="pf-center">
      <Feedback error={message(error)} />
      {retry && <button onClick={retry}>Повторить</button>}
    </div>
  )
}
function issue(input: HTMLInputElement, patternHint?: string) {
  const v = input.validity
  if (v.valid) return ''
  if (v.badInput && input.type === 'datetime-local') return 'Введите дату и время полностью'
  if (v.badInput && input.type === 'date') return 'Введите дату полностью'
  if (v.valueMissing) return 'Заполните поле'
  if (v.typeMismatch && input.type === 'email') return 'Проверьте адрес почты, например name@example.com'
  if (v.typeMismatch && input.type === 'url') return 'Укажите ссылку целиком, включая https://'
  if (v.tooShort) return 'Нужно не меньше ' + input.minLength + ' символов'
  if (v.rangeUnderflow) return 'Минимальное значение — ' + input.min
  if (v.rangeOverflow) return 'Максимальное значение — ' + input.max
  if (v.stepMismatch && input.type === 'number' && (!input.step || input.step === '1'))
    return 'Введите целое число'
  if (v.patternMismatch && patternHint) return patternHint
  if (v.patternMismatch && input.autocomplete === 'one-time-code') return 'Введите шесть цифр'
  return input.validationMessage
}
export function Field({
  label,
  labelAbove,
  value,
  on,
  help,
  patternHint,
  ...props
}: {
  label: string
  labelAbove?: boolean
  value: string | number
  on: (v: string) => void
  help?: string
  patternHint?: string
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const [problem, report] = useState<{ value: string; message: string }>()
  // A number cannot represent the empty string while a user replaces a value.
  // Keep the last number in the model. Optional inputs use a string and handle '' themselves.
  const [cleared, setCleared] = useState<number>()
  const empty = props.type === 'number' && typeof value === 'number' && cleared === value
  const display = empty ? '' : value
  const error = !props.disabled && problem?.value === String(display) ? problem.message : ''
  const invalid = !!error || props['aria-invalid']
  const password = props.type === 'password'
  const caption = <label htmlFor={props.id || id}>{label}</label>
  return (
    <div className="pf-field pf-entry" data-error={invalid}>
      {labelAbove && caption}
      <div
        className="pf-input pf-surface"
        data-resting={
          !labelAbove &&
          label.length <= 16 &&
          value === '' &&
          !props.placeholder &&
          ['text', 'email', 'tel', 'password', 'url', 'search'].includes(props.type || 'text')
        }
      >
        {!labelAbove && caption}
        {props.type === 'search' && <Search aria-hidden />}
        <input
          id={id}
          {...props}
          aria-label={label}
          aria-describedby={
            [help && id + '-hint', error && id + '-error', props['aria-describedby']]
              .filter(Boolean)
              .join(' ') || undefined
          }
          aria-invalid={invalid}
          value={display}
          onInvalid={(e) => {
            props.onInvalid?.(e)
            report({ value: e.currentTarget.value, message: issue(e.currentTarget, patternHint) })
          }}
          onBlur={(e) => {
            props.onBlur?.(e)
            const input = e.currentTarget
            if (empty && !props.required) {
              setCleared(undefined)
              return
            }
            if (empty || input.value || input.validity.badInput)
              report({ value: input.value, message: issue(input, patternHint) })
          }}
          onChange={(e) => {
            if (problem) report(undefined)
            if (props.type === 'number' && typeof value === 'number') {
              if (e.target.value === '') {
                setCleared(value)
                return
              }
              setCleared(undefined)
            }
            on(e.target.value)
          }}
          type={password && visible ? 'text' : props.type}
        />
        {password && (
          <button
            type="button"
            className="pf-reveal"
            aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        )}
      </div>
      {error && (
        <small className="pf-field-error" role="alert" id={id + '-error'}>
          {error}
        </small>
      )}
      {help && <small id={id + '-hint'}>{help}</small>}
    </div>
  )
}
export function Text({
  label,
  value,
  on,
  rows = 3,
  maxLength = 5000,
  help,
  required,
  minLength,
}: {
  label: string
  value: string
  on: (v: string) => void
  rows?: number
  maxLength?: number
  help?: string
  required?: boolean
  minLength?: number
}) {
  const id = useId()
  return (
    <div className="pf-field pf-entry">
      <label className="pf-surface">
        <span>{label}</span>
        <textarea
          aria-describedby={help ? id : undefined}
          aria-label={label}
          rows={rows}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          value={value}
          onChange={(e) => on(e.target.value)}
        />
      </label>
      {help && <small id={id}>{help}</small>}
      {value.length >= maxLength * 0.85 && (
        <small className="pf-remaining">
          {value.length} / {maxLength}
        </small>
      )}
    </div>
  )
}
export function Select<T extends string>({
  label,
  value,
  on,
  options,
  disabled,
}: {
  label: string
  value: T
  on: (v: T) => void
  options: Record<T, string>
  disabled?: boolean
}) {
  return (
    <div className="pf-field pf-entry">
      <label className="pf-surface">
        <span>{label}</span>
        <select
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={(e) => on(e.target.value as T)}
        >
          {Object.entries<string>(options).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
export function Check({
  children,
  checked,
  on,
  required,
  disabled,
}: {
  children: ReactNode
  checked: boolean
  on: (v: boolean) => void
  required?: boolean
  disabled?: boolean
}) {
  return (
    <label className="pf-check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        required={required}
        onChange={(e) => on(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close while the dialog is still attached so the browser restores focus.
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'pf-modal' + (wide ? ' pf-wide' : '')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
    >
      <div className="pf-row between">
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
const plural = new Intl.PluralRules('ru')
export function applications(n: number) {
  const form = plural.select(n)
  return form === 'one' ? 'заявка' : form === 'few' ? 'заявки' : 'заявок'
}
export function Plan({
  policy: p,
  short = false,
  expanded = false,
}: {
  policy: Policy
  short?: boolean
  expanded?: boolean
}) {
  return (
    <div className="pf-plan">
      <b>
        {p.quota} {applications(p.quota)} бесплатно, без карты и срока
      </b>
      <p>
        Для каждого подтверждённого номера засчитываем только первую заявку с проектом. Повторные заявки
        не расходуют лимит. Когда он закончится, приём новых заявок остановится. Автоматических списаний
        нет.
      </p>
      <strong>
        {money(p.price)}
        {p.price ? ' в месяц' : ''}
      </strong>
      {!short && (
        <details open={expanded}>
          <summary>Что входит и как работает тест</summary>
          <p>{p.features}</p>
          <p>
            Заявка означает просьбу рассчитать проект. Она не подтверждает продажу, выручку или место
            жительства. Отмена сделки не возвращает место. Срок для спора составляет {p.disputeHours} ч.
          </p>
          <p>
            Одна витрина на компанию. У филиалов и подключений общий остаток. Хранилище до {p.storageMb}{' '}
            МБ, обработка до {p.modelsPerDay} моделей и {p.smsPerDay} SMS за сутки.
          </p>
          <p>
            После окончания доступа остаются просмотр, ограниченная примерка, контакты, экспорт и
            полученные проекты. Публикация новых моделей и передача новых проектов приостановятся. При
            оплате тест завершится без автоматического восстановления.
          </p>
          <p>Индивидуальный дизайн и моделирование заказывают отдельно. Условия версии {p.id}</p>
          <div className="pf-prose">{p.terms}</div>
        </details>
      )}
    </div>
  )
}
export function External({
  href,
  children,
  className = 'pf-btn',
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight />
    </a>
  )
}
export const submit = (fn: () => unknown) => (e: FormEvent) => {
  e.preventDefault()
  fn()
}
export function Metric({
  name,
  value,
  hint,
  alert,
  click,
}: {
  name: string
  value: ReactNode
  alert?: boolean
  hint?: ReactNode
  click?: () => void
}) {
  const content = (
    <>
      <small>{name}</small>
      <strong>{value}</strong>
      {hint && <span>{hint}</span>}
    </>
  )
  return click ? (
    <button className="pf-metric" data-alert={alert} onClick={click}>
      {content}
    </button>
  ) : (
    <div className="pf-metric" data-alert={alert}>
      {content}
    </div>
  )
}
