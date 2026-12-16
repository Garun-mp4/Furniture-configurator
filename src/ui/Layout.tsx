import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  LockKeyhole,
  LockKeyholeOpen,
  PenLine,
  Plus,
  RotateCw,
  Trash2,
  Undo2,
  X,
  ScanLine,
  Box,
  Cylinder,
  Heater,
  Columns2,
  PanelsTopLeft,
  Square,
  RectangleHorizontal,
} from 'lucide-react'
import { fmt, kinds, clamp, type Point, type Room, type Obstacle } from '../core/model'
import {
  bevel,
  cornerAngle,
  dist,
  divide,
  edge,
  edges,
  editRecess,
  extent,
  flatten,
  insertRecess,
  lock,
  moveCorner,
  moveWall,
  next,
  perimeter,
  recess,
  removeCorner,
  setAngle,
  setLength,
  sqm,
  templates,
  type Edge,
} from '../core/outline'
import { aligned, nearestWall } from '../core/placement'
import {
  adjustObstacle,
  addObstacle,
  addExact,
  addPoint,
  applyPreset,
  createOpening,
  finishSketch,
  rotatePlan,
  startSketch,
  undoPoint,
} from '../core/layout'
import { get, note, room, set, useStore } from '../core/store'
import { sketchPreview } from '../core/sketch'
import { Field, Switch } from './controls'

function Stats({ r }: { r: Room }) {
  return (
    <div className="plan-stats">
      <div>
        <small>Площадь</small>
        <strong>{sqm(r)}</strong>
      </div>
      <div>
        <small>Периметр</small>
        <strong>{(perimeter(r) / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} м</strong>
      </div>
    </div>
  )
}
function Shapes() {
  const r = useStore((s) => s.p.room)
  const c = extent(r.vertices)
  const active = Object.entries(templates).find(
    ([, pts]) =>
      r.vertices.length === pts.length &&
      pts.every(
        ([x, z], i) =>
          Math.abs(r.vertices[i].x - c.left - x * r.w) < 0.01 &&
          Math.abs(r.vertices[i].z - c.back - z * r.d) < 0.01,
      ),
  )?.[0]
  return (
    <>
      <h2>Форма комнаты</h2>
      <div className="scroll">
        <p>Выберите основу. Размеры каждой стены можно уточнить на плане.</p>
        <button className="wide draw" onClick={startSketch}>
          <PenLine />
          Нарисовать свою форму
        </button>
        <div className="presets">
          {Object.entries(templates).map(([name, pts]) => (
            <button
              key={name}
              aria-pressed={active === name}
              onClick={() => {
                applyPreset(name)
              }}
            >
              <svg viewBox="-4 -4 88 64" aria-hidden="true">
                <polygon points={pts.map(([x, z]) => x * 80 + ',' + z * 56).join(' ')} />
              </svg>
              {name}
            </button>
          ))}
        </div>

        <div className="pair">
          <button className="wide" onClick={() => rotatePlan(false)}>
            <RotateCw />
            На 90°
          </button>
          <button className="wide" onClick={() => rotatePlan(true)}>
            <FlipHorizontal2 />
            Отразить
          </button>
        </div>
        <Stats r={r} />
        {r.openings.length + r.obstacles.length + get().p.items.length > 0 && (
          <small>
            Мебель и проёмы сохранятся. Если потребуется, редактор подберёт им новое место. Действие
            можно отменить.
          </small>
        )}
      </div>
    </>
  )
}
function Nudge({ on }: { on: (p: Point) => void }) {
  const [step, move] = useState(10)
  return (
    <div className="nudge">
      <select aria-label="Шаг смещения" value={step} onChange={(e) => move(+e.target.value)}>
        {[1, 10, 50, 100].map((v) => (
          <option key={v} value={v}>
            {v} мм
          </option>
        ))}
      </select>
      <button title="Сдвинуть влево" onClick={() => on({ x: -step, z: 0 })}>
        <ArrowLeft />
      </button>
      <button title="Сдвинуть вверх" onClick={() => on({ x: 0, z: -step })}>
        <ArrowUp />
      </button>
      <button title="Сдвинуть вниз" onClick={() => on({ x: 0, z: step })}>
        <ArrowDown />
      </button>
      <button title="Сдвинуть вправо" onClick={() => on({ x: step, z: 0 })}>
        <ArrowRight />
      </button>
    </div>
  )
}
function SketchPanel() {
  const { sketch: s, square, p } = useStore()
  if (!s) return null
  const v = s.points,
    n = v.length,
    preview = sketchPreview(s),
    last = v.at(-1),
    c = extent(p.room.vertices)
  function adjust(patch: Partial<NonNullable<typeof s>>) {
    set({ sketch: { ...s!, ...patch } })
  }
  function transfer(
    patch: Pick<NonNullable<typeof s>, 'keepFurniture' | 'skipOpenings' | 'skipObstacles'>,
  ) {
    set({ sketch: { ...s!, ...patch }, info: '' })
  }
  return (
    <>
      <h2>Свой контур</h2>
      <div className="scroll sketch-panel">
        {(p.items.length > 0 || p.room.rug) && (
          <Switch
            label={p.items.length ? 'Перенести мебель' : 'Перенести ковёр'}
            v={!!s.keepFurniture}
            on={(keepFurniture) => transfer({ keepFurniture })}
          />
        )}
        {s.close ? (
          <>
            <h3>Зазор {fmt(dist(v[0], last!))} мм</h3>
            <p>
              Совместить последнюю точку с первой? Длина последней стены изменится с{' '}
              {fmt(dist(v[n - 2], last!))} до {fmt(dist(v[n - 2], v[0]))} мм.
            </p>

            <button className="wide" onClick={undoPoint}>
              Исправить вручную
            </button>
          </>
        ) : (
          <>
            <p>
              {!n
                ? 'Поставьте первую точку на плане или начните от центра.'
                : 'Укажите угол или введите длину и направление. Для завершения нажмите первую точку.'}
            </p>
            {!n ? (
              <button className="wide" onClick={() => addPoint(c)}>
                <Plus />
                Начать от центра
              </button>
            ) : (
              <>
                <div className="row">
                  <strong>Стена {n}</strong>
                  <small>Точек на плане · {n}</small>
                </div>
                <div className="directions">
                  {[180, 270, 90, 0].map((a, i) => (
                    <button
                      key={a}
                      title={['Влево', 'Вверх', 'Вниз', 'Вправо'][i]}
                      aria-pressed={s.angle === a}
                      onClick={() => adjust({ angle: a, hover: undefined })}
                    >
                      {[<ArrowLeft />, <ArrowUp />, <ArrowDown />, <ArrowRight />][i]}
                    </button>
                  ))}
                </div>
                <div className="row">
                  Длина стены
                  <label className="number">
                    <input
                      aria-label="Новая стена"
                      aria-invalid={!!s.length && !!preview.issue}
                      type="number"
                      placeholder="—"
                      inputMode="numeric"
                      value={s.length}
                      onChange={(e) => adjust({ length: e.target.value, hover: undefined })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') addExact()
                      }}
                    />
                    мм
                  </label>
                </div>
                <Field
                  label="Направление"
                  unit="°"
                  slider={false}
                  min={0}
                  max={360}
                  v={s.angle}
                  on={(angle) => adjust({ angle, hover: undefined })}
                />
                <button className="wide" onClick={addExact} disabled={!s.length || !!preview.issue}>
                  <Plus />
                  Провести стену
                </button>
                <small>
                  {s.length
                    ? 'Перед замыканием проведите стену или очистите поле длины.'
                    : '0° вправо, 90° вниз. Можно ввести длину с клавиатуры и нажать Enter.'}
                </small>
              </>
            )}
            <Switch label="Привязка к углам" v={square} on={(square) => set({ square })} />
          </>
        )}
        {p.room.openings.length > 0 && (
          <Switch
            label="Перенести окна и двери"
            v={!s.skipOpenings}
            on={(keep) => transfer({ skipOpenings: !keep })}
          />
        )}
        {p.room.obstacles.length > 0 && (
          <Switch
            label="Перенести препятствия"
            v={!s.skipObstacles}
            on={(keep) => transfer({ skipObstacles: !keep })}
          />
        )}
        {!s.close && (
          <button className="wide" disabled={!n} onClick={undoPoint}>
            <Undo2 />
            Убрать точку
          </button>
        )}
      </div>
      <div className="pair">
        <button className="wide" onClick={() => set({ sketch: undefined })}>
          <X />
          Отмена
        </button>
        <button
          className="wide primary"
          disabled={n < 3 || !!s.length || (preview.closing && !!preview.issue)}
          onClick={() => finishSketch(!!s.close)}
        >
          <Check />
          {s.close ? 'Исправить и замкнуть' : 'Замкнуть'}
        </button>
      </div>
    </>
  )
}
function EdgeEditor({ r, e }: { r: Room; e: Edge }) {
  const square = useStore((s) => s.square)
  const f = recess(r, e)
  const [split, to] = useState(Math.round(e.length / 2))
  function cut(sign: number) {
    const w = Math.min(Math.round(e.length * 0.48), 2200)
    if (e.length - w < 160) {
      note('Выберите более длинную стену.')
      return
    }
    const t = (e.length - w) / 2
    const proposed = insertRecess(r, e, t, w, sign * Math.min(600, Math.round(Math.min(r.w, r.d) * 0.2)))
    if (room(proposed)) set({ target: { kind: 'wall', id: proposed.vertices[e.i + 2].id } })
  }
  const modify = (w: number, t: number, d: number) => {
    if (f) room(editRecess(r, f, t, w, d))
  }
  return (
    <>
      <div className="edge-title">
        <h3>Стена {e.i + 1}</h3>
        <button className="link" aria-pressed={e.locked} onClick={() => room(lock(r, e.id))}>
          {e.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
          {e.locked ? 'Открепить' : 'Закрепить'}
        </button>
      </div>
      {f ? (
        <>
          <h3>{f.depth < 0 ? 'Ниша' : 'Выступ'}</h3>
          <Field
            label="Ширина"
            v={f.width}
            min={80}
            max={Math.floor(f.full - f.offset - 80)}
            on={(w) => modify(w, f.offset, f.depth)}
          />
          <Field
            label="Глубина"
            v={Math.abs(f.depth)}
            min={80}
            max={Math.max(r.d, r.w)}
            on={(d) => modify(f.width, f.offset, Math.sign(f.depth) * d)}
          />
          <Field
            label="От начала"
            v={f.offset}
            min={80}
            max={Math.floor(f.full - f.width - 80)}
            on={(t) => modify(f.width, t, f.depth)}
          />
          <Field
            label="От конца"
            v={f.full - f.offset - f.width}
            min={80}
            max={Math.floor(f.full - f.width - 80)}
            on={(t) => modify(f.width, f.full - t - f.width, f.depth)}
          />
          <small>
            Потяните синюю стену вдоль контура, чтобы сдвинуть {f.depth < 0 ? 'нишу' : 'выступ'}. Поперёк
            — изменить глубину.
          </small>
          <button
            className="wide"
            onClick={() => {
              if (room(flatten(r, f))) set({ target: undefined })
            }}
          >
            <Trash2 />
            {f.depth < 0 ? 'Убрать нишу' : 'Убрать выступ'}
          </button>
        </>
      ) : (
        <>
          <Field
            label="Длина стены"
            v={e.length}
            min={80}
            max={21214}
            on={(v) => room(setLength(r, e, v, square))}
          />
          <small>
            Потяните стену на плане или задайте длину. Замок защищает длину от случайных изменений.
          </small>
          <div className="pair">
            <button className="wide" onClick={() => room(moveWall(r, e, -10))}>
              Наружу 10 мм
            </button>
            <button className="wide" onClick={() => room(moveWall(r, e, 10))}>
              Внутрь 10 мм
            </button>
          </div>
          <button className="wide" onClick={() => cut(1)}>
            <Plus />
            Добавить выступ
          </button>
          <button className="wide" onClick={() => cut(-1)}>
            <Plus />
            Добавить нишу
          </button>
        </>
      )}
      {e.length >= 160 && (
        <details>
          <summary>Разделить стену</summary>
          <Field label="От начала стены" v={split} min={80} max={Math.floor(e.length - 80)} on={to} />
          <button
            className="wide"
            onClick={() => {
              const v = divide(r, e, clamp(split, 80, e.length - 80))
              if (room(v)) set({ target: { kind: 'corner', id: v.vertices[e.i + 1].id }, square: false })
            }}
          >
            Добавить точку
          </button>
        </details>
      )}
      <div className="pair">
        <button className="wide" onClick={() => createOpening('window', e.id)}>
          <Plus />
          Окно
        </button>
        <button className="wide" onClick={() => createOpening('door', e.id)}>
          <Plus />
          Дверь
        </button>
      </div>
    </>
  )
}
function Corner({ r, e }: { r: Room; e: Edge }) {
  const square = useStore((s) => s.square),
    prev = next(edges(r), e.i - 1)
  const max = Math.floor(Math.min(prev.length, e.length) - 80)
  const [size, resize] = useState(Math.min(400, max))
  const shift = (p: Point) => room(moveCorner(r, e, { x: e.a.x + p.x, z: e.a.z + p.z }, square))
  return (
    <>
      <h3>Угол {e.i + 1}</h3>
      <Field
        label="Внутренний угол"
        v={cornerAngle(r, e)}
        min={10}
        max={350}
        unit="°"
        on={(v) => room(setAngle(r, e, v))}
      />
      <small>Для точного смещения выберите шаг и нажмите стрелку.</small>
      <Nudge on={shift} />
      {max >= 80 && (
        <>
          <Field label="Отступ скоса" min={80} max={max} v={Math.min(max, size)} on={resize} />
          <button className="wide" onClick={() => room(bevel(r, e, Math.min(max, size)))}>
            <ScanLine />
            Сделать скос
          </button>
        </>
      )}
      <button
        className="wide"
        disabled={r.vertices.length <= 3}
        onClick={() => {
          if (room(removeCorner(r, e))) set({ target: undefined })
        }}
      >
        <Trash2 />
        Удалить угол
      </button>
    </>
  )
}
function Walls() {
  const {
      p: { room: r },
      target,
      square,
    } = useStore(),
    list = edges(r)
  const e = target ? edge(r, target.id) : undefined
  const choose = (e: Edge, corner = false) =>
    set({ target: { kind: corner ? 'corner' : 'wall', id: e.id } })
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [target?.id, target?.kind])
  return (
    <>
      <h2>Стены и углы</h2>
      <div ref={scroll} className="scroll">
        <div className="pair">
          <button className="wide" onClick={() => rotatePlan(false)}>
            <RotateCw />
            На 90°
          </button>
          <button className="wide" onClick={() => rotatePlan(true)}>
            <FlipHorizontal2 />
            Отразить
          </button>
        </div>
        {e ? (
          <>
            <div className="wall-skip">
              <button title="Предыдущая стена" onClick={() => choose(next(list, e.i - 1))}>
                <ChevronLeft />
              </button>
              <button aria-pressed={target?.kind === 'wall'} onClick={() => choose(e)}>
                Стена
              </button>
              <button aria-pressed={target?.kind === 'corner'} onClick={() => choose(e, true)}>
                Угол
              </button>
              <button title="Следующая стена" onClick={() => choose(next(list, e.i + 1))}>
                <ChevronRight />
              </button>
            </div>
            {target?.kind === 'corner' ? (
              <Corner key={e.id} r={r} e={e} />
            ) : (
              <EdgeEditor key={e.id} r={r} e={e} />
            )}
          </>
        ) : (
          <p>
            Выберите стену или угол на плане. Потяните за точку, чтобы изменить контур. Нажмите на размер
            для точного ввода.
          </p>
        )}
        <Switch label="Сохранять прямые углы" v={square} on={(square) => set({ square })} />
        <Stats r={r} />
        {list.map((v) => (
          <button key={v.id} className="row edge-row" aria-pressed={e === v} onClick={() => choose(v)}>
            Стена {v.i + 1}
            {v.locked && <LockKeyhole />}
            <strong>{fmt(v.length)} мм</strong>
            <ChevronRight />
          </button>
        ))}
      </div>
    </>
  )
}
const icons = {
  column: Box,
  round: Cylinder,
  duct: Columns2,
  pipe: Square,
  radiator: Heater,
  sill: RectangleHorizontal,
  partition: PanelsTopLeft,
}
function Obstacles() {
  const {
      p: { room: r },
      target,
    } = useStore(),
    c = extent(r.vertices)
  const a = r.obstacles.find((v) => v.id === target?.id)
  const round = a && (a.kind === 'pipe' || a.kind === 'round')
  const update = (patch: Partial<Obstacle>) => a && adjustObstacle(a, patch)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [a?.id])
  return (
    <>
      <h2>{a ? kinds[a.kind] : 'Препятствия'}</h2>
      <div className="scroll" ref={scroll}>
        {a ? (
          <>
            <button className="link" onClick={() => set({ target: undefined })}>
              <ChevronLeft />
              Все препятствия
            </button>
            <Field
              label={round ? 'Диаметр' : 'Ширина'}
              v={a.w}
              min={20}
              max={Math.max(r.w, r.d)}
              on={(w) => update({ w })}
            />
            {!round && (
              <Field
                label="Глубина"
                min={20}
                max={Math.max(r.w, r.d)}
                v={a.d}
                on={(d) => update({ d })}
              />
            )}
            <Field label="Высота" v={a.h} min={20} max={r.h - a.y} on={(h) => update({ h })} />
            <Field label="От пола" v={a.y} min={0} max={r.h - a.h} on={(y) => update({ y })} />
            {!round && (
              <Field
                label="Поворот"
                v={a.angle}
                min={0}
                max={360}
                unit="°"
                on={(angle) => update({ angle })}
              />
            )}
            <Field
              label="Центр по X"
              v={a.x - c.left}
              min={0}
              max={r.w}
              on={(x) => update({ x: c.left + x })}
            />
            <Field
              label="Центр по Z"
              v={a.z - c.back}
              min={0}
              max={r.d}
              on={(z) => update({ z: c.back + z })}
            />
            <Nudge on={(p) => update({ x: a.x + p.x, z: a.z + p.z })} />
            <button className="wide" onClick={() => update(aligned(a, nearestWall(a, r).e))}>
              К ближайшей стене
            </button>
            <button
              className="wide"
              onClick={() => {
                if (room({ obstacles: r.obstacles.filter((v) => v !== a) })) set({ target: undefined })
              }}
            >
              <Trash2 />
              Удалить препятствие
            </button>
          </>
        ) : (
          <>
            <p>
              Добавьте элемент и перетащите его на плане. Мебель учитывает положение и высоту
              препятствий.
            </p>
            <div className="presets obstacle-options">
              {(Object.keys(kinds) as Obstacle['kind'][]).map((k) => {
                const Icon = icons[k]
                return (
                  <button key={k} onClick={() => addObstacle(k)}>
                    <Icon />
                    {kinds[k]}
                  </button>
                )
              })}
            </div>
            {r.obstacles.map((v, i) => (
              <button
                key={v.id}
                className="menu"
                onClick={() => set({ target: { id: v.id, kind: 'obstacle' } })}
              >
                {kinds[v.kind]} {i + 1}
                <ChevronRight />
              </button>
            ))}
          </>
        )}
      </div>
    </>
  )
}
export function Layout() {
  const { sketch, detail } = useStore()
  return sketch ? <SketchPanel /> : detail === 3 ? <Shapes /> : detail === 4 ? <Walls /> : <Obstacles />
}
