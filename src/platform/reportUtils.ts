export function csv(rows: (string | number | null | undefined)[][]) {
  function cell(v: string | number | null | undefined) {
    const text = String(v ?? '').replace(/[\r\n\t\0]/g, ' ')
    const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n')
}
export function localTime(n: number, zone: string) {
  const d = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  return d.format(n).replace(' ', 'T')
}
export function utcTime(value: string, zone: string) {
  const guess = Date.parse(value + 'Z')
  const delta = Date.parse(localTime(guess, zone) + 'Z') - guess
  return guess - delta
}
export const sources = {
  direct: 'Прямой вход',
  site: 'Сайт компании',
  link: 'Прямая ссылка',
  button: 'Кнопка товара',
  iframe: 'Редактор в iframe',
  qr: 'QR-код',
  salon: 'Салон',
  advert: 'Реклама',
  manager: 'Ссылка менеджера',
  widget: 'Виджет',
  search: 'Поиск',
  social: 'Соцсети',
}
export const devices = { mobile: 'Телефон', tablet: 'Планшет', desktop: 'Компьютер' }
export const stages = {
  new: 'Новая',
  contact: 'В работе',
  estimate: 'Расчёт',
  measure: 'Замер',
  contract: 'Договор',
  paid: 'Оплата',
  declined: 'Отказ',
}
export const disputes = {
  duplicate: 'Дубликат',
  spam: 'Спам',
  zone: 'Ошибка региона',
  technical: 'Техническая ошибка',
}
export const labels = {
  visit: 'Показы сайта или виджета',
  interact: 'Взаимодействия с 3D-моделью',
  editor: 'Открытия редактора',
  add: 'Добавления',
  quote: 'Просмотры сметы',
  save: 'Сохранения',
  form: 'Начало формы',
  verified: 'Подтверждения номера',
  accepted: 'Принятые обращения',
  counted: 'Зачёты',
  duplicate: 'Повторные версии',
  refused: 'Отказы',
}
export const rejection = {
  closed: 'Приём закрыт',
  region: 'Зона недоступна',
  changed: 'Изменение условий',
  limit: 'Лимит отправки',
  provider: 'Ошибка провайдера',
}
export const jobs = {
  queued: 'В очереди',
  running: 'Выполняется',
  failed: 'Ошибка',
  done: 'Завершено',
  skipped: 'Пропущено',
}
