import { useState } from 'react'
import { Bench, FinishTest } from './ModelPreview'
import type { Finish } from '../core/model'
import { useQuery, type Workplace } from './api'
import { Check, Select, Field } from './common'
import { FinishPicker } from './Catalog'
import type { ModelMeta, Product } from './schema'
export type Asset = {
  id: string
  name: string
  kind: 'glb' | 'image' | 'video'
  created: number
  state: string
  bytes: number
  progress: number
  meta: ModelMeta
  error: string | null
  previous: string | null
  archived: number | null
  confirmed: number | null
  production?: string | null
}
export function AssetField({
  w,
  label,
  kind,
  value,
  on,
}: {
  w: Pick<Workplace, 'path' | 'go'>
  label: string
  kind: Asset['kind']
  value: string
  on: (v: string) => void
}) {
  const q = useQuery<Asset[]>(w.path + '/assets')
  const rows =
    q.data?.filter(
      (a) => a.kind === kind && !a.archived && a.state === 'ready' && (kind !== 'glb' || a.confirmed),
    ) || []
  return (
    <div className="pf-toolbar">
      <Select
        label={label}
        value={value}
        on={on}
        options={{
          '': q.busy ? 'Проверяем файлы…' : 'Не выбрано',
          ...(value ? { [value]: 'Недоступен · ' + value.slice(0, 6) } : {}),
          ...Object.fromEntries(rows.map((a) => [a.id, a.name + ' · ' + a.id.slice(0, 6)])),
        }}
      />
      <button onClick={() => w.go('media')}>Медиатека</button>
    </div>
  )
}
export function ModelSlots({
  w,
  product: p,
  change,
}: {
  w: Workplace
  product: Product
  change: (patch: Partial<Product>) => void
}) {
  const q = useQuery<Asset[]>(w.path + '/assets')
  const [picked, select] = useState(0),
    [slots, color] = useState<Record<string, Finish>>({})
  const [highlight, show] = useState(false)
  const model = q.data?.find((a) => a.id === p.asset && a.state === 'ready' && a.confirmed)
  if (!model) return <p>Сначала выберите подготовленную модель.</p>
  const names = model.meta.slots
  const i = names[picked] ? picked : 0
  const slot = p.slots.find((s) => s.index === i)
  const pick = (n: number) => {
    select(n)
    show(true)
  }
  return (
    <div className="pf-stack">
      <h3>Материалы модели</h3>
      <p>
        У частей с общим материалом цвет меняется вместе. Для независимой замены разделите материалы в
        3D-редакторе.
      </p>
      <div className="pf-bench-layout">
        <Bench
          meta={model.meta}
          slots={slots}
          url={'/api/' + w.path + '/media/' + model.id + '/web'}
          selected={highlight ? i : -1}
          choose={pick}
        />
        <div className="pf-stack">
          <Select
            label="Часть изделия"
            value={String(i)}
            on={(s) => pick(+s)}
            options={Object.fromEntries(names.map((s, k) => [k, s]))}
          />
          <Check checked={highlight} on={show}>
            Подсветить выбранную часть
          </Check>
          <Check
            checked={!!slot}
            on={(enabled) => {
              change({
                slots: enabled
                  ? [...p.slots, { index: i, name: names[i], finishes: p.finishes }]
                  : p.slots.filter((s) => s.index !== i),
              })
              if (!enabled) {
                const copy = { ...slots }
                delete copy[i]
                color(copy)
              }
            }}
          >
            Разрешить замену отделки
          </Check>
          {slot && (
            <>
              <Field
                label="Название части для покупателя"
                value={slot.name}
                on={(name) =>
                  change({ slots: p.slots.map((s) => (s === slot ? { ...slot, name } : s)) })
                }
              />
              <b>Доступные покрытия</b>
              <FinishPicker
                choices={p.finishes}
                value={slot.finishes}
                on={(finishes) =>
                  change({ slots: p.slots.map((s) => (s === slot ? { ...slot, finishes } : s)) })
                }
              />
              <b>Примерить отделку</b>
              <FinishTest
                selected={i}
                choices={slot.finishes.filter((f) => p.finishes.includes(f))}
                slots={slots}
                set={(next) => {
                  show(false)
                  color(next)
                }}
              />
              <small>
                Доплаты задаются выше. Покупатель начинает с исходного материала, если у выбранного
                варианта нет обязательной отделки.
              </small>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
