import { useEffect, useRef, useState } from 'react'
import { Download, Pause, Play, RotateCcw, X } from 'lucide-react'
import { openTour, type Stage } from '../scene/presentation'
import { duration } from '../scene/tour'
import { download } from '../core/storage'
import './tour.css'

export function Tour({ name }: { name: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage | undefined>(undefined)
  const job = useRef<AbortController | undefined>(undefined)
  const [playing, play] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [ready, setReady] = useState(false),
    [error, fail] = useState(''),
    [retry, reset] = useState(0)
  const [progress, setProgress] = useState<number>()
  const time = useRef(0),
    bar = useRef<HTMLSpanElement>(null)
  const busy = progress !== undefined
  function render() {
    const target = ref.current
    if (!target || !stage.current) return
    stage.current.paint(target, time.current)
    if (bar.current) bar.current.style.transform = 'scaleX(' + time.current / duration + ')'
  }
  useEffect(() => {
    let timer = 0,
      raf = 0,
      dead = false,
      attempts = 0
    const target = ref.current!
    target.width = target.clientWidth > 400 ? 960 : 640
    target.height = (target.width * 9) / 16
    const attempt = () => {
      if (dead) return
      try {
        stage.current = openTour()
        if (!stage.current) {
          if (++attempts > 60) throw Error('Для обзора нужно загрузить все модели и восстановить 3D.')
          timer = window.setTimeout(attempt, 250)
          return
        }
        render()
        setReady(true)
      } catch (e) {
        fail(e instanceof Error ? e.message : 'Предпросмотр недоступен.')
      }
    }
    raf = requestAnimationFrame(attempt)
    return () => {
      dead = true
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      job.current?.abort()
      job.current = undefined
      stage.current?.release()
      stage.current = undefined
    }
  }, [retry])
  useEffect(() => {
    if (!ready || busy) return
    let raf = 0,
      last = 0,
      slow = 0
    function tick(now: number) {
      if (!document.hidden) {
        if (last) {
          if (now - last > 48 && ++slow === 8 && ref.current && ref.current.width > 512) {
            ref.current.width = 512
            ref.current.height = 288
          }
          time.current += Math.min(0.1, (now - last) / 1000)
        }
        last = now
        try {
          render()
        } catch {
          setReady(false)
          fail('Предпросмотр приостановлен.')
          return
        }
        if (time.current >= duration) {
          play(false)
          return
        }
      } else last = 0
      if (playing) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ready, busy, playing])
  async function save() {
    if (!stage.current || job.current) return
    const control = (job.current = new AbortController())
    setProgress(0)
    fail('')
    try {
      const { encode } = await import('../scene/encode')
      const file = await encode(stage.current!, control.signal, (n) => {
        if (!control.signal.aborted) setProgress(n)
      })
      if (!control.signal.aborted) download((name.trim() || 'Проект') + '.mp4', file)
    } catch (e) {
      if (!control.signal.aborted) fail(e instanceof Error ? e.message : 'Не удалось сохранить видео.')
    } finally {
      if (job.current === control) {
        job.current = undefined
        setProgress(undefined)
      }
    }
  }
  return (
    <section className="tour" aria-label="Обзор комнаты">
      <div className="tour-screen">
        <canvas ref={ref} aria-label="Пролёт по комнате" />
        {!ready && <span>{error ? 'Видео недоступно' : 'Готовим обзор…'}</span>}
        <span className="tour-time" ref={bar} />
      </div>
      <div className="tour-actions">
        <button
          type="button"
          disabled={!ready || busy}
          title={playing ? 'Пауза' : 'Воспроизвести'}
          onClick={() => {
            if (time.current >= duration) time.current = 0
            play(!playing)
          }}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <button
          type="button"
          disabled={!ready || busy}
          title="С начала"
          onClick={() => {
            time.current = 0
            play(true)
          }}
        >
          <RotateCcw />
        </button>
        {busy ? (
          <button type="button" onClick={() => job.current?.abort()}>
            <X />
            Отменить · {progress}%
          </button>
        ) : (
          <button type="button" aria-label="Скачать видео" disabled={!ready} onClick={save}>
            <Download />
            Скачать MP4
          </button>
        )}
      </div>
      {error && (
        <div role="status">
          {error}{' '}
          <button
            type="button"
            onClick={() => {
              fail('')
              setReady(false)
              reset(retry + 1)
            }}
          >
            Повторить
          </button>
        </div>
      )}
    </section>
  )
}
