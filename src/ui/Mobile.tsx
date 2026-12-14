import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Cuboid,
  Ellipsis,
  Grid3X3,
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
          disabled={s.sketch ? !s.sketch.points.length : !s.past.length}
          onClick={() => (s.sketch ? undoPoint() : travel())}
        >
          <Undo2 />
        </button>
        <button
          aria-label="Повторить"
          disabled={!!s.sketch || !s.future.length}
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

// Drag only the title area. Scrolling settings and moving a slider should
// never resize the sheet or send a gesture to OrbitControls.
export function Grip({ room = false }: { room?: boolean }) {
  const level = useStore((s) => s.level)
  const start = useRef<number | undefined>(undefined)
  const dragged = useRef(false)
  const large = level === 'large'
  const toggle = () => setLevel(large ? 'work' : room || level === 'work' ? 'large' : 'work')
  function pull(e: PointerEvent<HTMLButtonElement>, distance: number) {
    const sheet = e.currentTarget.closest<HTMLElement>('.pane')
    if (!sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    sheet.style.translate = distance ? '0 ' + Math.tanh(distance / 60) * 12 + 'px' : ''
  }
  return (
    <button
      className="phone-grip"
      aria-label={large ? 'Уменьшить панель' : 'Развернуть панель'}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = e.clientY
        dragged.current = false
      }}
      onPointerMove={(e) => {
        if (e.isPrimary && start.current !== undefined) pull(e, e.clientY - start.current)
      }}
      onPointerCancel={(e) => {
        start.current = undefined
        pull(e, 0)
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary || start.current === undefined) return
        pull(e, 0)
        const dy = e.clientY - start.current
        start.current = undefined
        if (Math.abs(dy) < 22) return
        dragged.current = true
        if (dy < 0) setLevel(level === 'peek' && !room ? 'work' : 'large')
        else if (large) setLevel('work')
        else if (!room) setLevel('peek')
        else if (!get().sketch) set({ sheet: false })
      }}
      onClick={(e) => {
        if (!e.detail || !dragged.current) toggle()
      }}
    >
      <span />
      {large ? <ChevronDown /> : <ChevronUp />}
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
          aria-label={peek ? 'Снять выделение' : 'Свернуть настройки'}
          onClick={() => (peek ? choose('') : setLevel('peek'))}
        >
          {peek ? <X /> : <ChevronDown />}
        </button>
        <button
          className="phone-cost"
          aria-label="Предварительная смета"
          onClick={() => set({ dialog: 'Смета' })}
        >
          <strong>{s.tab === 3 ? 'Расположение' : catalog[o.sku].name}</strong>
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
          onClick={() => {
            if (peek) return setLevel('work')
            if (s.tab === 3) return set({ tab: 0, tool: 'pick' })
            if (s.edit) return set({ edit: false, pose: closed, tab: 0 })
            choose('')
            set({ dims: false, tool: 'pick' })
          }}
        >
          {peek ? 'Настроить' : s.tab === 3 ? 'К настройкам' : s.edit ? 'В комнату' : 'Готово'}
        </button>
      </div>
    </div>
  )
}
