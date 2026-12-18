import { ButtonIcon, useContent } from './BlockContent'
import { useEffect, useRef, useState } from 'react'
import { Box, ChevronRight, Pause, Play } from 'lucide-react'
import { finishes, samples, type Sample } from '../rooms'

const still = (id: Sample) => '/interiors/forma-' + id + '.webp'
const sampleTime = { walnut: 0, ash: 6, sand: 8.35, graphite: 10.7 }
const finishAt = (t: number): Sample =>
  t < 5.12 || t >= 12.02 ? 'walnut' : t < 7.42 ? 'ash' : t < 9.72 ? 'sand' : 'graphite'
const motion = '(prefers-reduced-motion: reduce)'
const mobile = '(max-width: 740px)'
function source() {
  return '/interiors/showroom' + (matchMedia(mobile).matches ? '-mobile' : '') + '.mp4'
}

export function Hero({
  covered,
  href,
  title,
  description,
  button,
  catalog = '#catalog',
  sameTab,
}: {
  covered: boolean
  href: (finish: Sample) => string
  title?: string
  description?: string
  button?: string
  catalog?: string
  sameTab?: boolean
}) {
  const content = useContent()
  const video = useRef<HTMLVideoElement>(null)
  const meter = useRef<SVGCircleElement>(null)
  const [playing, playState] = useState(false)
  const [failed, fail] = useState(false)
  const [manual, pick] = useState<Sample>()
  const [current, update] = useState<Sample>('walnut')
  const [ready, show] = useState(false)
  const [inView, visible] = useState(false)
  const [src, setSource] = useState(source)
  const [auto, allow] = useState(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    return (
      !(sameTab && matchMedia(mobile).matches) && !matchMedia(motion).matches && !connection?.saveData
    )
  })
  const finish = manual ?? current
  useEffect(() => {
    const el = video.current!
    const reduce = matchMedia(motion)
    const screen = matchMedia(mobile)
    const resize = () => setSource(source())
    let onScreen = false
    const sync = () => visible(onScreen && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      sync()
    })
    observer.observe(el)
    const stop = () => {
      if (reduce.matches) allow(false)
    }
    reduce.addEventListener('change', stop)
    screen.addEventListener('change', resize)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      reduce.removeEventListener('change', stop)
      screen.removeEventListener('change', resize)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  useEffect(() => {
    const el = video.current!
    if (el.getAttribute('src') !== src) show(false)
    if (!auto || covered || !inView || failed) {
      el.pause()
      return
    }
    if (el.getAttribute('src') !== src) {
      const resume = el.currentTime
      el.src = src
      if (resume > 0) el.currentTime = resume
    }
    el.play().catch((e) => {
      if (e.name !== 'AbortError') allow(false)
    })
  }, [auto, inView, covered, failed, src])
  useEffect(() => {
    if (!playing) return
    const el = video.current!
    let frame = 0
    function tick() {
      if (meter.current)
        meter.current.style.strokeDashoffset = String(1 - el.currentTime / (el.duration || 13))
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing])
  function select(id: Sample) {
    allow(false)
    video.current?.pause()
    pick(id)
    if (meter.current) meter.current.style.strokeDashoffset = String(1 - sampleTime[id] / 13)
  }
  function toggle() {
    const el = video.current!
    if (playing) {
      allow(false)
      el.pause()
      return
    }
    if (manual) {
      show(false)
      if (el.getAttribute('src') !== src) el.src = src
      el.currentTime = sampleTime[manual]
      update(manual)
      pick(undefined)
    }
    allow(true)
  }
  return (
    <section className="hero" aria-label="Мебель в интерьере">
      <div className="wrap pitch">
        <h1>
          {title ?? (
            <>
              Корпусная мебель
              <br />
              на заказ
            </>
          )}
        </h1>
        <p>
          {description ?? (
            <>Изготовим и&nbsp;установим шкафы, стеллажи, комоды и&nbsp;столы по&nbsp;вашим размерам.</>
          )}
        </p>
        <div className="actions">
          <a
            data-edit="button"
            className="primary"
            href={href(finish)}
            target={sameTab ? undefined : '_blank'}
            rel="noopener noreferrer"
          >
            <ButtonIcon>
              <Box />
            </ButtonIcon>
            {button || 'Рассчитать в 3D'}
          </a>
          {catalog && (
            <a
              data-edit="part:catalog:label"
              className="more"
              href={catalog}
              onClick={
                sameTab
                  ? (e) => {
                      e.preventDefault()
                      document.getElementById(catalog.slice(1))?.scrollIntoView()
                    }
                  : undefined
              }
            >
              <span>
                {content.label('catalog', '') || (
                  <>
                    Каталог<span className="suffix"> мебели</span>
                  </>
                )}
              </span>
              <ButtonIcon slot="catalog">
                <ChevronRight />
              </ButtonIcon>
            </a>
          )}
        </div>
      </div>
      <div className="cinema">
        <div className="film">
          {samples.map((id) => (
            <img
              key={id}
              src={still(id)}
              alt=""
              className={finish === id ? 'current' : ''}
              aria-hidden="true"
              fetchPriority={id === 'walnut' ? 'high' : 'low'}
            />
          ))}
          <video
            ref={video}
            className={ready && !manual && !failed ? 'on' : ''}
            muted
            playsInline
            loop
            disablePictureInPicture
            preload="none"
            aria-label="Встроенный шкаф открывается и меняет отделку"
            onPlaying={() => {
              show(true)
              playState(true)
            }}
            onPause={() => playState(false)}
            onError={() => {
              fail(true)
              playState(false)
            }}
            onTimeUpdate={(e) => {
              if (!manual) update(finishAt(e.currentTarget.currentTime))
            }}
          />
        </div>
        <div className="wrap controls">
          <div className="materials" role="group" aria-label="Выберите отделку мебели">
            <div className="samples">
              {samples.map((id) => (
                <button
                  key={id}
                  title={finishes[id]}
                  aria-label={finishes[id]}
                  aria-pressed={finish === id}
                  onClick={() => select(id)}
                >
                  <span className={id} />
                </button>
              ))}
            </div>
            <span className="choice">
              <small data-edit="part:finish:label">{content.label('finish', 'Отделка')}</small>
              <span key={finish}>{finishes[finish]}</span>
            </span>
          </div>
          {!failed && (
            <button
              className="play"
              aria-label={playing ? 'Приостановить видео' : 'Воспроизвести видео'}
              onClick={toggle}
            >
              <svg className="progress" viewBox="0 0 52 52" aria-hidden="true">
                <circle
                  ref={meter}
                  cx="26"
                  cy="26"
                  r="25"
                  pathLength="1"
                  strokeDasharray="1"
                  strokeDashoffset="1"
                />
              </svg>
              {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
