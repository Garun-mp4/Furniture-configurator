import { Temporal } from '@js-temporal/polyfill'

// The API uses inclusive millisecond timestamps. A local day can be shorter or longer than 24h.
export function period(from: string, to: string, zone: string) {
  const invalid = { error: 'Проверьте даты. Укажите полный день, месяц и год.', first: 0, last: -1 }
  if ([from, to].some((v) => v && !/^\d{4}-\d{2}-\d{2}$/.test(v))) return invalid
  if (from && to && from > to)
    return { ...invalid, error: 'Начальная дата позже конечной. Исправьте одну из дат.' }
  try {
    const first = from ? Temporal.PlainDate.from(from).toZonedDateTime(zone).epochMilliseconds : 0
    const last = to
      ? Temporal.PlainDate.from(to).add({ days: 1 }).toZonedDateTime(zone).epochMilliseconds - 1
      : Infinity
    if (first < 0 || last < 0) return { ...invalid, error: 'Выберите период начиная с 1970 года.' }
    return { first, last, error: '' }
  } catch {
    return invalid
  }
}
