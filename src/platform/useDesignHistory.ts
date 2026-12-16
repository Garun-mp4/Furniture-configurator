import { useRef, useState } from 'react'
import type { Draft } from './schema'
import type { Designer } from './Site'

type Change = { before: Partial<Draft>; after: Partial<Draft> }

// Keep history local to the current editor. Unrelated company fields never enter a snapshot.
export function useDesignHistory(source: Designer) {
  const [past, save] = useState<Change[]>([])
  const [future, store] = useState<Change[]>([])
  const [sample, preview] = useState<Partial<Draft>>()
  const typing = useRef<{ field: Element; time: number } | undefined>(undefined)
  const w: Designer = {
    ...source,
    preview,
    forgetAsset(id) {
      // Only keep the contiguous range of undo/redo actions that cannot restore a removed file.
      const keep = (steps: Change[]) =>
        steps.slice(steps.findLastIndex((step) => JSON.stringify(step).includes(id)) + 1)
      save(keep)
      store(keep)
      typing.current = undefined
    },
    edit(after) {
      const field = document.activeElement
      const time = Date.now()
      const merge = typing.current?.field === field && time - typing.current.time < 900
      typing.current = field?.matches('textarea, input:not([type=checkbox],[type=radio],[type=file])')
        ? { field, time }
        : undefined
      const before = Object.fromEntries(
        (Object.keys(after) as (keyof Draft)[]).map((k) => [k, source.draft[k]]),
      )
      save((prev) =>
        merge && prev.length
          ? [...prev.slice(0, -1), { before: prev.at(-1)!.before, after }]
          : [...prev.slice(-49), { before, after }],
      )
      store([])
      source.edit(after)
    },
  }
  function apply(redo: boolean) {
    const stack = redo ? future : past
    const change = stack.at(-1)
    if (!change) return
    typing.current = undefined
    ;(redo ? store : save)(stack.slice(0, -1))
    ;(redo ? save : store)((prev) => [...prev, change])
    source.edit(redo ? change.after : change.before)
  }
  const last = past.at(-1)
  const rebuilt = !!last?.after.contactCta && !!last.after.blocks
  const removed =
    !rebuilt &&
    last?.before.blocks?.find(
      (b) => last.after.blocks && !last.after.blocks.some((row) => row.id === b.id),
    )
  return {
    rebuilt,
    removed,
    w,
    sample,
    undo: past.length ? () => apply(false) : undefined,
    redo: future.length ? () => apply(true) : undefined,
  }
}
