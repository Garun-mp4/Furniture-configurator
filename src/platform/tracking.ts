import { uid } from '../core/model'
import { api } from './api'
import type { Store } from './shopContext'
const activeMode = new WeakMap<Store, 'form' | 'configurator'>()
const inMemory = new Map<string, string>()
function remember(name: string, value: string) {
  try {
    const previous = sessionStorage.getItem(name)
    if (previous) return previous
    sessionStorage.setItem(name, value)
  } catch {
    if (inMemory.has(name)) return inMemory.get(name)!
    inMemory.set(name, value)
  }
  return value
}
export function tracking(s: Store, projectId?: string) {
  const params = new URLSearchParams(location.search)
  const src = params.get('via') || ''
  const campaign = params.get('utm_campaign') || ''
  const embed = location.pathname.endsWith('/embed')
  const via = embed
    ? s.widget
      ? 'widget'
      : 'iframe'
    : ['button', 'qr', 'salon', 'link', 'manager', 'search', 'social', 'widget', 'iframe'].includes(src)
      ? src
      : params.has('utm_source')
        ? 'advert'
        : null
  const ref = via === 'advert' || via === 'search' || via === 'social' ? 'web' : via || 'web'
  const prefix = 'forma:metrics:' + s.site.company + ':' + ref + ':'
  const source = via || (/\/(edit|form)\/?$/.test(location.pathname) ? 'direct' : 'site')
  const transfer =
    via === 'widget' && !embed
      ? location.hash.match(/^#session-([a-zA-Z0-9_-]{12,80})$/)?.[1]
      : undefined
  const session = transfer || remember(prefix + 'session', uid())
  const variant =
    activeMode.get(s) ??
    (s.site.experiment === 'split'
      ? parseInt(session.slice(0, 2), 16) % 2
        ? 'form'
        : 'configurator'
      : s.site.experiment === 'form'
        ? 'form'
        : 'configurator')
  return {
    session,
    projectId: projectId || session,
    source: remember(prefix + 'source', source),
    campaign: remember(
      prefix + 'campaign',
      /^[\w-]{1,48}$/.test(campaign) && !/[0-9]{7}/.test(campaign) ? campaign : '',
    ),
    device: innerWidth < 700 ? 'mobile' : innerWidth < 1050 ? 'tablet' : 'desktop',
    variant,
  }
}
const interacted = new WeakMap<Store, Set<string>>()
export function track(
  s: Store,
  kind: string,
  product = '',
  projectId?: string,
  mode?: 'form' | 'configurator',
) {
  if (mode) activeMode.set(s, mode)
  if (s.site.preview || s.design) return
  if (kind === 'interact') {
    const seen = interacted.get(s) || new Set<string>()
    if (seen.has(product)) return
    seen.add(product)
    interacted.set(s, seen)
  }
  void api(s.path + '/event', { track: tracking(s, projectId), kind, product }).catch(() => {})
}
