import { itemName } from '../core/commerce'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  Copy,
  Cuboid,
  Ellipsis,
  Grid3X3,
  Volume2,
  VolumeX,
  House,
  Maximize,
  Minimize,
  Move,
  RotateCcw,
  RotateCw,
  Ruler,
  Scan,
  SlidersHorizontal,
  Trash2,
  X,
  Focus,
  Undo2,
  Redo2,
  Save,
} from 'lucide-react'
import {
  cancelPreview,
  confirmPreview,
  preference,
  resetItem,
  action,
  add,
  choose,
  drop,
  get,
  selected,
  set,
  setLevel,
  travel,
  useStore,
  view,
} from '../core/store'
import { closed } from '../scene/furniture'
import { undoPoint } from '../core/layout'
import { rub } from '../core/model'
import { cost } from '../core/price'
import { catalog } from '../core/catalog'

// The visual viewport contracts for the software keyboard even on browsers
// where the layout viewport (and 100dvh) stays the same size.
export function useKeyboard(mobile: boolean) {
  useEffect(() => {
    if (!mobile || !window.visualViewport) return
    const vv = window.visualViewport
    const app = document.querySelector<HTMLElement>('.app')!
    function sync() {
      const field = document.activeElement
      const typing =
        field instanceof HTMLInputElement && ['number', 'text', 'search'].includes(field.type)
      const open = typing && vv.scale === 1 && innerHeight - vv.height > 90
      app.toggleAttribute('data-keyboard', open)
      if (open) {
        app.style.height = vv.height + 'px'
        app.style.transform = 'translateY(' + vv.offsetTop + 'px)'
        if (app.contains(field)) field.scrollIntoView({ block: 'nearest' })
      } else {
        app.style.removeProperty('height')
        app.style.removeProperty('transform')
      }
    }
    const events = ['focusin', 'focusout']
    events.forEach((name) => document.addEventListener(name, sync))
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      events.forEach((name) => document.removeEventListener(name, sync))
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      app.removeAttribute('data-keyboard')
      app.style.removeProperty('height')
      app.style.removeProperty('transform')
    }
  }, [mobile])
}

function Popup({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  const [open, toggle] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        toggle(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  return (
    <div ref={ref} className="phone-popup">
      <button aria-label={label} aria-expanded={open} onClick={() => toggle(!open)}>
        {icon}
      </button>
      {open && (
        <div className="phone-options" role="group" aria-label={label} onClick={() => toggle(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

export function MobileHeader({ fullscreen }: { fullscreen: () => void }) {
  const s = useStore(),
    v = s.guide?.view ?? s.view
  return (
    <header className="phone-head">
      <Popup label="Настройки вида" icon={<SlidersHorizontal />}>
        <button
          onClick={() => {
            set({ edit: false })
            action('home')
          }}
        >
          <House />
          Исходный вид
        </button>
        {s.id && (
          <button onClick={() => action('focus')}>
            <Focus />
            Фокус на предмете
          </button>
        )}
        <button aria-pressed={s.dims} onClick={() => set({ dims: !s.dims })}>
          <Ruler />
          Размеры
        </button>
        <button aria-pressed={s.grid} onClick={() => set({ grid: !s.grid })}>
          <Grid3X3 />
          Сетка 250 мм
        </button>
        <button
          disabled={!!s.sketch}
          aria-pressed={s.view === 'ortho'}
          onClick={() => view(s.view === 'ortho' ? '3d' : 'ortho')}
        >
          <Cuboid />
          Ортографический вид
        </button>
        <button aria-pressed={s.sound} onClick={() => preference('sound', !s.sound)}>
          {s.sound ? <Volume2 /> : <VolumeX />} Звуки интерфейса
        </button>
        <button onClick={fullscreen}>
          <Maximize />
          Полный экран
        </button>
      </Popup>
      <div className="views" data-guide="view">
        <button aria-label="Перспектива" aria-pressed={v !== 'plan'} onClick={() => view('3d')}>
          3D
        </button>
        <button aria-label="Вид сверху" aria-pressed={v === 'plan'} onClick={() => view('plan')}>
          План
        </button>
      </div>
      <div className="phone-history">
        <button
          aria-label="Отменить"
          disabled={!!s.preview || (s.sketch ? !s.sketch.points.length : !s.past.length)}
          onClick={() => (s.sketch ? undoPoint() : travel())}
        >
          <Undo2 />
        </button>
        <button
          aria-label="Повторить"
          disabled={!!s.preview || !!s.sketch || !s.future.length}
          onClick={() => travel(true)}
        >
          <Redo2 />
        </button>
        <button
          className="save"
          aria-label="Сохранить проект"
          data-guide="save"
          disabled={!!s.sketch}
          onClick={() => set({ dialog: 'Сохранить' })}
        >
          <Save />
        </button>
      </div>
    </header>
  )
}

export function MobileTools({ fullscreen }: { fullscreen: () => void }) {
  const s = useStore(),
    o = selected(s)
  if (s.full)
    return (
      <button className="phone-restore" aria-label="Выйти из полноэкранного режима" onClick={fullscreen}>
        <Minimize />
      </button>
    )
  if (s.preview && !s.guide) return null
  if (s.guide ? s.guide.step !== 3 : !o || s.level !== 'peek') return null
  return (
    <>
      <div className="phone-tools">
        <button
          data-guide="arrange"
          aria-label="Переместить предмет"
          aria-pressed={s.tool === 'move'}
          onClick={() => set({ tool: s.tool === 'move' ? 'pick' : 'move' })}
        >
          <Move />
        </button>
        <button
          data-guide="arrange"
          aria-label="Повернуть предмет"
          aria-pressed={s.tool === 'turn'}
          onClick={() => set({ tool: s.tool === 'turn' ? 'pick' : 'turn' })}
        >
          <RotateCw />
        </button>
        {o && (
          <Popup label="Ещё" icon={<Ellipsis />}>
            <button onClick={() => set({ level: 'work', tab: 3, tool: 'pick', pose: closed })}>
              <Scan />
              Точное положение
            </button>
            <button onClick={resetItem}>
              <RotateCcw />
              Сбросить настройки
            </button>
            <button onClick={() => add(o.sku, o)}>
              <Copy />
              Дублировать
            </button>
            <button className="danger" onClick={drop}>
              <Trash2 />
              Удалить предмет
            </button>
          </Popup>
        )}
      </div>
      {s.tool !== 'pick' && !s.guide && (
        <small className="hint">
          {s.tool === 'turn' ? 'Тяните предмет влево или вправо' : 'Тяните предмет по полу'}
        </small>
      )}
    </>
  )
}

type PanelDrag = {
  pointer: number
  pane: HTMLElement
  side: boolean
  start: number
  size: number
  threshold: number
}

function resetSize(pane: HTMLElement) {
  pane.style.removeProperty('--sheet-height')
  pane.style.removeProperty('--sheet-width')
  delete pane.dataset.resizing
}

// Resize the flex item itself. Keep pointer coordinates out of the project store
// so dragging does not re-render the inspector, catalog and scene on every move.
export function Grip({ room = false }: { room?: boolean }) {
  const level = useStore((s) => s.level)
  const id = useStore((s) => s.id)
  const handle = useRef<HTMLButtonElement>(null)
  const drag = useRef<PanelDrag | null>(null)
  const moved = useRef(false)
  const large = level === 'large'
  const peek = level === 'peek'

  useLayoutEffect(() => {
    const button = handle.current!
    const pane = button.closest<HTMLElement>('.pane')!
    // Stop native inertial scrolling on the handle only. Otherwise a fast
    // pull can consume the first tap on a control after release in Chrome.
    const preventScroll = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    button.addEventListener('touchmove', preventScroll, { passive: false })
    return () => {
      button.removeEventListener('touchmove', preventScroll)
      drag.current = null
      resetSize(pane)
    }
  }, [id])

  useLayoutEffect(() => {
    if (peek) resetSize(handle.current!.closest<HTMLElement>('.pane')!)
  }, [peek])

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return
    const pane = e.currentTarget.closest<HTMLElement>('.pane')!
    const main = pane.parentElement!
    const side = getComputedStyle(main).flexDirection === 'row'
    moved.current = false
    drag.current = {
      pane,
      side,
      pointer: e.pointerId,
      start: side ? e.clientX : e.clientY,
      size: side ? pane.offsetWidth : pane.offsetHeight,
      threshold: side ? Math.max(306, main.clientWidth * 0.48) : main.clientHeight * 0.52,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function resize(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const delta = d.start - (d.side ? e.clientX : e.clientY)
    if (!moved.current && Math.abs(delta) < 4) return
    moved.current = true
    if (get().level === 'peek' && delta <= 0) return
    const size = d.size + delta
    d.pane.dataset.resizing = ''
    d.pane.style.setProperty(d.side ? '--sheet-width' : '--sheet-height', size + 'px')
    const next = size > d.threshold ? 'large' : 'work'
    if (get().level !== next) setLevel(next)
  }

  function finish(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (e.type === 'pointerup') resize(e)
    drag.current = null
    delete d.pane.dataset.resizing
    // Keep the active tab and the selected object even at the lower stop.
    if (
      moved.current &&
      !room &&
      !d.side &&
      !get().edit &&
      !get().preview &&
      d.pane.offsetHeight < 124 &&
      get().level !== 'peek'
    )
      set({ level: 'peek' })
  }

  return (
    <button
      ref={handle}
      className="phone-grip"
      aria-label={large ? 'Уменьшить панель' : 'Развернуть панель'}
      onPointerDown={start}
      onPointerMove={resize}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onPointerUp={finish}
      onClick={(e) => {
        if (e.detail && moved.current) return
        resetSize(e.currentTarget.closest<HTMLElement>('.pane')!)
        setLevel(large || peek ? 'work' : 'large')
      }}
    >
      <span />
    </button>
  )
}

export function ItemHeading({ delta }: { delta: number }) {
  const s = useStore(),
    o = selected(s)!
  const peek = s.level === 'peek'
  return (
    <div className="phone-item">
      <Grip />
      <div className="phone-title">
        <button
          className="phone-close"
          aria-label={
            s.preview
              ? s.panel
                ? 'Назад'
                : 'Закрыть панель'
              : peek
                ? 'Снять выделение'
                : 'Свернуть настройки'
          }
          onClick={() => (s.preview ? cancelPreview() : peek ? choose('') : setLevel('peek'))}
        >
          {s.preview && s.panel ? <ChevronLeft /> : peek || s.preview ? <X /> : <ChevronDown />}
        </button>
        <button
          className="phone-cost"
          aria-label="Предварительная смета"
          onClick={() => set({ dialog: 'Смета' })}
        >
          <strong>{!peek && s.tab === 3 ? 'Расположение' : itemName(o)}</strong>
          <span>
            ≈ {rub(cost(o).total)}
            {delta !== 0 && (
              <em>
                {delta > 0 ? '+' : ''}
                {rub(delta)}
              </em>
            )}
          </span>
        </button>
        <button
          className="primary"
          aria-label={s.preview ? 'Добавить в комнату' : undefined}
          disabled={!!(s.preview && s.warning)}
          onClick={() => {
            if (s.preview) return confirmPreview()
            if (peek) return setLevel('work')
            if (s.tab === 3) return set({ tab: 0, tool: 'pick' })
            if (s.edit) return set({ edit: false, pose: closed, tab: 0 })
            choose('')
            set({ dims: false, tool: 'pick' })
          }}
        >
          {s.preview
            ? 'Добавить'
            : peek
              ? 'Настроить'
              : s.tab === 3
                ? 'К настройкам'
                : s.edit
                  ? 'В комнату'
                  : 'Готово'}
        </button>
      </div>
    </div>
  )
}
