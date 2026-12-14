import { useLayoutEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, Check, Move, RotateCw, Save } from 'lucide-react'
import { get, set, useStore, type Guide as GuideState } from '../core/store'

const visited = 'forma:guide:v1'
const anchors = ['view', 'Комната', 'Мебель', 'arrange', 'save'] as const

export function startGuide() {
  const s = get()
  if (s.sketch || s.before || s.full || s.guide) return
  set({ dialog: '', guide: { step: 0, view: s.view === 'plan' ? 'plan' : '3d' } })
}

export function firstVisit() {
  if (get().dialog || get().restoreError) return
  try {
    if (!localStorage.getItem(visited)) startGuide()
  } catch {
    // Don't obscure a storage error. Help is still available from the menu.
  }
}

function dismiss() {
  set({ guide: undefined })
}

function go(step: number) {
  if (step < 0) return
  if (step >= anchors.length) return dismiss()
  if (step === 0) return set({ guide: { step, view: get().view === 'plan' ? 'plan' : '3d' } })
  const key = anchors[step]
  set({
    guide: {
      step,
      panel: key === 'Комната' || key === 'Мебель' ? key : undefined,
      view: key === 'Комната' ? 'plan' : undefined,
    },
  })
}

function instructions(step: number, mobile: boolean, plan: boolean) {
  const touch = mobile || matchMedia('(pointer:coarse)').matches
  switch (anchors[step]) {
    case 'view':
      return plan
        ? ([
            'Посмотрите сверху',
            'На плане видно, где остаётся место для прохода. Нажмите «3D», чтобы снова осмотреть комнату.',
          ] as const)
        : ([
            'Осмотрите комнату',
            touch
              ? 'Ведите пальцем, чтобы повернуть вид. Двумя пальцами меняйте масштаб. Попробуйте нажать «План».'
              : 'Потяните за фон, чтобы повернуть вид. Колесо мыши меняет масштаб. Попробуйте нажать «План».',
          ] as const)
    case 'Комната':
      return [
        'Задайте форму комнаты',
        'В «Комнате» можно выбрать шаблон или нарисовать стены, задать размеры и добавить окна и двери.',
      ] as const
    case 'Мебель':
      return [
        'Добавьте мебель',
        mobile
          ? 'Коснитесь модели, чтобы примерить её в комнате. Плюс на карточке сразу добавит мебель.'
          : 'Нажмите на модель для примерки, перетащите её в комнату или добавьте одним нажатием на плюс.',
      ] as const
    case 'arrange':
      return [
        'Расставьте мебель',
        <>
          {mobile
            ? 'Выберите предмет. «Настроить» откроет параметры. Для переноса нажмите '
            : 'Нажмите на предмет, чтобы открыть настройки. Для перемещения выберите '}
          <Move role="img" aria-label="стрелки" />, для поворота —{' '}
          <RotateCw role="img" aria-label="круговую стрелку" />. Затем потяните предмет.
        </>,
      ] as const
    case 'save':
      return [
        'Сохраните проект',
        mobile ? (
          <>
            Смета и обучение доступны в разделе «Проект». Через{' '}
            <Save role="img" aria-label="кнопку сохранения" /> можно сохранить копию или скачать ZIP для
            менеджера.
          </>
        ) : (
          '«К расчёту» открывает смету. Нажмите «Сохранить проект», чтобы создать копию или скачать ZIP для менеджера.'
        ),
      ] as const
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))

// Measure live controls, including when a bottom sheet becomes a side panel.
function position(dialog: HTMLDialogElement, key: string) {
  const card = dialog.querySelector<HTMLElement>('.guide-card')!
  const targets = [...document.querySelectorAll<HTMLElement>('[data-guide="' + key + '"]')]
  const pane = document.querySelector<HTMLElement>('.guide-panel')
  const stage = document.querySelector<HTMLElement>('.stage')!
  const W = dialog.clientWidth,
    H = dialog.clientHeight
  const gap = 18,
    margin = 12
  const rects = targets.map((el) => el.getBoundingClientRect())
  const left = Math.max(4, Math.min(...rects.map((r) => r.left)) - 3)
  const right = Math.min(W - 4, Math.max(...rects.map((r) => r.right)) + 3)
  const top = Math.max(4, Math.min(...rects.map((r) => r.top)) - 3)
  const bottom = Math.min(H - 4, Math.max(...rects.map((r) => r.bottom)) + 3)
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2
  const frame = dialog.querySelector<HTMLElement>('.guide-focus')!
  Object.assign(frame.style, {
    left: left + 'px',
    top: top + 'px',
    width: right - left + 'px',
    height: bottom - top + 'px',
  })
  function reveal(name: string, x: number, y: number, w: number, h: number) {
    const hole = dialog.querySelector<SVGRectElement>('.' + name)!
    for (const [key, value] of Object.entries({ x, y, width: w, height: h }))
      hole.setAttribute(key, String(value))
  }
  reveal('guide-cutout', left, top, right - left, bottom - top)
  const practice = dialog.querySelector<HTMLElement>('.guide-practice')
  if (practice) {
    const { left, top, width, height } = stage.getBoundingClientRect()
    Object.assign(practice.style, {
      left: left + 'px',
      top: top + 'px',
      width: width + 'px',
      height: height + 'px',
    })
    reveal('guide-window', left, top, width, height)
  }
  const panel = pane?.offsetWidth ? pane.getBoundingClientRect() : undefined
  if (panel) reveal('guide-window', panel.left, panel.top, panel.width, panel.height)
  else if (!practice) reveal('guide-window', 0, 0, 0, 0)
  const side = !!panel && panel.left >= right
  const w = card.offsetWidth,
    h = card.offsetHeight
  // Prefer the inside edge of the highlighted area, falling back to the
  // opposite side of the control if a compact landscape screen is too short.
  const edge = side ? panel.right : right
  const yAbove = panel && !side ? panel.top : top
  let x = cx - w / 2,
    y = cy - h / 2,
    tipX = cx,
    tipY = cy
  let arrow: 'top' | 'bottom' | 'left' | 'right'
  if (side && edge + gap + w + margin <= W) {
    arrow = 'left'
    x = edge + gap
    tipY = clamp(cy, panel.top + 40, panel.bottom - 40)
  } else if (yAbove >= h + gap + margin && (panel || cy > H / 2)) {
    y = yAbove - h - gap
    arrow = 'bottom'
    if (panel) {
      tipX = panel.left + panel.width / 2
      x = tipX - w / 2
    }
  } else if (bottom + gap + h + margin <= H) {
    arrow = 'top'
    y = bottom + gap
  } else if (right + gap + w + margin <= W) {
    arrow = 'left'
    x = right + gap
  } else if (left >= gap + w + margin) {
    arrow = 'right'
    x = left - w - gap
  } else {
    arrow = cy > H / 2 ? 'bottom' : 'top'
    y = cy > H / 2 ? top - gap - h : bottom + gap
  }
  x = clamp(x, margin, W - w - margin)
  y = clamp(y, margin, H - h - margin)
  const horizontal = arrow === 'bottom' || arrow === 'top'
  const tip = horizontal ? clamp(tipX - x, 24, w - 24) : clamp(tipY - y, 24, h - 24)
  card.dataset.arrow = arrow
  card.style.setProperty('--tip', tip + 'px')
  card.style.left = x + 'px'
  card.style.top = y + 'px'
  return [card, stage, ...targets, ...(pane ? [pane] : [])]
}

export function Guide({
  guide,
  previewCamera,
}: {
  guide: GuideState
  previewCamera?: (surface: HTMLElement) => (() => void) | undefined
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const mobile = useStore((s) => s.mobile)
  const mode = useStore((s) => s.guide?.view ?? s.view)
  const { step } = guide
  const [title, text] = instructions(step, mobile, mode === 'plan')
  const last = step === anchors.length - 1
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    next.current?.focus({ preventScroll: true })
    // Count the first display, even if the visitor reloads or opens a second tab.
    try {
      localStorage.setItem(visited, '1')
    } catch {
      /* The guide also works without storage. */
    }
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    const el = ref.current!
    if (!el.contains(document.activeElement)) next.current?.focus({ preventScroll: true })
    const update = () => position(el, anchors[step])
    const observer = new ResizeObserver(update)
    update().forEach((node) => observer.observe(node))
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [step, mobile, mode])
  return (
    <dialog
      className="guide"
      data-panel={guide.panel}
      ref={ref}
      aria-label="Обучение"
      aria-describedby="guide-step guide-title guide-text"
      onCancel={dismiss}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          if (!e.repeat) go(step + (e.key === 'ArrowRight' ? 1 : -1))
        }
      }}
    >
      <svg className="guide-shade" width="100%" height="100%" aria-hidden="true">
        <defs>
          <mask id="guide-mask">
            <rect width="100%" height="100%" fill="white" />
            <rect className="guide-cutout" rx="14" fill="black" />
            <rect className="guide-window" rx="18" fill={step === 0 ? '#777' : '#222'} />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="#10131c" opacity=".42" mask="url(#guide-mask)" />
      </svg>
      {step === 0 && (
        <div
          className="guide-practice"
          aria-hidden="true"
          ref={(el) => (el ? previewCamera?.(el) : undefined)}
        />
      )}
      <div className="guide-focus">
        {step === 0 &&
          (['3d', 'plan'] as const).map((v) => (
            <button
              key={v}
              aria-label={v === '3d' ? 'Показать 3D' : 'Показать план'}
              aria-pressed={v === 'plan' ? mode === 'plan' : mode !== 'plan'}
              onClick={() => set({ guide: { step, view: v } })}
            />
          ))}
      </div>
      <div className="guide-card">
        <div className="guide-body">
          <div className="guide-head">
            <div className="guide-progress" aria-hidden="true">
              {anchors.map((name, i) => (
                <i key={name} className={i <= step ? 'on' : ''} />
              ))}
            </div>
            <span id="guide-step">
              Шаг {step + 1} из {anchors.length}
            </span>
            {!last && (
              <button className="guide-skip" onClick={dismiss}>
                Пропустить
              </button>
            )}
          </div>
          <div aria-live="polite" aria-atomic="true">
            <div key={step} className="guide-copy">
              <h2 id="guide-title">{title}</h2>
              <p id="guide-text">{text}</p>
            </div>
          </div>
          <div className="guide-actions">
            {step > 0 && (
              <button className="guide-back" onClick={() => go(step - 1)}>
                <ArrowLeft />
                Назад
              </button>
            )}
            <button ref={next} className="primary" onClick={() => go(step + 1)}>
              {last ? (
                <>
                  Готово <Check />
                </>
              ) : (
                <>
                  Далее <ArrowRight />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
