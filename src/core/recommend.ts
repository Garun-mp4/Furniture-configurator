import type { Lighting } from './model'
import { commit, get, note, set, useStore } from './store'

// Keep the job independent of the panel so switching tabs or orbiting the
// camera doesn't cancel it. A newer edit always wins, including undo/redo.
export function recommend() {
  const { p, recommending, before, dialog } = get()
  if (recommending || before || dialog) return
  set({ recommending: true })
  const start = performance.now()
  let worker: Worker | undefined
  let frame = 0
  let done = false
  let expected = p
  const unsubscribe = useStore.subscribe((s) => {
    if (s.p !== expected || s.before || s.dialog) finish()
  })
  const timeout = window.setTimeout(fail, 15000)
  function finish() {
    if (done) return
    done = true
    unsubscribe()
    clearTimeout(timeout)
    cancelAnimationFrame(frame)
    worker?.terminate()
    set({ recommending: false })
  }
  function fail() {
    if (done) return
    finish()
    note('Не удалось подобрать свет. Попробуйте ещё раз.')
  }
  try {
    worker = new Worker(new URL('./recommend.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = (event) => {
      event.preventDefault()
      fail()
    }
    worker.onmessageerror = fail
    worker.onmessage = ({ data }: MessageEvent<Lighting>) => {
      if (done) return
      clearTimeout(timeout)
      worker?.terminate()
      worker = undefined
      expected = { ...p, lighting: data }
      commit(expected)
      // The engine queues its draw synchronously in commit. Allow that frame
      // to paint and avoid a one-frame flash on fast devices.
      frame = requestAnimationFrame(() => {
        function painted() {
          if (performance.now() - start >= 220) finish()
          else frame = requestAnimationFrame(painted)
        }
        frame = requestAnimationFrame(painted)
      })
    }
    worker.postMessage(p)
  } catch {
    fail()
  }
}
