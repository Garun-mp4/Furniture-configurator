import type { Project } from './model'

// A storefront starts in a separate document. Never derive a tenant from a query parameter.
let scope = 'mebel:v1:'
let start: Project | undefined
let validate: ((project: Project) => Project) | undefined
export function bindDrafts(company: string, initial: Project, check: (project: Project) => Project) {
  scope = 'forma:v2:' + company + ':'
  start = initial
  validate = check
}
export const draftPrefix = () => scope
export const initialDraft = () => start
export const projectCheck = () => validate

export function freshKey(kind: 'p' | 'd', storage: Storage = localStorage) {
  let n = Date.now()
  while (storage.getItem(scope + kind + n) !== null) n++
  return kind + n
}

// Branch at the first conflicting edit. A copied tab can inherit history.state.
export function draftWriter(storage: Storage, key = 'auto') {
  const prefix = scope
  let expected = storage.getItem(prefix + key)
  return (project: Project) => {
    const next = JSON.stringify(project)
    const previous = storage.getItem(prefix + key)
    const forked = previous !== expected && previous !== next
    if (forked) key = freshKey('d', storage)
    if (key === 'auto' && previous && previous !== next && !storage.getItem(prefix + 'original')) {
      // Preserve the exact pre-migration bytes, including any v1-only fields.
      const copy = freshKey('p', storage)
      storage.setItem(prefix + copy, previous)
      storage.setItem(prefix + 'original', copy)
    }
    storage.setItem(prefix + key, next)
    expected = next
    return { key, forked }
  }
}
