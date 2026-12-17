import { LightingPanel } from './LightingPanel'
import { useRef, useState } from 'react'
import {
  Check,
  LockKeyhole,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Plus,
  X,
  Trash2,
  FolderOpen,
  Image,
  FileJson,
  Upload,
  HelpCircle,
  Armchair,
  GraduationCap,
  Save,
  Calculator,
  ChevronLeft,
} from 'lucide-react'
import { Layout } from './Layout'
import { Shapes, Spline, Box } from 'lucide-react'
import { Grip } from './Mobile'
import { startGuide } from './Guide'
import { Inspector } from './Inspector'
import { Ruler, Grid2X2, Layers, Folder, Grid3X3 } from 'lucide-react'
import { catalog, groups, make, family } from '../core/catalog'
import { commerce, productKey, itemName } from '../core/commerce'
import { span, edges, sqm, perimeter, axisRect } from '../core/outline'
import { finishes, fmt, rub } from '../core/model'
import { createOpening, showRoom, complete } from '../core/layout'
import { blocks, roomLimits } from '../core/placement'
import {
  action,
  add,
  previewModel,
  preference,
  choose,
  get,
  note,
  replace,
  room,
  selected,
  set,
  useStore,
  view,
} from '../core/store'
import { download } from '../core/storage'
import { cost, totalLabel } from '../core/price'
import { Field, Palette, Seg, Select, Switch, Thumb } from './controls'

const cardPrices = new Map<string, string>()
function basePrice(sku: string) {
  if (commerce) return commerce.list[sku].price
  if (!cardPrices.has(sku)) cardPrices.set(sku, rub(cost(make(sku)).total))
  return cardPrices.get(sku)
}
function Catalog() {
  const phone = useStore((s) => s.mobile)
  const [query, search] = useState(''),
    [group, filter] = useState('Все'),
    [type, kind] = useState(''),
    [filters, toggle] = useState(false)
  const active = useStore((s) => selected(s) && productKey(selected(s)!))
  const added = useStore((s) => s.added)
  const tip = useStore((s) => s.catalogTip && !s.guide)
  const order = ['swing', 'dresser', 'desk', 'rack', 'bedside']
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : 100)
  const list = Object.entries(commerce?.list ?? (catalog as typeof catalog)) as [
    string,
    (typeof catalog)[string],
  ][]
  const filtered = list
    .sort(([a], [b]) => rank(a) - rank(b))
    .filter(
      ([key, e]) =>
        (group === 'Все' || (commerce?.list[key]?.category ?? groups[e.family]) === group) &&
        (!type || (type === 'fixed') === !!e.fixed) &&
        (e.name + ' ' + (commerce?.list[key]?.category ?? groups[e.family]))
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
  const rail = useRef<HTMLDivElement>(null)
  return (
    <>
      <div className="search">
        <Search />
        <input placeholder="Поиск мебели" value={query} onChange={(e) => search(e.target.value)} />
        <button
          title="Фильтры"
          className={filters || type ? 'link' : ''}
          onClick={() => toggle(!filters)}
        >
          <SlidersHorizontal />
        </button>
      </div>
      {filters && (
        <Select
          label="Тип"
          v={type}
          on={kind}
          options={{ '': 'Все', fixed: 'Готовые', custom: 'Настраиваемые' }}
        />
      )}
      <div className="categories">
        <div ref={rail}>
          {[
            'Все',
            ...(commerce
              ? [...new Set(Object.values(commerce.list).map((e) => e.category))]
              : Object.values(groups)),
          ].map((v) => (
            <button
              key={v}
              aria-pressed={group === v}
              onClick={(e) => {
                filter(v)
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <button
          aria-label="Другие категории"
          onClick={() => {
            const el = rail.current!
            el.scrollTo({
              left:
                el.scrollLeft + el.clientWidth >= el.scrollWidth - 3
                  ? 0
                  : el.scrollLeft + el.clientWidth * 0.8,
              behavior: 'smooth',
            })
          }}
        >
          <ChevronRight />
        </button>
      </div>
      {tip && (
        <small className="catalog-tip">
          {phone
            ? 'Нажмите для примерки · Плюс для добавления'
            : 'Нажмите для примерки или перетащите модель в комнату.'}
        </small>
      )}
      <div className="scroll cards">
        {filtered.map(([sku, e]) => (
          <div className={'card ' + (active === sku ? 'selected' : '')} key={sku}>
            <Thumb sku={sku} />
            <div>
              <button
                className="try-model"
                title={
                  'Примерить · ' + e.name + (e.fixed ? ' · Готовая модель' : ' · Настраиваемая модель')
                }
                data-catalog={phone ? undefined : sku}
                onClick={() => previewModel(sku)}
              >
                <strong>{e.name}</strong>
              </button>
              <small title={e.fixed ? 'Готовая модель' : 'Настраиваемая модель'}>
                {[e.w, e.h, e.d].map((n) => (n / 10).toLocaleString('ru-RU')).join(' × ')} см
              </small>
              <span className="card-price">
                {basePrice(sku)}
                {e.fixed && <LockKeyhole role="img" aria-label="Фиксированные размеры" />}
              </span>
            </div>
            <button
              type="button"
              className="quick-add"
              aria-label={'Добавить · ' + e.name}
              title="Добавить в комнату"
              onClick={() => add(sku)}
            >
              {added && productKey(added) === sku ? <Check /> : <Plus />}
            </button>
          </div>
        ))}
        {!filtered.length && (
          <p>
            Ничего не найдено.{' '}
            <button
              className="link"
              onClick={() => {
                filter('Все')
                kind('')
                search('')
              }}
            >
              Сбросить фильтры
            </button>
          </p>
        )}
      </div>
    </>
  )
}
function RoomPanel() {
  const {
    p: { room: r },
    detail,
    view: mode,
  } = useStore()
  const field = (k: keyof typeof roomLimits, label: string) => (
    <Field
      label={label}
      v={r[k]}
      min={roomLimits[k][0]}
      max={roomLimits[k][1]}
      on={(n) => room({ [k]: n })}
    />
  )
  if (detail >= 3) return <Layout />
  if (detail === 2)
    return (
      <>
        <h2>Отделка комнаты</h2>
        <Surfaces />
      </>
    )
  if (!detail)
    return (
      <>
        <h2>{mode === 'plan' || get().p.items.length ? 'Размеры комнаты' : 'Новая комната'}</h2>
        <div className="scroll">
          <p>
            {axisRect(r)
              ? 'Укажите размеры вашего помещения.'
              : 'Габариты меняют весь контур пропорционально по выбранной оси.'}
          </p>
          <section>
            {field('w', 'Длина')}
            {field('d', 'Ширина')}
            {field('h', 'Высота')}
          </section>
          <section>
            <h3>Площадь</h3>
            <b>{sqm(r)}</b>
            <small>Периметр · {fmt(perimeter(r))} мм</small>
          </section>
          <button
            className="menu"
            onClick={() => {
              view('plan')
              set({ detail: 1 })
            }}
          >
            Окна и двери
            <ChevronRight />
          </button>
          <button
            className="menu"
            onClick={() => {
              view('3d')
              set({ detail: 2 })
            }}
          >
            Отделка
            <ChevronRight />
          </button>
          {axisRect(r) && <Switch label="Ковёр" v={r.rug} on={(rug) => room({ rug })} />}
        </div>
      </>
    )
  return (
    <>
      <h2>Окна и двери</h2>
      <div className="scroll">
        <p>
          {mode === 'plan'
            ? 'Переместите проём на плане или введите точное положение.'
            : 'Переключитесь на план, чтобы перетащить проём.'}
        </p>
        <section>
          {r.openings.map((o, i) => {
            const change = (patch: Partial<typeof o>) =>
              room({ openings: r.openings.map((v) => (v === o ? { ...v, ...patch } : v)) })
            return (
              <details
                key={o.id}
                open={o.id === get().opening || undefined}
                onToggle={(e) => {
                  if (e.currentTarget.open) {
                    if (get().opening !== o.id) set({ opening: o.id })
                    if (o.type === 'door' && get().mobile)
                      e.currentTarget.scrollIntoView({ block: 'start' })
                  } else if (get().opening === o.id) set({ opening: '' })
                }}
              >
                <summary>{(o.type === 'door' ? 'Дверь' : 'Окно') + ' ' + (i + 1)}</summary>
                {[...r.obstacles, ...get().p.items].some((v) => blocks(v, o, r)) && (
                  <div className="opening-warning">
                    {o.type === 'door'
                      ? 'Мебель или препятствие мешает открыванию или проходу.'
                      : 'Проверьте проём. Рядом стоит мебель или препятствие.'}
                  </div>
                )}
                {o.type === 'door' && (
                  <div className="door-settings">
                    <h3>Открывание двери</h3>
                    <Seg
                      labels={['Внутрь', 'Наружу']}
                      index={o.swing === 'out' ? 1 : 0}
                      on={(i) => {
                        if (i !== Number(o.swing === 'out')) change({ swing: i ? 'out' : 'in' })
                      }}
                    />
                    <Select
                      label="Петли"
                      v={o.hinge ?? 'right'}
                      options={{ left: 'Слева', right: 'Справа' }}
                      on={(hinge) => change({ hinge })}
                    />
                    <small>Сторона петель указана из комнаты, лицом к двери.</small>
                    <button
                      className="wide draw"
                      onClick={() => {
                        set({ opening: o.id })
                        view(mode === 'plan' ? '3d' : 'plan')
                      }}
                    >
                      {mode === 'plan' ? 'Показать открытой в 3D' : 'Вернуться на план'}
                    </button>
                  </div>
                )}
                <Select
                  label="Стена"
                  v={o.wall}
                  options={Object.fromEntries(
                    edges(r).map((e) => [e.id, 'Стена ' + (e.i + 1) + ' · ' + fmt(e.length) + ' мм']),
                  )}
                  on={(wall) => change({ wall, offset: Math.min(o.offset, span(r, wall) - o.w) })}
                />
                <Field
                  label="От края"
                  v={o.offset}
                  min={0}
                  max={span(r, o.wall) - o.w}
                  on={(offset) => change({ offset })}
                />
                <Field
                  label="Ширина"
                  v={o.w}
                  min={350}
                  max={span(r, o.wall) - o.offset}
                  on={(w) => change({ w })}
                />
                <Field
                  label="Высота"
                  v={o.h}
                  min={o.type === 'door' ? 1700 : 350}
                  max={r.h - o.sill}
                  on={(h) => change({ h })}
                />
                {o.type === 'window' && (
                  <Field
                    label="Подоконник"
                    v={o.sill}
                    min={0}
                    max={r.h - o.h}
                    on={(sill) => change({ sill })}
                  />
                )}
                <button
                  className="wide"
                  onClick={() => room({ openings: r.openings.filter((v) => v !== o) })}
                >
                  <Trash2 />
                  Удалить проём
                </button>
              </details>
            )
          })}
          <div className="pair">
            <button className="wide" onClick={() => createOpening('window')}>
              <Plus />
              Окно
            </button>
            <button className="wide" onClick={() => createOpening('door')}>
              <Plus />
              Дверь
            </button>
          </div>
        </section>
      </div>
    </>
  )
}
function Surfaces() {
  const r = useStore((s) => s.p.room)
  return (
    <div className="scroll">
      {(get().panel === 'Отделка' && get().detail === 1
        ? (['floor', 'wall'] as const)
        : (['wall', 'floor'] as const)
      ).map((k) => {
        const label = k === 'wall' ? 'Стены' : 'Пол',
          t = k === 'wall' ? 'wallColor' : 'floorColor'
        return (
          <div key={k}>
            <Palette solid label={label} v={r[k]} on={(v) => room({ [k]: v, [t]: undefined })} />
            <label className="row">
              Свой цвет
              <input
                type="color"
                value={r[t] || finishes[r[k]][1]}
                onChange={(e) => room({ [t]: e.target.value })}
              />
            </label>
          </div>
        )
      })}
    </div>
  )
}
function Project() {
  const { p, quality, mobile, sound } = useStore()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="scroll">
      <button
        className="menu"
        aria-pressed="true"
        onClick={() => set({ sheet: true, id: '', preview: undefined, compact: false })}
      >
        <Folder />
        {mobile ? 'Мебель в комнате · ' + p.items.length : 'Состав проекта'}
        <ChevronRight />
      </button>
      {mobile && (
        <>
          <button className="wide" onClick={() => set({ dialog: 'Смета' })}>
            <Calculator />
            Смета · ≈ {totalLabel(p)}
          </button>
          <button className="wide" onClick={() => set({ dialog: 'Сохранить' })}>
            <Save />
            Сохранить проект
          </button>
          <button className="wide" aria-label="Обучение" onClick={startGuide}>
            <GraduationCap />
            Пройти обучение
          </button>
        </>
      )}
      <button className="wide" onClick={() => set({ dialog: 'Проекты' })}>
        <FolderOpen />
        Мои проекты
      </button>
      <button className="wide" onClick={() => set({ dialog: 'Новая комната' })}>
        <Plus />
        Новый проект
      </button>
      {mobile && (
        <button className="wide" onClick={() => set({ dialog: 'Очистка' })}>
          <Trash2 />
          Очистить комнату
        </button>
      )}
      {!commerce && (
        <button className="wide" onClick={() => set({ dialog: 'Демонстрация' })}>
          <Armchair />
          Демокомната
        </button>
      )}
      {commerce && (
        <p>
          Проект использует каталог «{commerce.store.site.name}». Откройте прежний JSON или ZIP без
          привязки к компании в демо Forma.
        </p>
      )}
      <section>
        <button className="wide" onClick={() => action('png')}>
          <Image />
          Снимок PNG
        </button>
        <button
          className="wide"
          onClick={() => download(p.name + '.json', JSON.stringify(p, null, 2), 'application/json')}
        >
          <FileJson />
          Экспорт JSON
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept=".json,.zip,application/json,application/zip,application/x-zip-compressed"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              try {
                const { readProject } = await import('../core/archive')
                replace(await readProject(file))
              } catch (e) {
                note(
                  commerce && e instanceof Error && e.message.length < 160
                    ? e.message
                    : 'Не удалось открыть проект. Выберите ZIP из конфигуратора или файл JSON.',
                )
              }
          }}
        />
        <button className="wide" onClick={() => input.current?.click()}>
          <Upload />
          Импорт ZIP или JSON
        </button>
      </section>
      <Switch label="Звуки интерфейса" v={sound} on={(value) => preference('sound', value)} />
      <Select
        label="Графика"
        v={quality}
        options={{ Авто: 'Авто', Низкое: 'Низкое', Среднее: 'Среднее', Высокое: 'Высокое' }}
        on={(quality) => set({ quality })}
      />
      <button className="wide" onClick={() => set({ dialog: 'Управление' })}>
        <HelpCircle />
        Управление и клавиши
      </button>
    </div>
  )
}
function Menu({ finish, example }: { finish: boolean; example: boolean }) {
  const { detail, sketch } = useStore()
  const options: [number, string, typeof Ruler][] = finish
    ? [
        [0, 'Стены', Layers],
        [1, 'Пол', Grid3X3],
      ]
    : [
        [3, 'Форма комнаты', Shapes],
        [0, 'Размеры', Ruler],
        [4, 'Стены и углы', Spline],
        [1, 'Окна и двери', Grid2X2],
        [5, 'Препятствия', Box],
        [2, 'Отделка', Layers],
      ]
  return (
    <div className="room-menu scroll">
      <p>
        {finish
          ? 'Выберите материалы для вашей комнаты.'
          : 'Выберите форму, затем уточните размеры на плане.'}
      </p>
      {options.map(([i, name, Icon]) => (
        <button
          key={i}
          className="menu"
          disabled={!!sketch}
          aria-pressed={i === (example ? 3 : get().mobile ? -1 : detail)}
          onClick={() => {
            if (finish) set({ detail: i, sheet: true, compact: false, id: '', preview: undefined })
            else showRoom(i)
          }}
        >
          <Icon />
          {name}
          <ChevronRight />
        </button>
      ))}
      <button className="menu bottom" disabled={!!sketch} onClick={() => set({ dialog: 'Очистка' })}>
        Начать с пустой комнаты
        <ChevronRight />
      </button>
    </div>
  )
}
export function Left({ example, hidden }: { example?: 'Комната' | 'Мебель'; hidden?: boolean }) {
  const panel = useStore((s) => example ?? s.panel)
  return (
    <aside hidden={hidden} data-panel={panel} className={'pane left' + (example ? ' guide-panel' : '')}>
      <h2>
        {panel}
        <button disabled={!!get().sketch} title="Свернуть" onClick={() => set({ panel: '' })}>
          <X />
        </button>
      </h2>
      {panel === 'Свет' ? (
        <LightingPanel />
      ) : panel === 'Мебель' ? (
        <Catalog />
      ) : panel === 'Проект' ? (
        <Project />
      ) : (
        <Menu finish={panel === 'Отделка'} example={!!example} />
      )}
    </aside>
  )
}
function Contents() {
  const { p, panel } = useStore()
  const project = panel === 'Проект'
  return (
    <>
      <h2>{project ? 'Ваш проект' : 'В комнате'}</h2>
      <div className="scroll list">
        {p.items.map((o) => (
          <button
            className="line"
            key={o.id}
            onClick={() => {
              choose(o.id)
              action('focus')
            }}
          >
            <Thumb sku={productKey(o)} />
            <div>
              <strong>
                {commerce
                  ? itemName(o)
                  : (
                      { wardrobe: 'Шкаф', desk: 'Стол', chest: 'Комод', wall: 'Полка' } as Record<
                        string,
                        string
                      >
                    )[family(o)] || catalog[o.sku].name}
              </strong>
              <small>{[o.w, o.d, o.h].map(fmt).join(' × ')} мм</small>
            </div>
            <strong>{rub(cost(o).total)}</strong>
          </button>
        ))}
        {!p.items.length && <p>Выберите мебель из каталога, чтобы добавить её в комнату.</p>}
        {!project && (
          <>
            <button className="row" onClick={() => set({ dialog: 'Смета' })}>
              Предварительно<strong>{totalLabel(p)}</strong>
            </button>
            <button className="menu" onClick={() => set({ panel: 'Комната', detail: 0, dims: true })}>
              Настроить комнату
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {project ? (
        <footer>
          <small>Предварительная стоимость</small>
          <b>{totalLabel(p)}</b>
          <button className="wide primary" onClick={() => set({ dialog: 'Сохранить' })}>
            Сохранить проект
          </button>
          {!get().mobile && (
            <button
              className="wide"
              onClick={() => download(p.name + '.json', JSON.stringify(p, null, 2), 'application/json')}
            >
              Экспортировать
            </button>
          )}
        </footer>
      ) : (
        <button className="menu bottom" onClick={() => set({ dialog: 'Очистка' })}>
          Начать с пустой комнаты
          <ChevronRight />
        </button>
      )}
    </>
  )
}
export function Right() {
  const s = useStore()
  const roomTab = s.panel === 'Комната' || s.panel === 'Отделка'
  if (selected(s)) return <Inspector />
  return (
    <aside className="pane right" data-room={roomTab || undefined}>
      {s.mobile && roomTab && <Grip room />}
      <button
        className="fold"
        hidden={!!s.sketch}
        title={s.mobile && s.panel ? 'Назад' : 'Закрыть панель'}
        onClick={() => set({ compact: true, sheet: false, preview: undefined })}
      >
        {s.mobile && s.panel ? <ChevronLeft /> : <X />}
      </button>
      {s.mobile && s.panel === 'Комната' && s.info && (
        <small role="status" className="plan-info">
          {s.info}
        </small>
      )}
      {roomTab ? (
        <>
          {s.panel === 'Комната' ? (
            <RoomPanel />
          ) : (
            <>
              <h2>Отделка комнаты</h2>
              <Surfaces />
            </>
          )}
          {!s.sketch && (
            <button
              className="wide primary"
              onClick={() => {
                complete()
                if (s.mobile && !s.detail && s.panel === 'Комната') set({ panel: 'Мебель' })
              }}
            >
              {s.detail || s.panel === 'Отделка' ? (
                'Готово'
              ) : (
                <>
                  <span>Добавить мебель</span>
                  <span hidden>К мебели</span>
                </>
              )}
            </button>
          )}
        </>
      ) : (
        <Contents />
      )}
    </aside>
  )
}
