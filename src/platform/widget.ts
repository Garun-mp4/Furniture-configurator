import type { Store } from './shopContext'
import { api } from './api'

export function connectWidget(s: Store) {
  if (window.parent === window || !location.pathname.endsWith('/embed') || s.site.preview) return
  let last = ''
  const allowed = new Set(s.site.embeds)
  function receive(e: MessageEvent) {
    if (e.source !== window.parent || !allowed.has(e.origin) || e.data?.type !== 'forma:connect') return
    window.parent.postMessage({ type: 'forma:ready' }, e.origin)
    if (last !== e.origin) {
      last = e.origin
      void api(s.path + '/connected', { origin: e.origin }).catch(() => {
        last = ''
      })
    }
  }
  window.addEventListener('message', receive)
}
export function storefrontLinks(
  base: string,
  item: string,
  room: string,
  source: string,
  campaign: string,
) {
  const params = new URLSearchParams()
  if (room) params.set('room', room)
  else if (item) params.set('item', item)
  if (source === 'manager') params.set('via', 'manager')
  if (source === 'advert') {
    params.set('utm_source', 'advert')
    if (campaign) params.set('utm_campaign', campaign)
  }
  const query = params.size ? '?' + params : ''
  return { direct: base + '/edit' + query, embed: base + '/embed' + query, form: base + '/form' + query }
}
const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export function snippet(links: ReturnType<typeof storefrontLinks>, label: string, title: string) {
  const href = escape(links.direct),
    script = new URL(links.embed).origin + '/widget.js'
  const button =
    '<a href="' +
    href +
    '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 22px;background:#125ba8;color:white;border-radius:28px;text-decoration:none">' +
    escape(label) +
    '</a>'
  const frame = [
    '<div style="width:100%">',
    '<iframe data-forma src="' +
      escape(links.embed) +
      '" title="' +
      escape(title) +
      '" allow="fullscreen" allowfullscreen loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:clamp(480px,82svh,950px);border:0;display:block"></iframe>',
    '<p><span data-status>Подключение…</span> <button type="button" hidden data-expand>Во весь экран</button> ' +
      button +
      '</p>',
    '</div>',
    '<script src="' + escape(script) + '" defer></script>',
  ].join('\n')
  return { button, frame }
}
