export const services = { design: 'Индивидуальный сайт', model: 'Моделирование изделия' }
export const orderStates = {
  new: 'Бриф отправлен',
  offered: 'Согласование условий',
  agreed: 'Ожидает оплаты',
  paid: 'Оплачено',
  working: 'В работе',
  review: 'На согласовании',
  changes: 'Запрошены изменения',
  approved: 'Согласовано в черновике',
  done: 'Опубликовано',
  rejected: 'Отклонено',
  cancelled: 'Отменено',
  refunded: 'Платёж возвращён',
}
export type Service = keyof typeof services
export type OrderState = keyof typeof orderStates
export type ServiceEvent = {
  created: number
  status: OrderState
  actor: 'business' | 'operator' | 'system'
  message: string
  price: number | null
  due: number | null
  version: number | null
}
export type ServiceFile = { id: string; name: string; kind: string }
export type Order = {
  id: string
  company: string
  type: Service
  brief: string
  files: ServiceFile[]
  status: OrderState
  created: number
  updated: number
  price: number | null
  due: number | null
  feedback: string
  approved: number | null
  seq: number
  publication: number | null
  version?: number
  url?: string
  expires?: number
  history: ServiceEvent[]
  base: number | null
  product: string | null
}
export const ongoing = (state: OrderState) => ['paid', 'working', 'changes'].includes(state)
