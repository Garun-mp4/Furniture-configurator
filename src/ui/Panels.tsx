import { useRef, useState } from 'react'
import {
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
} from 'lucide-react'
import { Inspector } from './Inspector'
import { Ruler, Grid2X2, Layers, Folder, Grid3X3 } from 'lucide-react'
import { catalog, groups, make, limits, normalize, family } from '../core/catalog'
import { uid, span, finishes, fmt, rub, type Opening } from '../core/model'
import { roomLimits, validOpening } from '../core/placement'
import {
  action,
  add,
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
import { download, parse } from '../core/storage'
import { cost, total } from '../core/price'
import { Field, Palette, Select, Switch, Thumb } from './controls'

function Catalog() {
  const [query, search] = useState(''),
    [group, filter] = useState('Все'),
    [type, kind] = useState(''),
    [filters, toggle] = useState(false)
  const active = useStore((s) => s.preview || selected(s)?.sku)
  const order = ['swing', 'dresser', 'desk', 'rack', 'bedside']
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : 100)
  const list = Object.entries(catalog)
    .sort(([a], [b]) => rank(a) - rank(b))
    .filter(
      ([, e]) =>
        (group === 'Все' || groups[e.family] === group) &&
        (!type || (type === 'fixed') === !!e.fixed) &&
        (e.name + ' ' + groups[e.family]).toLowerCase().includes(query.trim().toLowerCase()),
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
          {['Все', ...Object.values(groups)].map((v) => (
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
      <div className="scroll cards">
        {list.map(([sku, e]) => (
          <button
            className={'card ' + (active === sku ? 'selected' : '')}
            key={sku}
            title={'Посмотреть · ' + e.name}
            onClick={() => set({ preview: sku, sheet: true, edit: false, id: '', compact: false })}
          >
            <Thumb sku={sku} />
            <div>
              <strong>{e.name}</strong>
              <small>{e.fixed ? 'Готовый' : 'Настраиваемый'}</small>
            </div>
            <ChevronRight />
          </button>
        ))}
        {!list.length && (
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
function createOpening(type: Opening['type']) {
  const r = get().p.room
  for (const wall of ['back', 'left', 'right', 'front'] as const) {
    for (let offset = 60; offset <= span(r, wall) - 880; offset += 50) {
      const o: Opening = {
        type,
        wall,
        offset,
        id: uid(),
        w: 880,
        sill: type === 'door' ? 0 : 700,
        h: type === 'door' ? 2050 : 1300,
      }
      if (validOpening(o, r)) {
        room({ openings: [...r.openings, o] })
        set({ opening: o.id })
        return
      }
    }
  }
  note('Нет места для проёма')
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
          <p>Укажите размеры вашего помещения.</p>
          <section>
            {field('w', 'Длина')}
            {field('d', 'Ширина')}
            {field('h', 'Высота')}
          </section>
          <section>
            <h3>Площадь</h3>
            <b>{((r.w * r.d) / 1e6).toLocaleString('ru-RU')} м²</b>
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
          <Switch label="Ковёр" v={r.rug} on={(rug) => room({ rug })} />
        </div>
      </>
    )
  return (
    <>
      <h2>Окна и двери</h2>
      <div className="scroll">
        <p>Переместите проём на плане или введите точное положение.</p>
        <section>
          {r.openings.map((o, i) => {
            const change = (patch: Partial<Opening>) =>
              room({ openings: r.openings.map((v) => (v === o ? { ...v, ...patch } : v)) })
            return (
              <details
                key={o.id}
                open={o.id === get().opening || undefined}
                onToggle={(e) => {
                  if (e.currentTarget.open && get().opening !== o.id) set({ opening: o.id })
                }}
              >
                <summary>{(o.type === 'door' ? 'Дверь' : 'Окно') + ' ' + (i + 1)}</summary>
                <Select
                  label="Стена"
                  v={o.wall}
                  options={{ back: 'Задняя', left: 'Левая', front: 'Передняя', right: 'Правая' }}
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
  const { p, quality } = useStore()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="scroll">
      <button
        className="menu"
        aria-pressed="true"
        onClick={() => set({ sheet: true, id: '', preview: '', compact: false })}
      >
        <Folder />
        Состав проекта
        <ChevronRight />
      </button>
      <button className="wide" onClick={() => set({ dialog: 'Проекты' })}>
        <FolderOpen />
        Мои проекты
      </button>
      <button className="wide" onClick={() => set({ dialog: 'Новая комната' })}>
        <Plus />
        Новый проект
      </button>
      <button className="wide" onClick={() => set({ dialog: 'Демонстрация' })}>
        <Armchair />
        Демокомната
      </button>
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
          accept=".json,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              try {
                if (file.size > 2000000) throw Error()
                replace(parse(await file.text()))
              } catch {
                note('Не удалось открыть проект. Проверьте файл JSON.')
              }
          }}
        />
        <button className="wide" onClick={() => input.current?.click()}>
          <Upload />
          Импорт JSON
        </button>
      </section>
      <Select
        label="Графика"
        v={quality}
        options={{ Авто: 'Авто', Низкое: 'Низкое', Среднее: 'Среднее', Высокое: 'Высокое' }}
        on={(quality) => set({ quality })}
      />
      <button className="wide" onClick={() => set({ dialog: 'Управление' })}>
        <HelpCircle />
        Обучение и клавиши
      </button>
    </div>
  )
}
function Menu() {
  const { panel, detail } = useStore()
  const finish = panel === 'Отделка'
  const options = finish ? ['Стены', 'Пол'] : ['Размеры', 'Окна и двери', 'Отделка']
  return (
    <>
      <p>
        {finish
          ? 'Выберите материалы для вашей комнаты.'
          : 'Настройте пространство под реальные размеры.'}
      </p>
      {options.map((name, i) => (
        <button
          className="menu"
          key={name}
          aria-pressed={i === detail}
          onClick={() => {
            set({
              detail: i,
              sheet: true,
              compact: false,
              id: '',
              preview: '',
              opening: i === 1 ? get().p.room.openings[0]?.id || '' : '',
            })
            if (!finish) view(i === 2 ? '3d' : 'plan')
          }}
        >
          {finish ? i ? <Grid3X3 /> : <Layers /> : [<Ruler />, <Grid2X2 />, <Layers />][i]}
          {name}
          <ChevronRight />
        </button>
      ))}
      <button className="menu bottom" onClick={() => set({ dialog: 'Очистка' })}>
        Начать с пустой комнаты
        <ChevronRight />
      </button>
    </>
  )
}
export function Left() {
  const panel = useStore((s) => s.panel)
  return (
    <aside className="pane left">
      <h2>
        {panel}
        <button title="Свернуть" onClick={() => set({ panel: '' })}>
          <X />
        </button>
      </h2>
      {panel === 'Мебель' ? <Catalog /> : panel === 'Проект' ? <Project /> : <Menu />}
    </aside>
  )
}
function Preview({ sku }: { sku: string }) {
  const [o, update] = useState(() => make(sku)),
    e = catalog[sku]
  const [a, b, c, d, f, g] = limits[family(o)]
  return (
    <>
      <h2>{e.name}</h2>
      <div className="scroll preview">
        <Thumb sku={sku} />
        <p>
          {e.fixed
            ? 'Готовая модель с фиксированными размерами.'
            : 'Настраиваемая модель. Размеры и отделку можно изменить.'}
        </p>
        {e.fixed ? (
          [o.w, o.h, o.d].map(fmt).join(' × ') + ' мм'
        ) : (
          <>
            <Field label="Ширина" v={o.w} min={a} max={b} on={(w) => update(normalize({ ...o, w }))} />
            <Field label="Высота" v={o.h} min={c} max={d} on={(h) => update(normalize({ ...o, h }))} />
            <Field label="Глубина" v={o.d} min={f} max={g} on={(d) => update(normalize({ ...o, d }))} />
          </>
        )}
      </div>
      <footer>
        <small>Стоимость изделия</small>
        <b>{rub(cost(o).total)}</b>
        <button className="wide primary" onClick={() => add(sku, o, true)}>
          Добавить в комнату
        </button>
      </footer>
    </>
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
            <Thumb sku={o.sku} />
            <div>
              <strong>
                {(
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
              Предварительно<strong>{rub(total(p))}</strong>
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
          <b>{rub(total(p))}</b>
          <button className="wide primary" onClick={() => set({ dialog: 'Сохранить' })}>
            Сохранить проект
          </button>
          <button
            className="wide"
            onClick={() => download(p.name + '.json', JSON.stringify(p, null, 2), 'application/json')}
          >
            Экспортировать
          </button>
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
    <aside className="pane right">
      <button
        className="fold"
        title="Закрыть панель"
        onClick={() => set({ compact: true, sheet: false, preview: '' })}
      >
        <X />
      </button>
      {s.preview ? (
        <Preview key={s.preview} sku={s.preview} />
      ) : roomTab ? (
        <>
          {s.panel === 'Комната' ? (
            <RoomPanel />
          ) : (
            <>
              <h2>Отделка комнаты</h2>
              <Surfaces />
            </>
          )}
          <button className="wide primary" onClick={() => set({ panel: 'Мебель', sheet: false })}>
            {s.detail || s.panel === 'Отделка' ? 'Готово' : 'Добавить мебель'}
          </button>
        </>
      ) : (
        <Contents />
      )}
    </aside>
  )
}
