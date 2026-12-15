import { useId, useMemo, useState } from 'react'
import { Field } from './common'
import { period } from './period'

export function usePeriod(zone: string, from: string, to: string) {
  const id = useId()
  const [partial, mark] = useState({ from: false, to: false })
  const range = useMemo(() => period(from, to, zone), [from, to, zone])
  const error = partial.from || partial.to ? 'Введите дату полностью.' : range.error
  const props = (key: 'from' | 'to') => ({
    'aria-invalid': !!error,
    'aria-describedby': error ? id : undefined,
    onInput: (e: React.FormEvent<HTMLInputElement>) => {
      const incomplete = e.currentTarget.validity.badInput
      mark((old) => ({ ...old, [key]: incomplete }))
    },
  })
  return {
    ...range,
    error,
    fields: (start: (v: string) => void, end: (v: string) => void, label = 'С даты') => (
      <>
        <Field label={label} type="date" value={from} on={start} {...props('from')} />
        <Field label="По дату" type="date" value={to} on={end} {...props('to')} />
      </>
    ),
    message: error && (
      <div role="alert" className="pf-alert bad" id={id}>
        {error}
      </div>
    ),
  }
}
