import { useEffect, useRef, type ReactNode, type FormEvent, type InputHTMLAttributes } from 'react'
import { X, ArrowUpRight, CheckCircle2, AlertCircle } from 'lucide-react'
import { message, money, type Policy } from './api'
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
export function Loading({ error, retry }: { error?: unknown; retry?: () => void }) {
  return (
    <div className="pf-center">
      {error ? (
        <>
          <Feedback error={message(error)} />
          {retry && <button onClick={retry}>Повторить</button>}
        </>
      ) : (
        <span role="status">Загружаем…</span>
      )}
    </div>
  )
}
export function Field({
  label,
  value,
  on,
  help,
  ...props
}: { label: string; value: string | number; on: (v: string) => void; help?: string } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'value'
>) {
  return (
    <label className="pf-field">
      <span>{label}</span>
      <input aria-label={label} value={value} onChange={(e) => on(e.target.value)} {...props} />
      {help && <small>{help}</small>}
    </label>
  )
}
export function Text({
  label,
  value,
  on,
  rows = 3,
  maxLength = 5000,
  help,
}: {
  label: string
  value: string
  on: (v: string) => void
  rows?: number
  maxLength?: number
  help?: string
}) {
  return (
    <label className="pf-field">
      <span>{label}</span>
      <textarea
        aria-label={label}
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={(e) => on(e.target.value)}
      />
      {help && <small>{help}</small>}
    </label>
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
    <label className="pf-field">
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
  useEffect(() => {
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
        <button aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Plan({ policy: p, short = false }: { policy: Policy; short?: boolean }) {
  return (
    <div className="pf-plan">
      <b>
        {p.quota} {p.quota === 3 ? 'заявки' : 'заявок'} бесплатно, без карты и срока
      </b>
      <p>
        Первые обращения с проектом от разных подтверждённых телефонов входят в тест. Повтор с того же
        номера место не занимает. После последнего места приём остановится. Автоматического списания нет.
      </p>
      <strong>
        {money(p.price)}
        {p.price ? ' в месяц' : ''}
      </strong>
      {!short && (
        <details>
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
  click,
}: {
  name: string
  value: ReactNode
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
    <button className="pf-metric" onClick={click}>
      {content}
    </button>
  ) : (
    <div className="pf-metric">{content}</div>
  )
}
