import { useLayoutEffect, useRef, useState } from 'react'
import type { Session } from './api'

// Keep filters on the originating history entry only. Never copy a search into a link.
export function useListHistory<T>(sessions: Session[], scope: string, defaults: T, ready = true) {
  const session = sessions.find((s) => s.current)?.id
  const [saved] = useState(() => {
    const entry = history.state?.list
    return session && entry?.session === session && entry.scope === scope
      ? (entry as { filters: T; y: number; left: number; row: string })
      : undefined
  })
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (!ready || !saved || restored.current) return
    restored.current = true
    const list = document.querySelector<HTMLElement>('.pf-content .pf-list,.pf-content .pf-board')
    if (list) {
      list.scrollLeft = saved.left
      const opener = Array.from(list.querySelectorAll('button')).find((b) => b.dataset.row === saved.row)
      opener?.focus({ preventScroll: true })
    }
    window.scrollTo(0, saved.y)
  }, [ready, saved])
  function remember(filters: T, row: string) {
    const left = document.querySelector('.pf-content .pf-list,.pf-content .pf-board')?.scrollLeft || 0
    history.replaceState(
      { ...history.state, list: { session, scope, filters, y: window.scrollY, left, row } },
      '',
    )
  }
  return { initial: saved?.filters ?? defaults, remember }
}
