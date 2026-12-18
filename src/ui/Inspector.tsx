import { ItemHeading } from './Mobile'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  Copy,
  Focus,
  X,
  RotateCcw,
  Trash2,
  ClipboardPaste,
  Scan,
  Layers,
} from 'lucide-react'
import {
  baseHeight,
  capacity,
  catalog,
  doorRange,
  doorsFor,
  drawerLimit,
  family,
  inner,
  isChest,
  isRack,
  isTable,
  limits,
  resizeOne,
  resizeSections,
  shelfSpace,
} from '../core/catalog'
import {
  cancelPreview,
  resetItem,
  change,
  choose,
  set,
  useStore,
  action,
  note,
  add,
  drop,
  selected,
} from '../core/store'
import { palette, hardwareChoices } from '../platform/products'
import { fmt, rub, finishes, type Item, type Section } from '../core/model'
import { axisRect, extent, edges, edge } from '../core/outline'
import {
  distances,
  wallGap,
  nearestWall,
  aligned,
  fitOptions,
  blocked,
  problem,
} from '../core/placement'
import { cost } from '../core/price'
import { Field, Count, Seg, Switch, Select, Palette, Thumb } from './controls'
import { closed } from '../scene/furniture'
import { offer, productKey, commerce, itemName } from '../core/commerce'
import { dimension } from '../platform/products'

function Dimensions({ o }: { o: Item }) {
  const p = offer(o)
  const ranges = p ? (['w', 'h', 'd'] as const).map((a) => dimension(p, a, o.variant)) : null
  const [a, b, c, d, e, f] = ranges ? ranges.flatMap((r) => [r.min, r.max]) : limits[family(o)]
  function size(k: 'w' | 'h' | 'd', n: number) {
    const next = { ...o, [k]: n }
    if (k === 'h')
      next.sections = o.sections.map((s) => ({
        ...s,
        shelves: s.shelves.map((v) => (v * inner(next)) / inner(o)),
      }))
    change(next)
  }
  return (
    <section>
      <h3 className="size-title">Габариты</h3>
      <Field
        label={isTable(o) ? 'Длина' : 'Ширина'}
        v={o.w}
        min={a}
        max={b}
        step={ranges?.[0].step}
        on={(v) => size('w', v)}
      />
      <Field label="Высота" v={o.h} min={c} max={d} step={ranges?.[1].step} on={(v) => size('h', v)} />
      <Field
        label={isTable(o) ? 'Ширина' : 'Глубина'}
        v={o.d}
        min={e}
        max={f}
        step={ranges?.[2].step}
        on={(v) => size('d', v)}
      />
    </section>
  )
}
function Sections({ o }: { o: Item }) {
  const pose = useStore((s) => s.pose)
  const i = Math.min(o.sections.length - 1, Math.max(0, pose.section)),
    s = o.sections[i]
  const space = shelfSpace(o, s)
  const edit = (patch: Partial<Section>) =>
    change({ sections: o.sections.map((v, j) => (j === i ? { ...v, ...patch } : v)) })
  const pick = (section: number) => set({ pose: { ...pose, inside: true, section } })
  const widths = o.sections.map((v) => v.width)
  return (
    <section id="sections">
      <h3>Наполнение</h3>
      <div className="choices">
        {o.sections.map((_, j) => (
          <button key={j} aria-pressed={i === j} onClick={() => pick(j)}>
            № {j + 1}
          </button>
        ))}
      </div>
      {widths.length > 1 && (
        <Field
          label="Ширина секции"
          v={s.width}
          min={230}
          max={o.w - (widths.length + 1) * o.t - 230 * (widths.length - 1)}
          on={(v) => {
            const next = resizeOne(widths, i, v, 230)
            change({ sections: o.sections.map((s, j) => ({ ...s, width: next[j] })) })
          }}
        />
      )}
      <Count
        label="Полки"
        v={s.shelves.length}
        min={0}
        max={Math.min(space.max, offer(o)?.shelves ?? 12)}
        on={(n) => edit({ shelves: Array(n).fill(0) })}
      />
      {s.shelves.length > 0 && (
        <>
          <Select
            label="Тип полок"
            v={s.kind}
            options={{ board: 'Обычные', glass: 'Стекло', half: 'Узкие' }}
            on={(kind) => edit({ kind })}
          />
          <details>
            <summary>Высота полок от дна</summary>
            {s.shelves.map((y, j) => (
              <Field
                key={j}
                label={'Полка ' + (j + 1)}
                min={Math.ceil((s.shelves[j - 1] ?? space.start) + 100)}
                max={Math.floor((s.shelves[j + 1] ?? space.end) - 100)}
                v={y}
                on={(v) => edit({ shelves: s.shelves.map((h, k) => (k === j ? v : h)) })}
              />
            ))}
            <button className="link" onClick={() => edit({ shelves: s.shelves.map(() => 0) })}>
              Распределить равномерно
            </button>
          </details>
        </>
      )}
      {family(o) === 'wardrobe' && (
        <>
          <Count
            label="Ящики"
            v={s.drawers}
            min={0}
            max={Math.min(
              offer(o)?.drawers ?? 6,
              6,
              Math.floor((inner(o) - (s.rod ? 400 : 0) - 100) / 176),
            )}
            on={(drawers) => edit({ drawers })}
          />
          {offer(o)?.rod !== false && (
            <Switch label="Штанга для одежды" v={s.rod} on={(rod) => edit({ rod })} />
          )}
          {o.mode === 'swing' && (
            <Switch label="Открытая секция" v={s.open} on={(open) => edit({ open })} />
          )}
        </>
      )}
    </section>
  )
}
function Wardrobe({ o }: { o: Item }) {
  const product = offer(o)
  const { pose } = useStore(),
    ward = family(o) === 'wardrobe'
  const n = o.sections.length,
    cap = Math.min(capacity(o), product?.maxSections ?? 8)
  const [min, max] = doorRange(o)
  function count(v: number) {
    const next = resizeSections(o, v, product)
    if (ward && o.doors.length === n) next.doors = doorsFor(o, v)
    change(next)
    set({ pose: { ...pose, section: Math.min(v - 1, pose.section) } })
  }
  return (
    <>
      <section>
        <h3>Количество секций</h3>
        <Seg
          style="blue"
          labels={Array.from({ length: Math.min(cap, 5) }, (_, j) => j + 1)}
          index={n - 1}
          on={(i) => count(i + 1)}
        />
        <details>
          <summary>Дополнительные настройки</summary>
          {ward && (
            <>
              {o.mode !== 'none' && product?.mirror !== false && (
                <Switch
                  label="Зеркальная секция"
                  v={o.doors.some((d) => d.mirror)}
                  on={(v) =>
                    change({
                      doors: o.doors.map((d, i) => ({
                        ...d,
                        mirror: v && i === Math.floor(n / 2) % o.doors.length,
                      })),
                    })
                  }
                />
              )}
              {product?.light !== false && (
                <Switch label="Внутренняя подсветка" v={o.light} on={(light) => change({ light })} />
              )}
            </>
          )}
          <button
            className={'wide ' + (pose.inside ? 'primary' : '')}
            onClick={() => set({ tab: 2, pose: { ...closed, inside: true, section: 0 } })}
          >
            <Layers />
            Настроить наполнение
            <ChevronRight />
          </button>
          {ward && o.mode !== 'none' && (
            <Switch
              label="Открыть двери"
              v={pose.doors}
              on={(doors) => set({ pose: { ...pose, doors, inside: false, drawers: false } })}
            />
          )}
        </details>
      </section>
      <section>
        <Count label="Перегородки" min={0} max={cap - 1} v={n - 1} on={(v) => count(v + 1)} />
        {ward ? (
          <>
            {product?.loft !== false && (
              <Switch label="Антресоль" v={o.loft} on={(loft) => change({ loft })} />
            )}
            <Select
              label="Двери"
              v={o.mode}
              options={
                Object.fromEntries(
                  (product?.modes ?? (['swing', 'slide', 'none'] as const)).map((k) => [
                    k,
                    { swing: 'Распашные', slide: 'Раздвижные', none: 'Без дверей' }[k],
                  ]),
                ) as Record<Item['mode'], string>
              }
              on={(mode) => change({ mode })}
            />
            {o.mode !== 'none' && !o.sections.some((s) => s.open) && (
              <Count
                label="Количество дверей"
                min={min}
                max={max}
                v={o.doors.length}
                on={(n) => change({ doors: doorsFor(o, n) })}
              />
            )}
          </>
        ) : (
          <Switch label="Задняя стенка" v={o.back} on={(back) => change({ back })} />
        )}
      </section>
    </>
  )
}
function Other({ o }: { o: Item }) {
  return (
    <section>
      <h3>Конструкция</h3>
      {isTable(o) && (
        <>
          <Select
            label="Столешница"
            v={o.top}
            options={{ rect: 'Прямая', oval: 'Овальная', soft: 'С фаской' }}
            on={(top) => change({ top, pedestal: top !== 'oval' && o.pedestal })}
          />
          <Select
            label="Опоры"
            v={o.legs}
            options={{ square: 'Прямые', round: 'Круглые', slab: 'Панели', center: 'По центру' }}
            on={(legs) => change({ legs, pedestal: legs !== 'center' && o.pedestal })}
          />
          {o.top !== 'oval' && o.legs !== 'center' && (
            <Switch label="Тумба" v={o.pedestal} on={(pedestal) => change({ pedestal })} />
          )}
        </>
      )}
      {(isChest(o) || o.pedestal) && (
        <>
          <Count
            label="Ящики"
            v={o.heights.length}
            min={1}
            max={Math.min(offer(o)?.drawers ?? 7, isTable(o) ? 3 : drawerLimit(o))}
            on={(n) => change({ heights: Array(n).fill(0) })}
          />
          {isChest(o) && (
            <>
              <Switch label="Рамочные фасады" v={o.frame} on={(frame) => change({ frame })} />
              {o.heights.length > 1 && (
                <details>
                  <summary>Высота ящиков</summary>
                  {o.heights.map((v, i) => (
                    <Field
                      key={i}
                      label={'Ящик ' + (i + 1)}
                      v={v}
                      min={88}
                      max={o.h - baseHeight(o) - 2 * o.t - (o.heights.length - 1) * 88}
                      on={(n) => change({ heights: resizeOne(o.heights, i, n, 88) })}
                    />
                  ))}
                </details>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
function FinishPanel({ o }: { o: Item }) {
  const product = offer(o)
  const fixed = product?.variants.find((v) => v.id === o.variant)?.finish
  const choices = fixed ? [fixed] : product ? palette(product, 'frontFinishes') : undefined
  const frontFirst = useStore((s) => s.mobile) && !isTable(o)
  const body = (
    <Palette
      choices={fixed ? [fixed] : product ? palette(product, 'bodyFinishes') : undefined}
      label={isTable(o) ? 'Столешница' : 'Корпус'}
      v={o.body}
      on={(body) => change({ body })}
    />
  )
  const [door, select] = useState(0),
    j = Math.min(door, o.doors.length - 1),
    d = o.doors[j]
  const update = (patch: Partial<typeof d>) =>
    change({ doors: o.doors.map((v, i) => (i === j ? { ...v, ...patch } : v)) })
  if (o.asset && product?.variants.find((v) => v.id === o.variant)?.finish)
    return <p>Отделка задана выбранным исполнением.</p>
  if (o.asset && product)
    return (
      <>
        {!product.slots.length && <p>У изделия фиксированные материалы.</p>}
        {product.slots.map((slot) => (
          <section key={slot.index}>
            <Palette
              label={slot.name}
              choices={slot.finishes}
              v={o.slots?.[slot.index] || slot.finishes[0]}
              on={(m) => change({ slots: { ...o.slots, [slot.index]: m } })}
            />
            <button
              className="wide"
              onClick={() => {
                const slots = { ...o.slots }
                delete slots[slot.index]
                change({ slots })
              }}
            >
              Вернуть исходный материал
            </button>
          </section>
        ))}
      </>
    )
  return (
    <>
      {!frontFirst && body}
      {!isRack(o) && (!isTable(o) || o.pedestal) && (
        <Palette
          label="Фасады"
          choices={choices}
          v={o.front}
          on={(front) =>
            change({ front, doors: o.doors.map((d) => ({ ...d, mat: front, color: undefined })) })
          }
        />
      )}
      {frontFirst && body}
      {family(o) === 'wardrobe' && !catalog[o.sku].fixed && (
        <section>
          <h3>Двери</h3>
          {!product && (
            <Seg
              labels={['Распашные', 'Купе', 'Без дверей']}
              index={o.mode === 'none' ? 2 : o.mode === 'slide' ? 1 : 0}
              on={(i) => change({ mode: i === 0 ? 'swing' : i === 1 ? 'slide' : 'none' })}
            />
          )}
          {o.mode !== 'none' && (
            <>
              <h3 style={{ marginTop: 16 }}>Отдельные двери</h3>
              <div className="choices">
                {o.doors.map((_, i) => (
                  <button key={i} onClick={() => select(i)} aria-pressed={i === j}>
                    № {i + 1}
                  </button>
                ))}
              </div>
              <Palette
                label={'Дверь ' + (j + 1)}
                choices={choices}
                v={d.mat}
                on={(mat) => update({ mat, color: undefined })}
              />
              {!product && (
                <label className="row">
                  Цвет двери
                  <input
                    type="color"
                    value={d.color || finishes[d.mat][1]}
                    onChange={(e) => update({ color: e.target.value })}
                  />
                </label>
              )}
              {product?.mirror !== false && (
                <Switch label="Зеркало на двери" v={d.mirror} on={(mirror) => update({ mirror })} />
              )}
            </>
          )}
        </section>
      )}
      {(isTable(o) || o.base === 'feet' || (!isRack(o) && o.handle !== 'none')) && (
        <Palette
          label={isTable(o) ? 'Опоры' : 'Фурнитура'}
          choices={product ? hardwareChoices(product, o) : undefined}
          v={o.hardware}
          on={(hardware) => change({ hardware })}
        />
      )}
    </>
  )
}
function WallTools({ o }: { o: Item }) {
  const { p, fitGap } = useStore()
  const { e, d } = nearestWall(o, p.room),
    [id, pick] = useState('')
  const [wall, selectWall] = useState('')
  const target = edge(p.room, wall) ?? e
  const align = () => {
    const v = { ...o, ...aligned(o, target) },
      error = problem(v, p)
    if (error) note(error)
    else change(v)
  }
  const choices = fitOptions(o, p.room, fitGap)
  const fit = choices.find((f) => f.e.id === id) ?? choices[0]
  const issue = fit && (fit.error || problem(fit.item, p))
  return (
    <div className="fit">
      <small>
        Ближайшая стена {e.i + 1} · {fmt(d)} мм
      </small>
      {!axisRect(p.room) && (
        <Select
          label="Вдоль стены"
          v={wall}
          on={selectWall}
          options={{
            '': 'Ближайшая',
            ...Object.fromEntries(
              edges(p.room).map((v) => [v.id, '№ ' + (v.i + 1) + ' · ' + fmt(wallGap(o, v)) + ' мм']),
            ),
          }}
        />
      )}
      <button className="wide" onClick={align}>
        Выровнять вдоль стены
      </button>
      {fit && (
        <>
          <h3>Подогнать под нишу</h3>
          {choices.length > 1 && (
            <Select
              label="Ниша"
              v={fit.e.id}
              options={Object.fromEntries(choices.map(({ e }) => [e.id, 'Стена ' + (e.i + 1)]))}
              on={pick}
            />
          )}
          <small>
            Ширина {fmt(fit.e.length)} мм · глубина {fmt(fit.depth)} мм
          </small>
          <Field
            label="Зазор с каждой стороны"
            v={fitGap}
            min={0}
            max={100}
            on={(fitGap) => set({ fitGap })}
          />
          <div className="row">
            Ширина изделия<strong>{fmt(Math.max(0, fit.w))} мм</strong>
          </div>
          {o.d > fit.depth && <small>Выступит из ниши на {fmt(o.d - fit.depth)} мм.</small>}
          {issue && <small>{issue}</small>}
          <button
            disabled={!!issue}
            className="wide primary"
            onClick={() => {
              change(fit.item)
              action('focus')
            }}
          >
            Подогнать размер
          </button>
        </>
      )}
    </div>
  )
}
function Position({ o }: { o: Item }) {
  const { p, magnet, copy, preview } = useStore()
  const [l, r, b, f] = distances(o, p.room),
    rect = axisRect(p.room),
    box = extent(p.room.vertices)
  return (
    <section>
      <p>Перетащите предмет к нужной стене.</p>
      <Field label="Поворот" v={o.angle} min={0} max={360} unit="°" on={(angle) => change({ angle })} />
      {rect ? (
        <>
          <Field
            label="До левой стены"
            v={l}
            min={0}
            max={l + r}
            on={(v) => change({ x: o.x + v - l })}
          />
          <Field
            label="До задней стены"
            v={b}
            min={0}
            max={b + f}
            on={(v) => change({ z: o.z + v - b })}
          />
        </>
      ) : (
        <>
          <Field
            label="Центр по X"
            min={0}
            max={p.room.w}
            v={o.x - box.left}
            on={(x) => change({ x: box.left + x })}
          />
          <Field
            label="Центр по Z"
            min={0}
            max={p.room.d}
            v={o.z - box.back}
            on={(z) => change({ z: box.back + z })}
          />
        </>
      )}
      {o.asset && family(o) === 'wall' && <small>Монтаж на высоте {o.y} мм</small>}
      {!o.asset && family(o) === 'wall' && (
        <Field label="От пола" v={o.y} min={0} max={p.room.h - o.h} on={(y) => change({ y })} />
      )}
      <Switch label="Привязка" v={magnet} on={(magnet) => set({ magnet })} />
      {rect && (
        <small>
          До стен, мм
          <br />
          Слева {fmt(l)} · справа {fmt(r)}
          <br />
          Сзади {fmt(b)} · спереди {fmt(f)}
        </small>
      )}
      <WallTools o={o} />
      <button className="wide" onClick={() => action('focus')}>
        <Focus />В центре кадра
      </button>
      {!preview && (
        <button className="wide" onClick={() => add(o.sku, o)}>
          <Copy />
          Дублировать
        </button>
      )}
      <button
        className="wide"
        onClick={() => {
          set({ copy: o })
          note('Настройки скопированы')
        }}
      >
        <ClipboardPaste />
        Копировать настройки
      </button>
      {copy && productKey(copy) === productKey(o) && (
        <button
          className="wide"
          onClick={() => change({ ...copy, id: o.id, x: o.x, z: o.z, y: o.y, angle: o.angle })}
        >
          Вставить настройки
        </button>
      )}
      <button className="wide" onClick={resetItem}>
        <RotateCcw />
        Сбросить настройки
      </button>
      {!preview && (
        <button className="wide" onClick={drop}>
          <Trash2 />
          Удалить предмет
        </button>
      )}
    </section>
  )
}
export function Inspector() {
  const s = useStore(),
    o = selected(s)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [s.id, s.tab])
  useEffect(() => {
    if (s.pose.inside) scroll.current?.querySelector('#sections')?.scrollIntoView({ block: 'nearest' })
  }, [s.pose.inside, s.pose.section])
  if (!o) return null
  const product = offer(o)
  const entry = commerce?.list[productKey(o)] ?? catalog[o.sku],
    fixed = entry.fixed,
    ward = family(o) === 'wardrobe',
    table = isTable(o)
  const close = () =>
    s.preview ? cancelPreview() : s.edit ? set({ edit: false, pose: closed }) : choose('')
  const drawers =
    o.sections.some((v) => v.drawers) || ((isChest(o) || o.pedestal) && o.heights.length > 0)
  const prev = s.before ?? s.past.at(-1),
    old = prev?.items.find((i) => i.id === o.id)
  const delta = old ? cost(o).total - cost(old).total : 0
  return (
    <aside
      className={'inspector pane' + (s.preview ? ' preview' : '')}
      data-isolated={s.edit || undefined}
    >
      {s.mobile && <ItemHeading delta={delta} />}
      {s.tab === 3 ? (
        s.mobile ? null : (
          <h2>Расположение</h2>
        )
      ) : (
        <>
          {!s.mobile && (
            <div className="product">
              <Thumb sku={productKey(o)} />
              <div>
                <h3>{entry.name}</h3>
                <small>
                  {s.preview ? 'Примерка · ' : ''}
                  {fixed ? 'Готовый' : 'Настраиваемый'}
                </small>
              </div>
              {!s.preview && (
                <button title="Закрыть" onClick={close}>
                  <X />
                </button>
              )}
            </div>
          )}
          <Seg
            labels={['Размеры', 'Отделка', !fixed && (ward || isRack(o)) ? 'Наполнение' : 'Положение']}
            index={s.tab}
            on={(tab) =>
              set({
                tab,
                pose:
                  tab === 2 && !fixed && (ward || isRack(o))
                    ? { ...closed, inside: true, section: 0 }
                    : closed,
              })
            }
          />
        </>
      )}
      <div className="scroll" ref={scroll}>
        {s.preview && s.tab === 3 && (
          <button className="wide" onClick={() => set({ tab: 0 })}>
            К настройкам
          </button>
        )}
        {!s.preview && blocked(o, s.p.room) && (
          <div className="opening-warning">
            Предмет может перекрывать {blocked(o, s.p.room)?.type === 'door' ? 'дверь' : 'окно'}.
          </div>
        )}
        {s.tab === 0 && !axisRect(s.p.room) && (
          <button className="menu" onClick={() => set({ tab: 3 })}>
            Расположение{fitOptions(o, s.p.room, s.fitGap).length ? ' и подгонка' : ''}
            <ChevronRight />
          </button>
        )}
        {s.tab === 0 ? (
          <>
            {product && !!product.variants.length && (
              <Select
                label="Исполнение"
                v={o.variant!}
                options={Object.fromEntries(product.variants.map((v) => [v.id, v.name]))}
                on={(variant) => change({ variant })}
              />
            )}
            {fixed ? (
              <section>
                <h3>Фиксированные размеры</h3>
                {[o.w, o.h, o.d].map(fmt).join(' × ')} мм
              </section>
            ) : (
              <>
                <Dimensions o={o} />
                {ward || isRack(o) ? <Wardrobe o={o} /> : <Other o={o} />}
              </>
            )}
            {['desk', 'dresser', 'hanging'].includes(o.sku) && (
              <Switch label="Предметы декора" v={o.decor} on={(decor) => change({ decor })} />
            )}
            {drawers && (
              <Switch
                label="Выдвинуть ящики"
                v={s.pose.drawers}
                on={(drawers) =>
                  set({ pose: { ...s.pose, drawers, inside: (ward && drawers) || s.pose.inside } })
                }
              />
            )}
            {!fixed && (
              <section>
                <Field
                  label="Толщина"
                  v={o.t}
                  min={16}
                  max={table ? 60 : 30}
                  on={(t) => change({ t })}
                />
                {!table && family(o) !== 'wall' && (
                  <Select
                    label="Основание"
                    v={o.base}
                    options={{ plinth: 'Цоколь', feet: 'Ножки', flat: 'Без опор' }}
                    on={(base) => change({ base })}
                  />
                )}
                {!isRack(o) && (!table || o.pedestal) && (
                  <Select
                    label="Ручки"
                    v={o.handle}
                    options={{ bar: 'Скобы', knob: 'Кнопки', none: 'Без ручек' }}
                    on={(handle) => change({ handle })}
                  />
                )}
              </section>
            )}
            {axisRect(s.p.room) && (
              <button className="menu" onClick={() => set({ tab: 3 })}>
                Расположение
                <ChevronRight />
              </button>
            )}
            {!s.preview && (
              <button className="wide" onClick={() => set({ edit: !s.edit })}>
                <Scan />
                {s.edit ? 'Вернуться в комнату' : 'Редактировать отдельно'}
              </button>
            )}
          </>
        ) : s.tab === 1 ? (
          <FinishPanel key={o.id} o={o} />
        ) : s.tab === 2 && !fixed && (ward || isRack(o)) ? (
          <>
            {!fixed && <Sections o={o} />}
            {drawers && (
              <Switch
                label="Выдвинуть ящики"
                v={s.pose.drawers}
                on={(drawers) => set({ pose: { ...s.pose, drawers } })}
              />
            )}
          </>
        ) : (
          <Position o={o} />
        )}
      </div>
      {!s.mobile && !s.preview && (
        <footer>
          <button className="price" onClick={() => set({ dialog: 'Смета' })}>
            <small>Стоимость изделия</small>
            <b>{rub(cost(o).total)}</b>
            {Number.isFinite(delta) && delta !== 0 && (
              <em>
                {delta > 0 ? '+' : ''}
                {rub(delta)}
              </em>
            )}
          </button>
          <button
            className="primary"
            onClick={() => {
              if (s.tab === 3) set({ tab: 0, tool: 'pick' })
              else {
                close()
                set({ dims: false, tool: 'pick' })
              }
            }}
          >
            {s.tab === 3 ? (ward ? 'Настроить шкаф' : 'К настройкам') : 'Готово'}
          </button>
        </footer>
      )}
    </aside>
  )
}
