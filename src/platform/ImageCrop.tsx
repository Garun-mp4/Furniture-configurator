import { useEffect, useRef, useState } from 'react'
import { Link2, Unlink2, RotateCcw, Check } from 'lucide-react'
import { Modal, Feedback } from './common'
import { limits, MiB } from './calibration'
import './crop.css'

type Size = { width: number; height: number }
const limit = 2400 // longest side retained by preparePicture
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
const center = { x: 0.5, y: 0.5 }
const formats = { Исходное: 0, '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 }

function fit({ width, height }: Size, ratio: number, max = limit) {
  const w = Math.min(width, height * ratio, max, max * ratio)
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(w / ratio)) }
}

type Props = {
  source: File | string
  name: string
  close: () => void
  apply: (file: File) => void
}

export function ImageCrop({ source, name, apply, close }: Props) {
  const [url, setUrl] = useState('')
  const image = useRef<HTMLImageElement>(null)
  const [original, measure] = useState<Size>()
  const [size, resize] = useState<Size>({ width: 1, height: 1 })
  const [ratio, fix] = useState(1)
  const [preset, choose] = useState('Исходное')
  const [locked, lock] = useState(true)
  const [position, move] = useState(center)
  const [zoom, scale] = useState(1)
  const [error, fail] = useState('')
  const [saving, wait] = useState(false)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined)
  useEffect(() => {
    const ac = new AbortController()
    let object = ''
    async function read() {
      let blob: Blob
      if (typeof source === 'string') {
        const res = await fetch(source, { signal: ac.signal })
        if (!res.ok) throw Error()
        blob = await res.blob()
      } else blob = source
      if (!ac.signal.aborted) {
        object = URL.createObjectURL(blob)
        setUrl(object)
      }
    }
    read().catch(() => {
      if (!ac.signal.aborted) fail('Не удалось открыть оригинал. Закройте окно и попробуйте ещё раз.')
    })
    return () => {
      ac.abort()
      if (object) URL.revokeObjectURL(object)
    }
  }, [source])
  function format(label: string, aspect: number, pic = original) {
    if (!pic) return
    const next = aspect || pic.width / pic.height
    resize(fit(pic, next))
    fix(next)
    lock(true)
    choose(label)
    scale(1)
    move(center)
    fail('')
  }
  function change(axis: keyof Size, n: number) {
    const value = clamp(Math.round(n), 1, limit)
    const next = { ...size, [axis]: value }
    if (locked) {
      if (axis === 'width') next.height = Math.max(1, Math.round(value / ratio))
      else next.width = Math.max(1, Math.round(value * ratio))
      if (Math.max(next.width, next.height) > limit)
        return resize(fit({ width: limit, height: limit }, ratio))
    } else {
      fix(next.width / next.height)
      choose('')
    }
    resize(next)
  }
  const aspect = size.width / size.height
  const ow = original?.width || 1,
    oh = original?.height || 1
  const width = Math.min(ow, oh * aspect) / zoom
  const height = width / aspect
  const left = (ow - width) * position.x
  const top = (oh - height) * position.y
  function save() {
    if (!original || !image.current || saving) return
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return fail('Не удалось подготовить изображение.')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image.current, left, top, width, height, 0, 0, size.width, size.height)
    wait(true)
    canvas.toBlob(
      (blob) => {
        wait(false)
        if (!image.current) return
        if (!blob || blob.size > limits.image * MiB)
          return fail('Уменьшите размер кадра. Файл должен занимать до 10 МиБ.')
        const ext = blob.type === 'image/webp' ? '.webp' : '.png'
        const base = Array.from(name.replace(/\.[^.]+$/, ''))
          .slice(0, 60)
          .join('')
        apply(new File([blob], base + '-crop' + ext, { type: blob.type }))
      },
      'image/webp',
      0.94,
    )
  }
  return (
    <Modal title="Обрезка и размер" close={close}>
      <div className="pf-crop">
        <div className="pf-crop-stage">
          {!original && <span>{error ? 'Нет изображения' : 'Открываем изображение…'}</span>}
          <div
            className="pf-crop-frame"
            tabIndex={0}
            role="group"
            aria-label="Область кадрирования. Перемещайте изображение стрелками"
            style={{
              aspectRatio: aspect,
              width: 'min(100%, calc(' + aspect + ' * min(260px, 30svh)))',
              visibility: original ? 'visible' : 'hidden',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, y: e.clientY, left: position.x, top: position.y }
            }}
            onPointerMove={(e) => {
              const start = drag.current
              if (!start) return
              const r = e.currentTarget.getBoundingClientRect()
              move({
                x:
                  ow > width + 0.001
                    ? clamp(
                        start.left - ((e.clientX - start.x) * width) / (r.width * (ow - width)),
                        0,
                        1,
                      )
                    : 0.5,
                y:
                  oh > height + 0.001
                    ? clamp(
                        start.top - ((e.clientY - start.y) * height) / (r.height * (oh - height)),
                        0,
                        1,
                      )
                    : 0.5,
              })
            }}
            onLostPointerCapture={() => {
              drag.current = undefined
            }}
            onKeyDown={(e) => {
              if (!e.key.startsWith('Arrow')) return
              e.preventDefault()
              const delta = e.shiftKey ? 0.1 : 0.02
              move({
                x: clamp(
                  position.x + (e.key === 'ArrowRight' ? -delta : e.key === 'ArrowLeft' ? delta : 0),
                  0,
                  1,
                ),
                y: clamp(
                  position.y + (e.key === 'ArrowDown' ? -delta : e.key === 'ArrowUp' ? delta : 0),
                  0,
                  1,
                ),
              })
            }}
          >
            {url && (
              <img
                ref={image}
                alt="Область обрезки"
                draggable={false}
                src={url}
                onError={() => fail('Откройте фотографию в формате JPEG, PNG или WebP.')}
                onLoad={(e) => {
                  const { naturalWidth: width, naturalHeight: height } = e.currentTarget
                  const pic = { width, height }
                  measure(pic)
                  format('Исходное', 0, pic)
                }}
                style={{
                  width: (ow / width) * 100 + '%',
                  height: (oh / height) * 100 + '%',
                  left: (-left / width) * 100 + '%',
                  top: (-top / height) * 100 + '%',
                }}
              />
            )}
          </div>
        </div>
        {original && (
          <>
            <small>
              Исходник {ow} × {oh} пикс. Перетащите фото внутри рамки или сдвиньте стрелками.
            </small>
            <div className="pf-crop-formats" role="group" aria-label="Пропорции кадра">
              {Object.entries(formats).map(([label, v]) => (
                <button key={label} aria-pressed={preset === label} onClick={() => format(label, v)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="pf-crop-scale">
              Масштаб
              <input
                type="range"
                min="1"
                max="5"
                step=".01"
                aria-label="Масштаб фото"
                value={zoom}
                onChange={(e) => scale(+e.target.value)}
              />
              <output>{Math.round(zoom * 100)}%</output>
            </label>
            <div className="pf-crop-size">
              <Dimension label="Ширина, пикс." value={size.width} change={(n) => change('width', n)} />
              <button
                aria-pressed={locked}
                aria-label="Сохранять пропорции"
                title={locked ? 'Задать свои пропорции' : 'Связать ширину и высоту'}
                onClick={() => {
                  lock(!locked)
                  fix(aspect)
                }}
              >
                {locked ? <Link2 /> : <Unlink2 />}
              </button>
              <Dimension label="Высота, пикс." value={size.height} change={(n) => change('height', n)} />
            </div>
            <small>
              {size.width > width + 1
                ? 'Размер больше выбранной области. Снимок может потерять резкость. '
                : ''}
              До {limit} пикс. по стороне. Оригинал сохранится без изменений.
            </small>
            <div className="pf-row between">
              <button onClick={() => format('Исходное', 0)}>
                <RotateCcw />
                Сбросить
              </button>
              <button className="pf-primary" disabled={saving} onClick={save}>
                <Check />
                Применить обрезку
              </button>
            </div>
          </>
        )}
        <Feedback error={error} />
      </div>
    </Modal>
  )
}

function Dimension({
  label,
  value,
  change,
}: {
  label: string
  value: number
  change: (n: number) => void
}) {
  const [input, type] = useState<string>()
  return (
    <label className="pf-field">
      <span>{label}</span>
      <input
        type="number"
        min={1}
        max={limit}
        value={input ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          type(e.target.value)
          if (+e.target.value >= 1 && +e.target.value <= limit) change(+e.target.value)
        }}
        onBlur={() => {
          if (input) change(+input)
          type(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
}
