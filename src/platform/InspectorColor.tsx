import { useLayoutEffect, useRef, useState } from 'react'
import { HexColorPicker } from 'react-colorful'
import { Pipette, RotateCcw, X } from 'lucide-react'
import type { Draft } from './schema'

type Props = {
  label: string
  draft: Draft
  value: string
  change: (color: string) => void
  preview: (color?: string) => void
  reset?: () => void
}
function parse(text: string) {
  const hex = text.trim().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(hex)) return '#' + hex
  if (/^[0-9a-f]{3}$/i.test(hex)) return '#' + [...hex].map((c) => c + c).join('')
}
function Hex({
  label,
  value,
  change,
  preview,
}: Pick<Props, 'value' | 'change' | 'label'> & Partial<Pick<Props, 'preview'>>) {
  const [text, type] = useState<string>()
  const [error, fail] = useState(false)
  const skip = useRef(false)
  function commit() {
    preview?.()
    if (text !== undefined && !skip.current) {
      const color = parse(text)
      if (!color) fail(true)
      else if (color.toLowerCase() !== value.toLowerCase()) change(color)
    }
    type(undefined)
  }
  return (
    <>
      <input
        aria-label={label}
        aria-invalid={error}
        spellCheck={false}
        autoComplete="off"
        title="HEX, например #175EAB или #FFF"
        maxLength={7}
        value={text ?? value.toUpperCase()}
        onFocus={(e) => {
          skip.current = false
          fail(false)
          e.target.select()
        }}
        onChange={(e) => {
          const val = e.target.value
          type(val)
          // On the inspector canvas, keep typing provisional until Enter or blur.
          // Inside the palette, change already updates only its local preview.
          if (preview) preview(parse(val))
          else if (/^#?[a-f0-9]{6}$/i.test(val)) change(parse(val)!)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') {
            if (e.key === 'Enter' || !e.currentTarget.closest('dialog')) e.preventDefault()
            skip.current = e.key === 'Escape'
            e.currentTarget.blur()
          }
        }}
      />
      {error && (
        <small role="alert" className="pf-red">
          Введите 3 или 6 цифр HEX, например #A26.
        </small>
      )}
    </>
  )
}
const Dropper = (
  globalThis as typeof globalThis & {
    EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> }
  }
).EyeDropper

function Palette({
  draft: d,
  label,
  value,
  preview,
  change,
  close,
  anchor,
}: Props & { close: () => void; anchor: HTMLElement }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [color, set] = useState(value)
  const [error, fail] = useState(false)
  const choices = [
    ...new Set(
      [
        d.paper,
        d.ink,
        d.accent,
        ...d.blocks.flatMap((b) => [b.background, b.foreground, b.accent]),
        '#ffffff',
        '#000000',
      ]
        .filter((v): v is string => !!v)
        .map((v) => v.toUpperCase()),
    ),
  ].slice(0, 14)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    function position() {
      const edge = anchor.closest('.pf-inspector')!.getBoundingClientRect().left
      const { top } = anchor.getBoundingClientRect()
      const height = el.offsetHeight
      const fits = edge > el.offsetWidth + 26
      el.style.left = (fits ? edge - el.offsetWidth - 14 : (innerWidth - el.offsetWidth) / 2) + 'px'
      el.style.top =
        Math.max(
          10,
          Math.min(innerHeight - height - 10, fits ? top - height / 2 : (innerHeight - height) / 2),
        ) + 'px'
    }
    position()
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
      el.close()
    }
  }, [anchor])
  function choose(hex: string) {
    set(hex)
    preview(hex)
  }
  function finish(ok: boolean) {
    preview()
    if (ok && value.toLowerCase() !== color.toLowerCase()) change(color)
    close()
  }
  return (
    <dialog
      className="pf-palette"
      ref={dialog}
      aria-label={'Цвет · ' + label}
      onCancel={(e) => {
        e.preventDefault()
        finish(false)
      }}
      onClick={(e) => {
        if (e.target !== dialog.current) return
        const r = dialog.current.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          finish(true)
      }}
    >
      <div className="pf-row between">
        <b>{label}</b>
        <button aria-label="Отменить выбор цвета" onClick={() => finish(false)}>
          <X />
        </button>
      </div>
      <HexColorPicker color={color} onChange={choose} />
      <div className="pf-color-edit">
        <button
          style={{ background: value }}
          aria-label="Исходный цвет"
          title="Исходный цвет"
          onClick={() => choose(value)}
        />
        <span style={{ background: color }} />
        <Hex label="HEX" value={color} change={choose} />
        {Dropper && (
          <button
            aria-label="Пипетка"
            title="Взять цвет с экрана"
            onClick={async () => {
              try {
                const picked = await new Dropper().open()
                if (dialog.current) choose(picked.sRGBHex)
              } catch (e) {
                if ((e as Error).name !== 'AbortError') fail(true)
              }
            }}
          >
            <Pipette />
          </button>
        )}
      </div>
      {error && <small>Пипетка недоступна. Выберите цвет на палитре.</small>}
      <b>Цвета сайта</b>
      <div className="pf-chips">
        {choices.map((v) => (
          <button
            key={v}
            title={v}
            aria-label={v}
            aria-pressed={v === color.toUpperCase()}
            style={{ background: v }}
            onClick={() => choose(v)}
          />
        ))}
      </div>
      <div className="pf-row between">
        <button onClick={() => finish(false)}>Отмена</button>
        <button className="pf-primary" onClick={() => finish(true)}>
          Применить
        </button>
      </div>
    </dialog>
  )
}

export function InspectorColor(props: Props) {
  const [anchor, open] = useState<HTMLElement>()
  const { label, value, reset } = props
  return (
    <div className="pf-color-row">
      <span>{label}</span>
      <div className="pf-hex">
        <button
          style={{ background: value }}
          title={'Выбрать цвет · ' + label}
          aria-label={'Палитра · ' + label}
          aria-haspopup="dialog"
          onClick={(e) => open(e.currentTarget)}
        />
        <Hex {...props} />
      </div>
      {reset && (
        <button title="Вернуть исходный цвет" aria-label={'Сбросить цвет · ' + label} onClick={reset}>
          <RotateCcw />
        </button>
      )}
      {anchor && <Palette {...props} anchor={anchor} close={() => open(undefined)} />}
    </div>
  )
}
