import { useEffect, useRef, useState } from 'react'
import { RotateCw, RotateCcw, Scan, Smartphone } from 'lucide-react'
import { finishes, finishKeys, type Finish } from '../core/model'
import { calibrated, geometry, calibrationError, type Calibration, type Vec3 } from './calibration'
import type { Asset } from './Media'
import type { ModelMeta } from './schema'
import { Check, Field, Feedback, Modal, Select } from './common'
import { api, useAction } from './api'
import { axisNames, axes } from './products'

type Props = {
  url: string
  meta: ModelMeta
  slots: Record<string, Finish>
  selected: number
  choose: (i: number) => void
}
export function Bench(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ref = useRef<ReturnType<typeof import('../scene/bench').workbench> | undefined>(undefined)
  const [state, set] = useState('loading'),
    [phone, fit] = useState(false),
    [retry, tick] = useState(0)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    let dead = false
    set('loading')
    import('../scene/bench')
      .then(({ workbench }) => {
        if (dead) return
        const { url, meta, slots, selected } = latest.current
        const view = workbench(canvas.current!, url, meta, (i) => latest.current.choose(i), set)
        ref.current = view
        view.update(meta, slots, selected)
      })
      .catch(() => {
        if (!dead) set('error')
      })
    return () => {
      dead = true
      ref.current?.dispose()
      ref.current = undefined
    }
  }, [props.url, retry])
  useEffect(
    () => ref.current?.update(props.meta, props.slots, props.selected),
    [props.meta, props.slots, props.selected],
  )
  return (
    <div className="pf-stack pf-bench">
      <div className={'pf-glb-scene' + (phone ? ' phone' : '')}>
        <canvas
          key={retry}
          ref={canvas}
          aria-label="Примерка модели"
          tabIndex={0}
          data-model={state}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault()
              ref.current?.spin(e.key === 'ArrowRight' ? 1 : -1)
            }
          }}
        />
        {state !== 'ready' && (
          <div role="status">
            {state === 'error' ? (
              <>
                Не удалось показать 3D. Проверьте WebGL 2 и подключение.
                <button onClick={() => tick((n) => n + 1)}>Повторить</button>
              </>
            ) : (
              'Загружаем геометрию…'
            )}
          </div>
        )}
      </div>
      <div className="pf-row">
        <button aria-label="Повернуть вид влево" onClick={() => ref.current?.spin(-1)}>
          <RotateCcw />
        </button>
        <button aria-label="Повернуть вид вправо" onClick={() => ref.current?.spin(1)}>
          <RotateCw />
        </button>
        <button aria-label="Исходный ракурс" onClick={() => ref.current?.reset()}>
          <Scan />
        </button>
        <button aria-pressed={phone} onClick={() => fit((v) => !v)}>
          <Smartphone />
          Экран 360
        </button>
      </div>
      <p>
        Синяя стрелка указывает вперёд. Вращайте вид пальцем или мышью. Для выбора материала нажмите на
        деталь.
      </p>
      <div className="pf-measure">
        {props.meta.size.map((mm, i) => (
          <div key={i}>
            <small>{axisNames[axes[i]]}</small>
            <b>{mm} мм</b>
          </div>
        ))}
      </div>
    </div>
  )
}

export function FinishTest({
  selected,
  slots,
  set,
  choices = finishKeys,
}: {
  selected: number
  slots: Record<string, Finish>
  set: (s: Record<string, Finish>) => void
  choices?: Finish[]
}) {
  return (
    <div className="pf-row">
      {choices.map((f) => (
        <button
          key={f}
          title={finishes[f][0]}
          aria-label={'Примерить · ' + finishes[f][0]}
          aria-pressed={slots[selected] === f}
          onClick={() => set({ ...slots, [selected]: f })}
        >
          <i
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              border: '1px solid #0002',
              background: finishes[f][1],
            }}
          />
        </button>
      ))}
      <button
        disabled={!slots[selected]}
        onClick={() => {
          const s = { ...slots }
          delete s[selected]
          set(s)
        }}
      >
        Вернуть исходный материал
      </button>
    </div>
  )
}
export function CalibrationDialog({
  row,
  path,
  close,
  refresh,
}: {
  row: Asset
  path: string
  close: () => void
  refresh: () => void
}) {
  const [c, update] = useState<Calibration>({
    rot: row.meta.rot,
    offset: row.meta.offset,
    scale: row.meta.scale,
    wall: row.meta.wall,
    height: row.meta.height,
  })
  const [slot, pick] = useState(-1),
    [slots, color] = useState<Record<string, Finish>>({})
  const [expected, setExpected] = useState(['', '', ''])
  const [accept, confirm] = useState(false)
  const action = useAction()
  const meta = calibrated(row.meta, c),
    error = calibrationError(meta, c)
  function change(patch: Partial<Calibration>) {
    update({ ...c, ...patch })
    confirm(false)
  }
  function rotate(index: number) {
    const rot = [...c.rot] as Vec3
    rot[index] = (rot[index] + 1) % 4
    change({ rot })
  }
  function scaleTo(i: number) {
    const original = geometry(row.meta.bounds, { ...c, scale: 1 }).exact[i]
    change({ scale: (+expected[i] + (i === 1 ? c.offset : 0)) / original })
  }
  const names = meta.slots
  const canEdit = !row.confirmed && !row.archived
  return (
    <Modal title={canEdit ? 'Проверка 3D-модели' : 'Модель · ' + row.name} close={close} wide>
      <div className="pf-bench-layout">
        <div>
          <Bench
            meta={meta}
            url={'/api/' + path + '/media/' + row.id + '/web'}
            slots={slots}
            selected={slot}
            choose={pick}
          />
          <div className="pf-stack">
            <small>
              Исходные размеры · {row.meta.originalSize.join(' × ')} мм. Треугольников ·{' '}
              {meta.triangles.toLocaleString('ru-RU')}.
            </small>
            <Select
              label="Выделить материал"
              value={String(slot)}
              on={(s) => pick(+s)}
              options={{ '-1': 'Без выделения', ...Object.fromEntries(names.map((s, i) => [i, s])) }}
            />
            {slot >= 0 && (
              <FinishTest
                selected={slot}
                slots={slots}
                set={(s) => {
                  color(s)
                  pick(-1)
                }}
              />
            )}
            {Object.keys(slots).length > 0 && (
              <button
                onClick={() => {
                  color({})
                  pick(-1)
                }}
              >
                Отменить все замены
              </button>
            )}
            <p>
              Пробные цвета видны только здесь. Сохраните доступные отделки и доплаты в карточке товара.
            </p>
          </div>
        </div>
        <div className="pf-stack">
          {canEdit ? (
            <>
              <h3>Лицевая сторона и вертикаль</h3>
              <div className="pf-row">
                <button onClick={() => rotate(1)}>Фасад +90°</button>
                <button onClick={() => rotate(0)}>Наклон +90°</button>
                <button onClick={() => rotate(2)}>Крен +90°</button>
              </div>
              <p>
                Центр опоры совмещён с нижней точкой габаритов. Проверьте переднюю сторону по стрелке.
              </p>
              <Select
                label="Монтаж"
                value={c.wall ? 'wall' : 'floor'}
                options={{ floor: 'На полу', wall: 'На стене' }}
                on={(v) => change({ wall: v === 'wall', height: v === 'wall' ? 1200 : 0, offset: 0 })}
              />
              {c.wall ? (
                <Field
                  label="От пола до нижнего края, мм"
                  type="number"
                  min={1}
                  value={String(c.height || '')}
                  on={(v) => change({ height: +v })}
                />
              ) : (
                <Field
                  label="Заглубление опоры в пол, мм"
                  type="number"
                  min={0}
                  max={50}
                  value={c.offset}
                  on={(v) => change({ offset: +v })}
                  help="Оставьте 0, если нижняя точка касается пола."
                />
              )}
              <h3>Сверка с чертежом</h3>
              <p>
                Введите известный размер и нажмите «По нему». Остальные размеры пересчитаются
                пропорционально. Введите значения из чертежа для сравнения.
              </p>
              {axes.map((a, i) => {
                const delta = meta.size[i] - Number(expected[i])
                return (
                  <div className="pf-toolbar" key={a}>
                    <Field
                      type="number"
                      min="5"
                      max="12000"
                      label={axisNames[a] + ' по чертежу, мм'}
                      value={expected[i]}
                      on={(v) => {
                        setExpected(expected.map((x, j) => (i === j ? v : x)))
                        confirm(false)
                      }}
                      placeholder={String(meta.size[i])}
                      help={
                        expected[i]
                          ? delta
                            ? 'Расхождение ' + (delta > 0 ? '+' : '') + delta + ' мм'
                            : 'Совпадает с чертежом'
                          : ''
                      }
                    />
                    <button
                      aria-label={'Масштаб по размеру · ' + axisNames[a]}
                      disabled={+expected[i] < 5 || +expected[i] > 12000}
                      onClick={() => scaleTo(i)}
                    >
                      По нему
                    </button>
                  </div>
                )
              })}
              <small>Масштаб × {Number(c.scale.toPrecision(6))}</small>
              <button
                onClick={() => {
                  change({ scale: 1, rot: [0, 0, 0], height: 0, wall: false, offset: 0 })
                  setExpected(['', '', ''])
                }}
              >
                Сбросить поправки
              </button>
              <Feedback error={error || action.error} />
              <Check checked={accept} on={confirm}>
                Проверил габариты {meta.size.join(' × ')} мм и опору. Подтверждаю их для каталога.
              </Check>
              <button
                className="pf-primary"
                disabled={!!error || !accept || action.busy}
                onClick={() =>
                  action.run(async () => {
                    await api(path + '/assets/' + row.id, {
                      action: 'confirm',
                      accept,
                      calibration: c,
                      expected: meta.size,
                    })
                    refresh()
                    close()
                  })
                }
              >
                Подтвердить размеры
              </button>
            </>
          ) : (
            <>
              <h3>Положение подтверждено</h3>
              <p>
                {c.wall
                  ? 'Настенный монтаж на высоте ' + c.height + ' мм'
                  : 'Напольный монтаж. Заглубление ' + c.offset + ' мм.'}{' '}
                Для изменения габаритов или лицевой стороны добавьте новую версию.
              </p>
              <div className="pf-row">
                <figure>
                  <img alt="Постер" src={'/api/' + path + '/media/' + row.id + '/poster'} />
                  <figcaption>Постер</figcaption>
                </figure>
                <figure>
                  <img alt="План" src={'/api/' + path + '/media/' + row.id + '/plan'} />
                  <figcaption>Вид сверху</figcaption>
                </figure>
              </div>
            </>
          )}
          <p>
            Части с общим материалом меняются вместе. Статический GLB не поддерживает раскрой, открывание
            или изменение секций. Геометрию веб-версии можно извлечь из браузера.
          </p>
        </div>
      </div>
    </Modal>
  )
}
