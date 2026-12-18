import { useState } from 'react'
import { Archive, ArrowLeft, Copy, Plus, Trash2 } from 'lucide-react'
import { catalog, limits } from '../core/catalog'
import { finishKeys, finishes, uid, type Finish } from '../core/model'
import { rates, rateNames } from '../core/tariff'
import { axes, axisNames, palette } from './products'
import { labelAmount, starter, type Draft, type Product, type QuoteLine } from './schema'
import { api, date, useAction, useQuery, type Workplace } from './api'
import { Check, Feedback, Field, Loading, Modal, Select, Text } from './common'
import { Exchange } from './Exchange'
import { AssetField } from './Media'

const modes = { fixed: 'Фиксированная цена', parts: 'По деталям', request: 'По запросу' }
const statuses = { available: 'Доступен', draft: 'Черновик', archive: 'В архиве' }
export function FinishPicker({
  value,
  on,
  choices = finishKeys,
}: {
  value: Finish[]
  on: (v: Finish[]) => void
  choices?: Finish[]
}) {
  return (
    <div className="pf-row">
      {choices.map((k) => (
        <button
          type="button"
          key={k}
          aria-pressed={value.includes(k)}
          onClick={() => on(value.includes(k) ? value.filter((f) => f !== k) : [...value, k])}
        >
          <i
            style={{
              width: 17,
              height: 17,
              borderRadius: '50%',
              border: '1px solid #0002',
              background: finishes[k][1],
            }}
          />
          {finishes[k][0]}
        </button>
      ))}
    </div>
  )
}
function Tariff({ w }: { w: Workplace }) {
  const t = w.draft.tariff
  const [base, set] = useState(0)
  return (
    <details className="pf-card">
      <summary>Прайс материалов, фурнитуры и работ</summary>
      <div className="pf-stack">
        <p>
          Отпускная цена рассчитывается из площади и толщины деталей, ставок фурнитуры и работ.
          Себестоимость и коэффициенты доступны только команде каталога. Значения в рублях. Доставка и
          монтаж прибавляются один раз к проекту.
        </p>
        <div className="pf-split">
          <Field
            type="number"
            label="Доставка, ₽"
            max={100000000}
            value={w.draft.delivery}
            on={(v) => w.edit({ delivery: +v })}
            min={0}
          />
          <Field
            type="number"
            label="Монтаж, ₽"
            max={100000000}
            value={w.draft.assembly}
            on={(v) => w.edit({ assembly: +v })}
            min={0}
          />
        </div>
        {(['delivery', 'assembly'] as const).map(
          (k) =>
            !w.draft[k] && (
              <Check
                key={k}
                checked={!!w.draft.included?.includes(k)}
                on={(yes) =>
                  w.edit({
                    included: [...(w.draft.included ?? []).filter((i) => i !== k), ...(yes ? [k] : [])],
                  })
                }
              >
                {k === 'delivery' ? 'Доставка включена' : 'Монтаж включён'} в цену. Иначе стоимость
                уточняется после замера.
              </Check>
            ),
        )}
        <Field
          label="Условия и исключения для всех зон"
          value={w.draft.serviceTerms ?? ''}
          on={(serviceTerms) => w.edit({ serviceTerms })}
        />
        <Field
          label="Когда ответит менеджер"
          value={w.draft.responseTime ?? ''}
          on={(responseTime) => w.edit({ responseTime })}
        />
        {!t ? (
          <div className="pf-toolbar">
            <Field
              label="Начальная цена 1 м², ₽"
              type="number"
              min={0.01}
              step="any"
              max={10000000}
              value={String(base || '')}
              on={(v) => set(+v)}
            />
            <button
              disabled={base < 0.01 || base > 10000000}
              onClick={() =>
                w.edit({
                  tariff: {
                    area: Object.fromEntries(finishKeys.map((k) => [k, base])) as Record<Finish, number>,
                    rates: {
                      ...Object.fromEntries(Object.keys(rates).map((k) => [k, 0])),
                      assembly: 1,
                      back: 1,
                      thickness: 18,
                    } as typeof rates,
                  },
                })
              }
            >
              Создать прайс
            </button>
          </div>
        ) : (
          <>
            <h3>Материалы · ₽ за м²</h3>
            <div className="pf-grid">
              {finishKeys.map((k) => (
                <Field
                  key={k}
                  type="number"
                  min={0.01}
                  step="any"
                  max={10000000}
                  label={finishes[k][0]}
                  value={t.area[k]}
                  on={(v) => w.edit({ tariff: { ...t, area: { ...t.area, [k]: +v } } })}
                />
              ))}
            </div>
            <h3>Ставки и коэффициенты</h3>
            <div className="pf-grid">
              {(Object.keys(rates) as (keyof typeof rates)[]).map((k) => (
                <Field
                  key={k}
                  type="number"
                  min={k === 'assembly' || k === 'thickness' ? 1 : 0}
                  max={k === 'thickness' ? 100 : k === 'assembly' || k === 'back' ? 10 : 10000000}
                  step="any"
                  label={rateNames[k]}
                  value={t.rates[k]}
                  on={(v) => w.edit({ tariff: { ...t, rates: { ...t.rates, [k]: +v } } })}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  )
}

function ProductThumbnail({ product, path }: { product: Product; path: string }) {
  const asset =
    product.photo || (product.template === 'glb' && (product.variants[0]?.asset || product.asset))
  if (!asset && product.template === 'glb') return <span />
  const src = asset
    ? '/api/' + path + '/media/' + asset + '/thumb'
    : '/models/' + product.template + '.webp'
  return <img loading="lazy" src={src} alt="" />
}

export function Catalog({ w }: { w: Workplace }) {
  const [id, choose] = useState<string>(() => history.state?.product || ''),
    [template, pick] = useState('swing'),
    [query, search] = useState(''),
    [state, filter] = useState(''),
    [category, select] = useState('')
  const [percent, set] = useState(5),
    [preview, show] = useState(false)
  const products = w.draft.products
  const p = products.find((x) => x.id === id)
  const update = (items: Product[]) => w.edit({ products: items })
  const list = products.filter(
    (p) =>
      (!state || state === p.status) &&
      (!category || p.category === category) &&
      [p.name, p.category, p.sku].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function add(p: Product) {
    update([...products, p])
    choose(p.id)
  }
  const bulk = list
    .filter((p) => p.status !== 'archive' && p.priceMode === 'fixed' && p.price)
    .map((p) => ({ ...p, price: Math.round((p.price! * (100 + percent)) / 100) }))
  if (p)
    return (
      <ProductEditor
        key={p.id}
        w={w}
        p={p}
        back={() => choose('')}
        change={(patch) => update(products.map((o) => (o === p ? { ...o, ...patch } : o)))}
      />
    )
  return (
    <div className="pf-stack">
      <div className="pf-card pf-stack">
        <h2>Добавить изделие</h2>
        <Exchange w={w} />
        <p>
          Начните с параметрической конструкции или загрузите готовую модель. У каждой позиции свой
          артикул и цена. Изменения появятся на сайте после публикации.
        </p>
        <div className="pf-toolbar">
          <Select
            label="Шаблон"
            value={template}
            on={pick}
            options={{
              ...Object.fromEntries(Object.entries(catalog).map(([id, e]) => [id, e.name])),
              glb: 'Готовая 3D-модель GLB',
            }}
          />
          <button
            className="pf-primary"
            disabled={!w.data.access.upload}
            onClick={() => add(starter(template))}
          >
            <Plus />
            Создать товар
          </button>
          <button onClick={() => w.go('media')}>Загрузить GLB</button>
        </div>
        <div className="pf-grid pf-templates">
          {Object.entries(catalog)
            .slice(0, 4)
            .map(([key, v]) => (
              <button
                key={key}
                className="pf-tile"
                disabled={!w.data.access.upload}
                onClick={() => add(starter(key))}
              >
                <img width={120} height={104} alt="" src={'/models/' + key + '.webp'} />
                <strong>
                  {v.name}
                  <Plus />
                </strong>
              </button>
            ))}
        </div>
      </div>
      <Tariff w={w} />
      <div className="pf-card pf-stack">
        <h2>Мои товары · {list.length}</h2>
        <div className="pf-toolbar">
          <Field label="Найти по названию или артикулу" value={query} on={search} type="search" />
          <Select label="Статус" value={state} on={filter} options={{ '': 'Все', ...statuses }} />
          <Select
            label="Категория"
            value={category}
            on={select}
            options={{ '': 'Все', ...Object.fromEntries(products.map((p) => [p.category, p.category])) }}
          />
        </div>
        {!list.length && <p>Здесь появятся подходящие товары. Измените фильтры или добавьте изделие.</p>}
        {list.map((p) => (
          <div className="pf-item pf-product-row" key={p.id}>
            <ProductThumbnail product={p} path={w.path} />
            <div>
              <b>{p.name || 'Без названия'}</b>
              <small>
                {p.sku} · {p.category} · {statuses[p.status]}
              </small>
              <span>
                {p.priceMode === 'fixed'
                  ? p.price
                    ? labelAmount(p.price)
                    : 'Укажите цену'
                  : modes[p.priceMode]}
              </span>
            </div>
            <div className="pf-row">
              <button className="pf-link" onClick={() => choose(p.id)}>
                Изменить
              </button>
              <button
                className="pf-link"
                aria-label={'Скопировать ' + p.name}
                onClick={() =>
                  add({
                    ...structuredClone(p),
                    id: uid(),
                    name: p.name + ' · копия',
                    sku: p.sku + '-2',
                    status: 'draft',
                  })
                }
              >
                <Copy />
              </button>
            </div>
          </div>
        ))}
        {!!bulk.length && (
          <div className="pf-toolbar">
            <Field
              label="Изменить фиксированные цены выборки, %"
              type="number"
              step="any"
              value={percent}
              on={(v) => set(+v)}
            />
            <button onClick={() => show(true)}>Сравнить цены</button>
          </div>
        )}
        {preview && (
          <Modal title="Проверка новых цен" close={() => show(false)}>
            {bulk.map((o) => (
              <div className="pf-item" key={o.id}>
                {o.sku} · {labelAmount(products.find((p) => p.id === o.id)!.price)} →{' '}
                {labelAmount(o.price)}
              </div>
            ))}
            <p>Варианты и доплаты не меняются.</p>
            <button
              className="pf-primary"
              disabled={bulk.some((p) => p.price <= 0 || p.price > 1e8)}
              onClick={() => {
                update(products.map((p) => bulk.find((o) => o.id === p.id) || p))
                show(false)
              }}
            >
              Применить к черновику
            </button>
          </Modal>
        )}
      </div>
      <CatalogHistory w={w} />
      <details className="pf-card">
        <summary>История каталога</summary>
        {w.data.prices.map((row, i) => {
          const changes = JSON.parse(row.changes) as {
            delta: { sku: string; from?: number; to: number; status: keyof typeof statuses }[]
            tariff: boolean
            removed?: string[]
            assembly?: boolean
            delivery?: boolean
          }
          return (
            <div key={i} className="pf-item">
              <small>{date(row.created, w.draft.timezone)}</small>
              <div>
                {changes.tariff && <p>Изменены ставки</p>}
                {changes.assembly && <p>Изменён монтаж</p>}
                {changes.delivery && <p>Изменена доставка</p>}
                {changes.removed?.map((s, i) => (
                  <div key={i}>Убрано · {s}</div>
                ))}
                {changes.delta.map((d, i) => (
                  <div key={i}>
                    {d.sku} · {statuses[d.status]} · {d.from || '—'} → {d.to || '—'} ₽
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </details>
    </div>
  )
}

type Book = Pick<Draft, 'products' | 'tariff' | 'assembly' | 'delivery'>
function CatalogHistory({ w }: { w: Workplace }) {
  const [before, move] = useState(0),
    [version, choose] = useState(0),
    [confirmed, confirm] = useState(false)
  const task = useAction()
  const root = w.path + '/catalogs'
  const list = useQuery<{ revision: number; products: number; created: number }[]>(
    root + (before ? '?before=' + before : ''),
    w.data.company.revision,
  )
  const preview = useQuery<Book>(version ? root + '/' + version : '')
  const b = preview.data
  const close = () => {
    choose(0)
    confirm(false)
    task.clear()
  }
  function restore() {
    task.run(async () => {
      const revision = await w.flush()
      await api(root + '/restore', { version, revision, confirm: confirmed })
      move(0)
      close()
      w.refresh()
    }, 'Версия перенесена в черновик. Проверьте связи с секциями и моделями перед публикацией.')
  }
  const value = (p: Product | undefined) =>
    p ? (p.priceMode === 'fixed' ? labelAmount(p.price) : modes[p.priceMode]) : 'Нет в версии'
  return (
    <details className="pf-card">
      <summary>Версии прайса и товаров</summary>
      <div className="pf-stack">
        <p>
          Сохраняются товары со всеми вариантами, ставки, доставка и монтаж. Здесь можно сравнить их с
          текущим черновиком.
        </p>
        {!version && <Feedback {...task} />}
        {!list.data ? (
          <Loading error={list.error} retry={list.refresh} />
        ) : (
          <>
            {!list.data.length && <p>Здесь появятся сохранённые версии.</p>}
            {list.data.map((v) => (
              <div key={v.revision} className="pf-item">
                <div>
                  <b>
                    Черновик № {v.revision} · товаров {v.products}
                  </b>
                  <small>{date(v.created, w.draft.timezone)}</small>
                </div>
                <button
                  onClick={() => {
                    task.clear()
                    choose(v.revision)
                  }}
                >
                  Сравнить версию № {v.revision}
                </button>
              </div>
            ))}
            {before > 0 && <button onClick={() => move(0)}>К новым версиям</button>}
            {list.data.length === 50 && (
              <button onClick={() => move(list.data!.at(-1)!.revision)}>Более ранние</button>
            )}
          </>
        )}
        {version > 0 && (
          <Modal wide title={'Каталог № ' + version} close={close}>
            {!b ? (
              <Loading view="preview" retry={preview.refresh} error={preview.error} />
            ) : (
              <div className="pf-stack">
                <p>Сейчас → в выбранной версии</p>
                <div>
                  Доставка · {labelAmount(w.draft.delivery)} → {labelAmount(b.delivery)}
                  <br />
                  Монтаж · {labelAmount(w.draft.assembly)} → {labelAmount(b.assembly)}
                </div>
                {JSON.stringify(b.tariff) !== JSON.stringify(w.draft.tariff) && (
                  <div className="pf-alert">Ставки материалов или работ отличаются.</div>
                )}
                {b.tariff && (
                  <details>
                    <summary>Ставки выбранной версии</summary>
                    {finishKeys.map((k) => (
                      <div key={k}>
                        {finishes[k][0]} · {labelAmount(b.tariff!.area[k])} за м²
                      </div>
                    ))}
                    {(Object.keys(rateNames) as (keyof typeof rates)[]).map((k) => (
                      <div key={k}>
                        {rateNames[k]} · {b.tariff!.rates[k]}
                      </div>
                    ))}
                  </details>
                )}
                {[...new Set([...w.draft.products, ...b.products].map((p) => p.id))].map((id) => {
                  const now = w.draft.products.find((p) => p.id === id),
                    to = b.products.find((p) => p.id === id)
                  const diff = JSON.stringify(now) !== JSON.stringify(to)
                  return (
                    <div key={id} className="pf-item">
                      <div>
                        <b>
                          {(to || now)!.sku} · {(to || now)!.name}
                        </b>
                        <small>
                          {to
                            ? statuses[to.status] + ' · вариантов ' + to.variants.length
                            : 'Будет убран'}
                          {diff ? ' · Изменение' : ''}
                        </small>
                      </div>
                      <span>
                        {value(now)} → {value(to)}
                      </span>
                    </div>
                  )
                })}
                <p>
                  Текущая версия останется в истории. Оформление, контакты, опубликованная витрина и
                  полученные заявки сохранятся. Файлы из архива при необходимости верните через
                  медиатеку.
                </p>
                <Check checked={confirmed} on={confirm}>
                  Заменить товары и прайс в черновике
                </Check>
                <Feedback {...task} />
                <button
                  className="pf-primary"
                  onClick={restore}
                  disabled={!w.data.access.edit || !confirmed || task.busy}
                >
                  Восстановить в черновике
                </button>
              </div>
            )}
          </Modal>
        )}
      </div>
    </details>
  )
}

export function ProductEditor({
  w,
  p,
  back,
  change,
}: {
  w: Workplace
  p: Product
  back: () => void
  change: (patch: Partial<Product>) => void
}) {
  const [samples, results] = useState<(QuoteLine & { dimensions: number[] })[]>([])
  const [replacement, swap] = useState('')
  const glb = p.template === 'glb'
  const fixed = glb || catalog[p.template].fixed
  const refs = w.draft.blocks.filter(
    (b) => b.products.includes(p.id) || b.entries.some((e) => e.product === p.id),
  )
  function archive() {
    if (!confirm('Переместить товар в архив? Ранее отправленные проекты сохранят свою версию.')) return
    const blocks = w.draft.blocks.map((b) => ({
      ...b,
      products: b.products.map((x) => (x === p.id ? replacement : x)).filter(Boolean),
      entries: b.entries.map((e) => (e.product === p.id ? { ...e, product: replacement } : e)),
    }))
    w.edit({
      blocks,
      products: w.draft.products.map((x) => (x === p ? { ...p, status: 'archive' } : x)),
    })
    back()
  }
  async function test() {
    await w.flush()
    results(await api(w.path + '/price-test', { id: p.id }))
  }
  return (
    <div className="pf-stack">
      <div className="pf-row between">
        <button onClick={back}>
          <ArrowLeft />
          Все товары
        </button>
        <span className="pf-badge">{statuses[p.status]}</span>
      </div>
      <section className="pf-card pf-stack">
        <h2>{glb ? 'Статическая модель' : catalog[p.template].name}</h2>
        <div className="pf-split">
          <Field
            label="Название товара"
            maxLength={160}
            value={p.name}
            on={(name) => change({ name })}
          />
          <Field label="Артикул" value={p.sku} maxLength={60} on={(sku) => change({ sku })} />
          <Field
            label="Категория"
            maxLength={160}
            value={p.category}
            on={(category) => change({ category })}
          />
          <Select
            label="Доступность"
            value={p.status}
            on={(status) => change({ status })}
            options={statuses}
          />
        </div>
        <Text label="Описание" value={p.description} on={(description) => change({ description })} />
        <AssetField
          w={w}
          label="Фотография"
          kind="image"
          value={p.photo}
          on={(photo) => change({ photo })}
        />
        {glb && (
          <AssetField
            w={w}
            label="Подготовленный GLB"
            kind="glb"
            value={p.asset}
            on={(asset) => change({ asset, slots: [] })}
          />
        )}
      </section>
      {!fixed && (
        <section className="pf-card pf-stack">
          <h2>Размеры, мм</h2>
          {axes.map((a, i) => {
            const range = limits[catalog[p.template].family]
            return (
              <div key={a}>
                <b>
                  {axisNames[a]} · {range[i * 2]}–{range[i * 2 + 1]}
                </b>
                <div className="pf-toolbar">
                  {(['min', 'max', 'step', 'value'] as const).map((k, j) => (
                    <Field
                      key={k}
                      label={['Минимум', 'Максимум', 'Шаг', 'На старте'][j]}
                      type="number"
                      min={1}
                      max={15000}
                      value={p[a][k]}
                      on={(v) => change({ [a]: { ...p[a], [k]: +v } })}
                    />
                  ))}
                </div>
              </div>
            )
          })}
          <h3>Допустимая конструкция</h3>
          <div className="pf-split">
            {(['sections', 'maxSections', 'drawers', 'shelves'] as const).map((k, i) => (
              <Field
                key={k}
                label={['Секций на старте', 'Максимум секций', 'Максимум ящиков', 'Максимум полок'][i]}
                type="number"
                min={i < 2 ? 1 : 0}
                max={[8, 8, 7, 12][i]}
                value={p[k]}
                on={(v) => change({ [k]: +v })}
              />
            ))}
          </div>
          {catalog[p.template].family === 'wardrobe' && (
            <>
              <div className="pf-row">
                {(['swing', 'slide', 'none'] as const).map((m, i) => (
                  <Check
                    key={m}
                    checked={p.modes.includes(m)}
                    on={(v) => change({ modes: v ? [...p.modes, m] : p.modes.filter((x) => x !== m) })}
                  >
                    {['Распашные', 'Купе', 'Без фасадов'][i]}
                  </Check>
                ))}
              </div>
              <div className="pf-row">
                {(['mirror', 'light', 'loft', 'rod'] as const).map((k, i) => (
                  <Check key={k} checked={p[k]} on={(v) => change({ [k]: v })}>
                    {['Зеркала', 'Подсветка', 'Антресоль', 'Штанга'][i]}
                  </Check>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      <section className="pf-card pf-stack">
        <h2>Отделки и доплаты</h2>
        {p.samples?.map((sample) => (
          <p key={sample.code}>
            {sample.photo && (
              <img
                src={'/api/' + w.path + '/media/' + sample.photo + '/web'}
                width={72}
                alt={sample.code}
              />
            )}{' '}
            {sample.code} · {finishes[sample.finish][0]} ·{' '}
            {sample.roles.map((r) => (r === 'body' ? 'корпус' : 'фасад')).join(', ')}
          </p>
        ))}
        <FinishPicker
          value={p.finishes}
          on={(finishes) =>
            change({
              finishes,
              slots: p.slots.map((s) => ({
                ...s,
                finishes: s.finishes.filter((f) => finishes.includes(f)),
              })),
            })
          }
        />
        {!glb && (
          <details>
            <summary>Ограничения фабрики</summary>
            <p>
              Корпус и фасады используют основную палитру. Для опор и ручек одного изделия нужен общий
              материал.
            </p>
            {(['bodyFinishes', 'frontFinishes', 'supports', 'fittings'] as const).map((role, i) => (
              <div key={role}>
                <strong>{['Корпус', 'Фасады', 'Опоры', 'Ручки'][i]}</strong>
                <FinishPicker
                  value={palette(p, role)}
                  choices={i < 2 ? p.finishes : finishKeys}
                  on={(v) => change({ [role]: v })}
                />
                <button type="button" onClick={() => change({ [role]: undefined })}>
                  По умолчанию
                </button>
              </div>
            ))}
            {!fixed && (
              <Field
                type="number"
                label="Толщина плиты, мм"
                min={16}
                max={60}
                value={p.thickness ?? ''}
                on={(v) => change({ thickness: v ? +v : undefined })}
              />
            )}
            <p>Отметьте запрещённые фасады для каждого корпуса</p>
            {palette(p, 'bodyFinishes').map((body) => (
              <div key={body}>
                {finishes[body][0]}
                <FinishPicker
                  choices={palette(p, 'frontFinishes')}
                  value={(p.incompatible ?? []).filter((x) => x.body === body).map((x) => x.front)}
                  on={(v) =>
                    change({
                      incompatible: [
                        ...(p.incompatible ?? []).filter((x) => x.body !== body),
                        ...v.map((front) => ({ body, front })),
                      ],
                    })
                  }
                />
              </div>
            ))}
          </details>
        )}
        <small>Доплата за материал учитывается один раз на изделие.</small>
        <div className="pf-grid">
          {[...new Set([...p.finishes, ...(p.supports ?? []), ...(p.fittings ?? [])])].map((f) => (
            <Field
              key={f}
              label={finishes[f][0] + ' · ₽'}
              type="number"
              max={100000000}
              min={0}
              value={p.extras[f] || 0}
              on={(v) => change({ extras: { ...p.extras, [f]: +v } })}
            />
          ))}
        </div>
        {glb && <ModelSlots key={p.asset} w={w} product={p} change={change} />}
      </section>
      <section className="pf-card pf-stack">
        <h2>Варианты</h2>
        <p>
          Для разных исполнений задайте артикул, размер или модель. Первый доступный вариант открывается
          по умолчанию.
        </p>
        {p.variants.map((v, i) => {
          const patch = (delta: Partial<typeof v>) =>
            change({ variants: p.variants.map((x, j) => (i === j ? { ...x, ...delta } : x)) })
          return (
            <div key={v.id} className="pf-card pf-stack">
              <div className="pf-split">
                <Field
                  label="Название варианта"
                  maxLength={160}
                  required
                  value={v.name}
                  on={(name) => patch({ name })}
                />
                <Field
                  label="Артикул варианта"
                  maxLength={160}
                  required
                  value={v.sku}
                  on={(sku) => patch({ sku })}
                />
                <Field
                  label="Доплата, ₽"
                  max={100000000}
                  value={v.extra}
                  type="number"
                  min={0}
                  on={(n) => patch({ extra: +n })}
                />
                <Select<string>
                  label="Отделка"
                  value={v.finish || ''}
                  on={(f) => patch({ finish: (f as Finish) || undefined })}
                  options={{
                    '': 'По выбору покупателя',
                    ...Object.fromEntries(p.finishes.map((f) => [f, finishes[f][0]])),
                  }}
                />
              </div>
              {glb ? (
                <AssetField
                  label="Модель варианта"
                  w={w}
                  kind="glb"
                  value={v.asset}
                  on={(asset) => patch({ asset })}
                />
              ) : (
                !fixed && (
                  <div className="pf-thirds">
                    {axes.map((a) => (
                      <Field
                        key={a}
                        label={axisNames[a]}
                        type="number"
                        value={String(v[a] || '')}
                        on={(x) => patch({ [a]: x ? +x : undefined })}
                        placeholder="На выбор"
                      />
                    ))}
                  </div>
                )
              )}
              <div className="pf-row between">
                <Check checked={v.enabled} on={(enabled) => patch({ enabled })}>
                  Доступен
                </Check>
                <button onClick={() => change({ variants: p.variants.filter((x) => x !== v) })}>
                  <Trash2 />
                  Убрать вариант
                </button>
              </div>
            </div>
          )
        })}
        <button
          disabled={p.variants.length >= 40}
          onClick={() =>
            change({
              variants: [
                ...p.variants,
                {
                  id: uid(),
                  name: 'Вариант ' + (p.variants.length + 1),
                  sku: p.sku + '-' + (p.variants.length + 1),
                  extra: 0,
                  asset: '',
                  enabled: true,
                },
              ],
            })
          }
        >
          <Plus />
          Добавить вариант
        </button>
      </section>
      <section className="pf-card pf-stack">
        <h2>Стоимость</h2>
        <div className="pf-split">
          <Select
            label="Расчёт"
            value={p.priceMode}
            on={(priceMode) => {
              results([])
              change({ priceMode })
            }}
            options={modes}
          />
          {p.priceMode === 'fixed' ? (
            <Field
              type="number"
              label="Цена, ₽"
              max={100000000}
              value={String(p.price ?? '')}
              min={1}
              on={(v) => change({ price: v ? +v : null })}
            />
          ) : (
            p.priceMode === 'parts' && (
              <Field
                type="number"
                label="Коэффициент цены"
                max={100}
                step="any"
                min={0.01}
                value={p.markup}
                on={(v) => change({ markup: +v })}
              />
            )
          )}
          <Field
            label="Себестоимость, ₽ · закрытая"
            max={100000000}
            type="number"
            min={0}
            value={String(p.cost ?? '')}
            on={(v) => change({ cost: v ? +v : null })}
          />
        </div>
        {p.priceMode === 'parts' && <Tariff w={w} />}
        <div className="pf-row">
          <button data-lesson="price" disabled={w.busy} onClick={() => w.run(test)}>
            Проверить цену
          </button>
          <button
            className="pf-primary"
            disabled={w.busy}
            onClick={() =>
              w.run(async () => {
                await test()
                change({ status: 'available' })
                await w.flush()
                back()
              }, 'Товар готов к публикации')
            }
          >
            Сделать доступным
          </button>
        </div>
        {samples.map((s) => (
          <details open key={s.id}>
            <summary>
              {s.sku} · {s.dimensions.join(' × ')} мм · {labelAmount(s.amount)}
            </summary>
            {s.lines.map((l) => (
              <div className="pf-item" key={l.name}>
                {l.name}
                <b>{labelAmount(l.value)}</b>
              </div>
            ))}
          </details>
        ))}
      </section>
      <section className="pf-card pf-stack">
        <h3>Архивирование</h3>
        {!!refs.length && (
          <>
            <p>Связанные секции · {refs.map((b) => b.title).join(', ')}</p>
            <Select
              label="Заменить на"
              value={replacement}
              on={swap}
              options={{
                '': 'Снять привязку',
                ...Object.fromEntries(
                  w.draft.products
                    .filter((x) => x.id !== p.id && x.status === 'available')
                    .map((x) => [x.id, x.name]),
                ),
              }}
            />
          </>
        )}
        <button className="pf-danger" onClick={archive}>
          <Archive />
          Перенести в архив
        </button>
      </section>
    </div>
  )
}
import { ModelSlots } from './Media'
