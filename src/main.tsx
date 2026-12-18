import './favicon'
import { catalog } from './core/catalog'
import { commerce, productKey } from './core/commerce'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  X,
  Check,
  Minus,
  Plus,
  ChevronRight,
  Copy,
  Sofa,
  Layers,
  Box,
  ChevronDown,
  CloudCheck,
  Folder,
  Grid3X3,
  Hand,
  Maximize,
  Minimize,
  MousePointer2,
  Move,
  Redo2,
  RotateCw,
  Ruler,
  Scan,
  Trash2,
  Undo2,
  PanelsTopLeft,
  Lightbulb,
  Save,
  Calculator,
  Cuboid,
  GraduationCap,
  PenLine,
  Settings2,
  House,
} from 'lucide-react'
import {
  previewModel,
  restoredDraft,
  confirmPreview,
  cancelPreview,
  useStore,
  get,
  set,
  persist,
  note,
  travel,
  drop,
  view,
  add,
  change,
  selected,
  action,
  choose,
  type Panel,
} from './core/store'
import { sketchKey, undoPoint } from './core/layout'
import { sketchPreview } from './core/sketch'
import { closed } from './scene/furniture'
import { Left, Right } from './ui/Panels'

import { MobileTools, MobileHeader, useKeyboard } from './ui/Mobile'
import { Guide, startGuide, firstVisit } from './ui/Guide'
import { Dialogs } from './ui/Dialogs'
import { mount } from './scene/engine'
import { cost, totalLabel } from './core/price'
import { rub } from './core/model'
import '@fontsource-variable/inter/index.css'
import './ui/style.css'
import './ui/layout.css'
import './ui/guide.css'
import './ui/mobile.css'
import './ui/catalog.css'
function Icon({
  title,
  children,
  click,
  active,
  disabled,
  anchor,
}: {
  anchor?: string
  title: string
  children: ReactNode
  click: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      data-guide={anchor}
      aria-pressed={active}
      disabled={disabled}
      title={title}
      aria-label={title}
      onClick={click}
    >
      {children}
    </button>
  )
}
function Scene() {
  const guide = useStore((s) => s.guide)
  const engine = useRef<ReturnType<typeof mount> | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    labels = useRef<HTMLCanvasElement>(null),
    [error, fail] = useState(false)
  useEffect(() => {
    if (!canvas.current || !labels.current) return
    if (!canvas.current.getContext('webgl2', { antialias: true })) {
      fail(true)
      return
    }
    try {
      const scene = mount(canvas.current, labels.current)
      engine.current = scene
      // mount schedules the first draw before we open the guide.
      const ready =
        commerce?.readonly || commerce?.store.site.limited ? 0 : requestAnimationFrame(firstVisit)
      return () => {
        cancelAnimationFrame(ready)
        engine.current = null
        scene.dispose()
      }
    } catch (e) {
      console.error(e)
      fail(true)
    }
  }, [])
  return (
    <>
      <canvas ref={canvas} aria-label="Трёхмерная комната" />
      <canvas ref={labels} aria-hidden="true" />
      {commerce && (
        <>
          <div className="asset-loading" role="status">
            Загружаем модель…
          </div>
          <div className="asset-missing" role="alert">
            Модель недоступна. Проверьте сеть или запросите восстановление версии у компании.{' '}
            <button onClick={() => engine.current?.retryAssets()}>Повторить загрузку</button>
          </div>
        </>
      )}
      {guide && <Guide guide={guide} previewCamera={engine.current?.previewCamera} />}
      {error && (
        <div className="failure">
          Для 3D нужен WebGL 2. Включите аппаратное ускорение и перезагрузите страницу. Проект можно
          экспортировать в JSON.
        </div>
      )}
      <div className="lost">
        Восстановление графики… <button onClick={() => location.reload()}>Перезагрузить</button>
      </div>
    </>
  )
}
function panel(p: Panel) {
  const s = get()
  if (s.sketch) {
    note('Сначала замкните контур или отмените рисование.')
    return
  }
  const room = p === 'Комната' || p === 'Отделка'
  set({
    panel: s.panel === p && !(s.mobile && s.sheet) ? '' : p,
    sheet: false,
    level: 'work',
    compact: false,
    preview: undefined,
    warning: '',
    added: undefined,
    detail: 0,
    target: undefined,
    sketch: undefined,
    id: '',
    edit: false,
    pose: closed,
    dims: room || s.view === 'plan',
    tool: 'pick',
  })
}
function Header() {
  const s = useStore()
  if (s.mobile) return <MobileHeader fullscreen={fullscreen} />
  const mode = s.guide?.view ?? s.view
  return (
    <header>
      <div className="brand">
        <button onClick={() => panel('Проект')}>
          <span>{s.p.name}</span>
          <ChevronDown />
        </button>
        <small>
          {s.sketch?.points.length ? (
            <>
              <PenLine />
              Контур не сохранён
            </>
          ) : (
            <>
              <CloudCheck />
              {s.saved || 'Автосохранение'}
            </>
          )}
        </small>
      </div>
      <div className="views" data-guide="view">
        <Icon title="Перспектива" active={mode !== 'plan'} click={() => view('3d')}>
          <Box />
          3D
        </Icon>
        <Icon title="Вид сверху" active={mode === 'plan'} click={() => view('plan')}>
          <PanelsTopLeft />
          План
        </Icon>
      </div>
      <div className="actions">
        <Icon
          title="Отменить"
          disabled={!!s.preview || (s.sketch ? !s.sketch.points.length : !s.past.length)}
          click={() => (s.sketch ? undoPoint() : travel())}
        >
          <Undo2 />
        </Icon>
        <Icon
          title="Повторить"
          disabled={!!s.preview || !!s.sketch || !s.future.length}
          click={() => travel(true)}
        >
          <Redo2 />
        </Icon>
        <button
          className="save"
          data-guide="save"
          aria-label="Сохранить проект"
          title="Сохранить проект"
          disabled={!!s.sketch}
          onClick={() => set({ dialog: 'Сохранить' })}
        >
          <Save />
          <span>Сохранить проект</span>
        </button>
        <button
          className="primary"
          data-guide="save"
          title="Предварительная смета"
          onClick={() => set({ dialog: 'Смета' })}
        >
          <Calculator />
          <span>
            К расчёту  {totalLabel(s.p)} <ChevronRight />
          </span>
        </button>
      </div>
    </header>
  )
}
function Nav() {
  const s = useStore()
  const activePanel = s.guide?.panel ?? (s.guide && s.mobile ? '' : s.panel)
  return (
    <nav aria-label="Разделы">
      {(
        [
          ['Мебель', <Sofa />],
          ['Комната', <House />],
          ['Отделка', <Layers />],
          ['Свет', <Lightbulb />],
          ['Проект', <Folder />],
        ] as const
      )
        .filter(([v]) => !s.mobile || v !== 'Отделка')
        .map(([v, icon]) => (
          <button key={v} data-guide={v} aria-pressed={activePanel === v} onClick={() => panel(v)}>
            {icon}
            {v}
          </button>
        ))}
      {!s.mobile && (
        <button
          disabled={!!s.sketch}
          className="learn"
          aria-label="Обучение"
          title="Пройти обучение"
          onClick={startGuide}
        >
          <GraduationCap />
          <span>Обучение</span>
        </button>
      )}
    </nav>
  )
}
function fullscreen() {
  const full = !get().full
  set({ full })
  if (full) document.documentElement.requestFullscreen?.().catch(() => {})
  else if (document.fullscreenElement) document.exitFullscreen()
}
function Tools() {
  const s = useStore(),
    o = selected(s)
  if (s.mobile && (s.full || !s.sketch)) return <MobileTools fullscreen={fullscreen} />
  if (s.sketch && s.view === 'plan')
    return (
      <div className="sketch-tools">
        <Icon title="Отдалить" click={() => action('-')}>
          <Minus />
        </Icon>
        <Icon title="Приблизить" click={() => action('+')}>
          <Plus />
        </Icon>
        <Icon title="Исходный вид" click={() => action('home')}>
          <Scan />
        </Icon>
      </div>
    )
  return (
    <>
      {s.edit && (
        <button className="exit primary" onClick={() => set({ edit: false, pose: closed })}>
          В комнату
        </button>
      )}
      <div className="toolbar">
        <div>
          {' '}
          <Icon
            title="Перемещение камеры"
            active={s.tool === 'pan'}
            click={() => set({ tool: s.tool === 'pan' ? 'pick' : 'pan' })}
          >
            <Hand />
          </Icon>
        </div>
        <div>
          <Icon title="Выбор" active={s.tool === 'pick'} click={() => set({ tool: 'pick' })}>
            <MousePointer2 />
          </Icon>
          {(s.guide || s.view !== 'plan' || s.panel !== 'Комната' || o) && (
            <>
              <Icon
                anchor="arrange"
                title="Переместить предмет"
                active={s.tool === 'move'}
                click={() => set({ tool: 'move' })}
              >
                <Move />
              </Icon>
              <Icon
                anchor="arrange"
                title="Поворот · тяните за предмет"
                active={s.tool === 'turn'}
                click={() => {
                  set({ tool: s.tool === 'turn' ? 'pick' : 'turn' })
                }}
              >
                <RotateCw />
              </Icon>
            </>
          )}
          <Icon
            title={o ? 'Фокус на предмете' : 'Исходный вид'}
            click={() => action(o ? 'focus' : 'home')}
          >
            <Scan />
          </Icon>
          <Icon title="Размеры" active={s.dims} click={() => set({ dims: !s.dims })}>
            <Ruler />
          </Icon>
          <Icon title="Сетка 250 мм" active={s.grid} click={() => set({ grid: !s.grid })}>
            <Grid3X3 />
          </Icon>
          {o && !s.preview && (
            <>
              <Icon title="Дублировать" click={() => add(o.sku, o)}>
                <Copy />
              </Icon>
              <Icon title="Удалить предмет" click={drop}>
                <Trash2 />
              </Icon>
            </>
          )}
        </div>
        <div>
          <Icon title="Отдалить" click={() => action('-')}>
            <Minus />
          </Icon>
          <Icon title="Приблизить" click={() => action('+')}>
            <Plus />
          </Icon>
        </div>
      </div>
      <div className="extra">
        <Icon
          title="Обзор комнаты"
          click={() => {
            set({ edit: false })
            action('home')
          }}
        >
          <House />
        </Icon>
        <Icon
          title="Ортографический вид"
          active={s.view === 'ortho'}
          click={() => view(s.view === 'ortho' ? '3d' : 'ortho')}
        >
          <Cuboid />
        </Icon>
        <Icon title="Полный экран" active={s.full} click={fullscreen}>
          {s.full ? <Minimize /> : <Maximize />}
        </Icon>
      </div>
      {s.tool !== 'pick' && !s.added && (
        <small className="hint">
          {s.tool === 'turn'
            ? 'Тяните предмет влево или вправо'
            : s.tool === 'pan'
              ? 'Перетаскивайте вид'
              : 'Тяните предмет по полу'}
        </small>
      )}
    </>
  )
}
function keyboard(e: KeyboardEvent) {
  if (commerce?.readonly) return
  const s = get(),
    o = selected(s)
  if (
    s.guide ||
    s.dialog ||
    ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)
  )
    return
  if (s.preview && e.key === 'Escape' && !s.full) return cancelPreview()
  if (sketchKey(e) || s.sketch) return
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ') travel(e.shiftKey)
    else if (e.code === 'KeyY') travel(true)
    else if (e.code === 'KeyS') set({ dialog: 'Сохранить' })
    else if (e.code === 'KeyD' && o) add(o.sku, o)
    else return
    e.preventDefault()
  } else if (e.key === 'Escape') {
    if (s.full) set({ full: false })
    else if (s.edit) set({ edit: false, pose: closed })
    else {
      choose('')
      set({ tool: 'pick' })
    }
  } else if (e.key === 'Delete') drop()
  else if (e.code === 'KeyF') action('focus')
  else if (e.code === 'KeyR' && o) change({ angle: o.angle + 90 })
}
function CatalogActions() {
  const s = useStore(),
    o = s.preview
  if (s.guide) return null
  if (o && !s.mobile)
    return (
      <div className="try-bar">
        <div>
          <small>Примерка</small>
          <strong>{rub(cost(o).total)}</strong>
        </div>
        <button className="primary" disabled={!!s.warning} onClick={confirmPreview}>
          Добавить в комнату
        </button>
        <button className="cancel-try" title="Отменить примерку" onClick={cancelPreview}>
          <X />
        </button>
      </div>
    )
  if (o && s.mobile && !s.full && !s.warning && !s.info)
    return <small className="try-label">Примерка</small>
  if (!s.added || s.warning || s.info || s.id !== s.added.id || s.p.items.at(-1) !== s.added) return null
  return (
    <div className="added-note" role="status">
      <Check />
      Мебель добавлена
      <button aria-label="Отменить добавление" onClick={() => travel()}>
        Отменить
      </button>
    </div>
  )
}
function App() {
  const s = useStore()
  const unfinished = !!s.sketch?.points.length
  useEffect(() => {
    if (!unfinished) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unfinished])
  useEffect(() => {
    const media = matchMedia('(max-width: 1000px)')
    const resize = () => {
      const current = get()
      const room = current.panel === 'Комната' && !current.id && !current.preview
      set({
        mobile: media.matches,
        compact: false,
        panel: room ? 'Комната' : media.matches ? '' : 'Мебель',
        sheet: !!(current.id || current.preview || current.sketch || (room && current.sheet)),
        level: current.id ? 'work' : current.level,
      })
    }
    const syncFull = () => set({ full: !!document.fullscreenElement })
    media.addEventListener('change', resize)
    window.addEventListener('keydown', keyboard)
    document.addEventListener('fullscreenchange', syncFull)
    if (!s.saved && !s.restoreError) persist()
    return () => {
      media.removeEventListener('change', resize)
      document.removeEventListener('fullscreenchange', syncFull)
      window.removeEventListener('keydown', keyboard)
    }
  }, [])
  useKeyboard(s.mobile)
  if (commerce?.readonly)
    return (
      <div className="app">
        <header className="read-tools">
          <b>{commerce.store.site.name}</b>
          <button onClick={() => view('3d')}>3D</button>
          <button onClick={() => view('plan')}>План</button>
          <button onClick={() => action('home')}>Обзор</button>
          <button className="primary" onClick={() => set({ dialog: 'Смета' })}>
            Смета
          </button>
        </header>
        <main>
          <div className="stage">
            <Scene />
          </div>
        </main>
        <Dialogs />
      </div>
    )
  const roomNote = s.mobile && !s.full && s.sheet && s.panel === 'Комната' && !s.id
  const preview = s.sketch && sketchPreview(s.sketch)
  const right = s.mobile ? s.sheet : !s.compact && (s.panel !== 'Свет' || !!s.id),
    left = s.panel && (!s.mobile || !right)
  const menu =
    s.mobile &&
    !s.guide &&
    !s.full &&
    !s.id &&
    (!!s.preview || s.panel === 'Мебель' || s.panel === 'Проект')
  const showNav = !s.mobile || s.guide || (!s.id && !s.sheet && !menu)
  const keepCatalog = s.mobile && s.panel === 'Мебель' && !!s.preview
  return (
    <div
      data-level={s.level}
      data-menu={menu || undefined}
      className={
        'app ' + (s.full ? 'full ' : '') + (left ? 'has-left ' : '') + (right ? 'has-right' : '')
      }
    >
      {!s.full && <Header />}
      {commerce &&
        !commerce.manager &&
        !commerce.readonly &&
        !commerce.store.site.preview &&
        !s.guide &&
        !s.full && (
          <div className="pf-scene-total">
            {s.mobile && !!s.p.items.length && (
              <button onClick={() => set({ dialog: 'Смета' })}>Смета · {totalLabel(s.p)}</button>
            )}
            {s.preview && <span>Примерка вне сметы</span>}
            {(s.p.items.length > 0 || s.preview) && (
              <button onClick={() => commerce?.simple(s.p, s.preview)}>Без 3D</button>
            )}
          </div>
        )}
      <main>
        {!s.full && showNav && <Nav />}
        <div className="stage">
          <Scene />
          <Tools />
          <CatalogActions />
          {preview?.issue ? (
            <div className="toast sketch-issue" role="status">
              {preview.issue.message}
              {preview.closing
                ? ' Чтобы замкнуть контур, добавьте угол или уберите последнюю точку.'
                : preview.issue.walls.length > 0 && ' Измените длину или направление.'}
            </div>
          ) : (
            !menu &&
            (!roomNote || s.warning) &&
            (s.warning || s.info) && (
              <div className={'toast ' + (s.warning ? 'warning' : '')} role="status">
                {s.warning || s.info}
              </div>
            )
          )}
        </div>
        {menu && <button className="phone-shade" aria-label="Закрыть меню" onClick={() => panel('')} />}
        {!s.full && (left || keepCatalog) && <Left hidden={keepCatalog} />}
        {!s.full && right && <Right />}
        {menu && (s.warning || s.info) && (
          <div className="menu-note" role="status">
            {s.warning || s.info}
          </div>
        )}
        {s.guide?.panel && <Left example={s.guide.panel} />}
        {!s.mobile && s.panel !== 'Свет' && s.compact && !s.full && (
          <button className="reopen" onClick={() => set({ compact: false })}>
            <Settings2 />
          </button>
        )}
      </main>
      <Dialogs />
    </div>
  )
}
const sku = new URLSearchParams(location.search).get('model')
if (commerce?.initial && !get().p.items.length && !restoredDraft)
  previewModel(productKey(commerce.initial), commerce.initial)
if (!commerce && sku && Object.hasOwn(catalog, sku)) {
  previewModel(sku)
}
createRoot(document.getElementById('root')!).render(<App />)
