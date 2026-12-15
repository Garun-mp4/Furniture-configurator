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
  const prefix = 'forma:metrics:' + s.site.company + ':'
  const params = new URLSearchParams(location.search)
  const src = params.get('via')
  const campaign = params.get('utm_campaign') || ''
  const source =
    src === 'manager'
      ? 'manager'
      : location.pathname.endsWith('/embed')
        ? 'widget'
        : params.has('utm_source')
          ? 'advert'
          : src === 'social' || src === 'search'
            ? src
            : 'direct'
  const session = remember(prefix + 'session', uid())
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
export function track(
  s: Store,
  kind: string,
  product = '',
  projectId?: string,
  mode?: 'form' | 'configurator',
) {
  if (mode) activeMode.set(s, mode)
  if (s.site.preview) return
  void api(s.path + '/event', { track: tracking(s, projectId), kind, product }).catch(() => {})
}
