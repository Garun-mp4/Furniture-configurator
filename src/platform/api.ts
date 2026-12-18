import { useEffect, useState } from 'react'
import type { Draft } from './schema'
import type { Policy, Role } from '../../server/db'
import type { rights } from '../../server/access'

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message)
  }
}
export function message(e: unknown) {
  if (e instanceof Error && e.name === 'TimeoutError')
    return 'Сервер долго не отвечает. Проверьте сеть и повторите.'
  if (e instanceof TypeError && /fetch|network/i.test(e.message))
    return 'Нет связи с сервером. Проверьте сеть и повторите.'
  return e instanceof Error ? e.message : 'Повторите попытку'
}
export async function api<T = Record<string, never>>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch('/api/' + path, {
    method,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    headers: { 'x-forma': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const result = await r.json().catch(() => {
    throw new RequestError('Ответ сервера недоступен. Повторите попытку.', r.ok ? 502 : r.status)
  })
  if (!r.ok || result?.error)
    throw new RequestError(result?.error || 'Запрос не выполнен', r.status, result?.details)
  return result as T
}
export function useQuery<T>(path: string, version = 0) {
  const [state, set] = useState<{ path: string; data?: T; error?: Error; busy: boolean }>({
    path,
    busy: true,
  })
  const [tick, retry] = useState(0)
  useEffect(() => {
    if (!path) return
    const ac = new AbortController()
    set((old) => ({ path, data: path === old.path ? old.data : undefined, busy: true }))
    api<T>(path, undefined, 'GET', ac.signal)
      .then((data) => !ac.signal.aborted && set({ path, data, busy: false }))
      .catch((error) => !ac.signal.aborted && set({ path, error, busy: false }))
    return () => ac.abort()
  }, [path, version, tick])
  return {
    ...(state.path === path ? state : { path, busy: true, data: undefined, error: undefined }),
    refresh: () => retry((v) => v + 1),
  }
}
export type Info = { policy: Policy; local: boolean; origin: string }
export type Profile = {
  user: { id: string; email: string; email_ok: boolean; phone: string }
  sessions: Session[]
  companies: { id: string; name: string; slug: string; role: Role }[]
  invites: { id: string; role: Role; name: string; expires: number }[]
}
export type Session = {
  id: string
  agent: string
  created: number
  last_seen: number
  expires: number
  current: boolean
}
export type Dash = {
  connections?: {
    mail: string
    smtp: boolean
    sms: boolean
    webhook: boolean
    telegram: boolean
    failed: number
    domains: number
  }
  company: {
    id: string
    site: string
    name: string
    slug: string
    revision: number
    review: string
    published: number | null
    pageLive: boolean
    blockLayouts: boolean
    showcaseBlocks: boolean
    inlineEditing: boolean
    timezone: string
    theme: string
    paidUntil: number
    graceUntil: number
    auto: boolean
    accepted: number
    paused: boolean
  }
  role: Role
  policy: Policy
  access: ReturnType<typeof rights>
  errors: { tab: string; message: string }[]
  warnings: { tab: string; message: string }[]
  members: { id: string; email: string; email_ok: number; role: Role; joined: number }[]
  invites: { id: string; email: string; role: Role; expires: number }[]
  usage: {
    bytes: number
    files: number
    models: { count: number; expires: number }
    sms: { count: number; expires: number }
  }
  draft?: Draft
  proposed: Policy | null
  history: { id: number; created: number; source: number | null }[]
  prices: { created: number; changes: string }[]
  notices: {
    id: string
    title: string
    body: string
    link: string
    created: number
    seen: number | null
  }[]
  links: { id: string; kind: string; expires: number; created: number }[]
  quota: { lead: string; created: number; delta: number; reason: string }[]
  stages?: { stage: string; total: number }[]
  counts?: { total: number; fresh: number; late: number }
}
export const roles: Record<Role, string> = { owner: 'Владелец', manager: 'Менеджер', editor: 'Редактор' }
export const date = (n: number | null | undefined, zone = 'Europe/Moscow') =>
  n
    ? new Date(n).toLocaleString('ru-RU', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
    : '—'
export const money = (n: number | null) =>
  n === null
    ? 'Цена пока не опубликована'
    : (n / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
export const appUrl = (id: string, tab = 'home') =>
  '/app?company=' + encodeURIComponent(id) + '&tab=' + tab
export type Run = (work: () => Promise<unknown>, success?: string) => Promise<boolean>
export type Workplace = {
  data: Dash
  profile: Profile
  info: Info
  path: string
  draft: Draft
  edit: (d: Partial<Draft>) => void
  refresh: () => void
  go: (path: string) => void
  run: Run
  busy: boolean
  flush: () => Promise<number>
  site: string
}
export type { Role, Policy }
export function useAction() {
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [notice, ok] = useState('')
  const run: Run = async (fn, success = '') => {
    if (busy) return false
    fail('')
    ok('')
    wait(true)
    try {
      await fn()
      ok(success)
      return true
    } catch (e) {
      fail(message(e))
      return false
    } finally {
      wait(false)
    }
  }
  return {
    run,
    error,
    busy,
    notice,
    clear: () => {
      fail('')
      ok('')
    },
  }
}
export function useCountdown() {
  const [until, restart] = useState(0),
    [now, set] = useState(Date.now)
  useEffect(() => {
    if (until <= Date.now()) return
    const timer = setInterval(() => {
      set(Date.now())
      if (Date.now() >= until) clearInterval(timer)
    }, 500)
    return () => clearInterval(timer)
  }, [until])
  return {
    seconds: Math.max(0, Math.ceil((until - now) / 1000)),
    start: (s: number) => {
      set(Date.now())
      restart(Date.now() + s * 1000)
    },
  }
}
