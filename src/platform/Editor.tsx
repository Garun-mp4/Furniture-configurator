import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { download, list, load } from '../core/storage'
import { bindDrafts, freshKey, draftWriter } from '../core/drafts'
import { family, fixedItem, normalize, resizeSections, capacity } from '../core/catalog'
import { connectEditor, type EditorContext } from '../core/commerce'
import { finishes, uid, type Project, type Item, type Finish } from '../core/model'
import { api, message } from './api'
import { Contacts } from './Intake'
import { Checkout } from './Checkout'
import { Field, Select, Feedback } from './common'
import {
  axes,
  axisNames,
  palette,
  hardwareChoices,
  complexity,
  blankProject,
  checkProject,
  checkItem,
  dimension,
  productItem,
  roomWith,
} from './products'
import { labelAmount, type Showroom, type Quote } from './schema'
import { photo, picked, roomProject, storefront, type Store } from './shopContext'
import { track, tracking } from './tracking'

type Saved = { project: Project; quote: Quote; site: Showroom; lead?: string; id?: string }
export async function openSaved(root: HTMLElement) {
  const read = location.pathname === '/project'
  const params = new URLSearchParams(location.search)
  const key = location.hash.slice(1)
  const path =
    'team/' +
    encodeURIComponent(params.get('company') || '') +
    '/project/' +
    encodeURIComponent(params.get('project') || '')
  const data = await api<Saved>(read ? 'project' : path, read ? { key } : undefined)
  const s = storefront(data.site, read ? key : undefined)
  if (!read) {
    s.estimate = (project, signal) => api(path + '/quote', { project }, 'POST', signal)
    s.media = (id, part = 'web') =>
      '/api/team/' + s.site.company + '/media/' + id + '/' + part + '?project=' + data.id
  }
  await openEditor(root, s, data)
}

function switchMode(s: Store, p: Project, full: boolean) {
  if (!p.items.length) return
  try {
    const { key } = draftWriter(localStorage, freshKey('d'))(p)
    const params = new URLSearchParams(location.search)
    for (const k of ['room', 'item', 'simple', 'full', 'variant', 'finish', 'width', 'scene'])
      params.delete(k)
    params.set(full ? 'full' : 'simple', '1')
    history.pushState(
      full ? { formaDraft: key } : { simple: key, simpleRoom: p.items.length > 1, keepLayout: true },
      '',
      s.base + '/edit?' + params + location.hash,
    )
    location.reload()
  } catch {
    alert('Не удалось сохранить копию. Скачайте проект JSON и откройте его на другом устройстве.')
  }
}
export async function openEditor(root: HTMLElement, s: Store, saved?: Saved) {
  const site = s.site
  const readonly = !!saved && !saved.lead
  const manager = saved?.lead ? { lead: saved.lead, id: saved.id! } : undefined
  const params = new URLSearchParams(location.search)
  const start = params.get('item')
  const product = site.products.find((p) => p.id === start) || (!start ? site.products[0] : undefined)
  if (!product && !saved) throw Error('Этот товар больше недоступен. Перейдите в каталог компании.')
  const initial = !saved && start && product ? picked(s, product, params) : undefined
  const room = params.get('room')
  const project = saved?.project || (room ? roomProject(s, room, params) : blankProject(site))
  const validate = (p: Project) => checkProject(p, site.company, site.products, site.models, true)
  // A showroom tablet must not offer a previous visitor's saved room to the next customer.
  const salon = !saved && !site.preview && params.get('via') === 'salon' && params.get('tablet') === '1'
  const scope =
    site.company +
    (salon ? ':salon:' + project.room.id : '') +
    (manager ? ':staff:' + manager.id : readonly ? ':view' : site.preview ? ':preview' : '')
  bindDrafts(scope, project, validate)
  document.title = site.name + ' · Проект в 3D'
  const explicit = params.has('simple') || location.pathname.endsWith('/form')
  const assigned = !saved && !site.preview && tracking(s).variant === 'form'
  const full = params.has('full')
  const simple = explicit || (assigned && !full)
  const test = simple ? null : document.createElement('canvas').getContext('webgl2')
  const fallback = simple || !test
  const cause = explicit
    ? params.has('simple')
      ? 'switch-form'
      : 'direct-form'
    : simple
      ? ''
      : !test
        ? 'no-webgl'
        : full
          ? 'switch-3d'
          : ''
  test?.getExtension('WEBGL_lose_context')?.loseContext()
  if (!saved) track(s, 'editor', product?.id, project.room.id, fallback ? 'form' : 'configurator', cause)
  if (fallback) {
    createRoot(root).render(
      <Simple s={s} initial={initial} project={project} stored={saved?.quote} manager={manager} />,
    )
    return
  }
  if (!saved && !site.preview) {
    const loading = document.createElement('div')
    loading.className = 'pf pf-boot-scene'
    loading.setAttribute('role', 'status')
    loading.textContent = 'Подготавливаем комнату и материалы… '
    const quick = document.createElement('a')
    const url = new URL(location.href)
    url.searchParams.set('simple', '1')
    quick.href = url.href
    quick.textContent = 'Продолжить без 3D'
    quick.onclick = (e) => {
      if (history.state?.formaDraft) {
        e.preventDefault()
        history.replaceState(history.state, '', url)
        location.reload()
      }
    }
    loading.append(quick)
    root.append(loading)
  }
  const context: EditorContext = {
    simple: (p, preview) =>
      switchMode(s, p.items.length ? p : preview ? roomWith(site, [preview]) : p, false),
    store: s,
    initial,
    manager,
    readonly,
    error: '',
    lines: new WeakMap(),
    quote: saved?.quote,
    list: Object.fromEntries(
      site.products.map((p) => {
        const o = productItem(p, site.models)
        return [
          p.id,
          {
            name: p.name,
            category: p.category,
            price: labelAmount(p.base),
            photo: photo(s, p),
            w: o.w,
            d: o.d,
            h: o.h,
            family: family(o),
            fixed: fixedItem(o),
          },
        ]
      }),
    ),
    create: (id, v) =>
      productItem(
        site.products.find((p) => p.id === id)!,
        site.models,
        v,
      ),
    capacity: (items) => complexity(items, site.models),
    validate: (o) =>
      checkItem(
        o,
        site.products.find((p) => p.id === o.product)!,
        site.models,
      ),
    checkout: (p) => (
      <Checkout
        s={s}
        project={p}
        manager={manager}
        stored={readonly || p === saved?.project ? saved?.quote : undefined}
        onQuote={applyQuote}
      />
    ),
    track: (kind, product) => track(s, kind, product, project.room.id),
  }
  connectEditor(context)
  if (saved) project.items.forEach((item, i) => context.lines.set(item, saved.quote.items[i]))
  const { useStore, get, set, note } = await import('../core/store')
  let timer = 0,
    controller: AbortController | undefined
  function applyQuote(p: Project, quote: Quote) {
    if (get().p !== p) return
    context.quote = quote
    p.items.forEach((item, j) => context.lines.set(item, quote.items[j]))
    context.error = ''
    set({})
  }
  function prices() {
    clearTimeout(timer)
    controller?.abort()
    const { p, preview, dialog } = get()
    // Checkout owns the signed quote while the estimate is open.
    if (readonly || dialog === 'Смета') return
    if (saved && p === saved.project && context.quote !== saved.quote) applyQuote(p, saved.quote)
    const ac = (controller = new AbortController())
    timer = window.setTimeout(async () => {
      try {
        const requests = [
          ...(p.items.length && p !== saved?.project ? [p] : []),
          ...(preview ? [roomWith(site, [{ ...preview, angle: 0, x: 0, z: 0 }])] : []),
        ]
        await Promise.all(
          requests.map(async (order) => {
            const { quote } = await s.estimate(order, ac.signal)
            if (ac.signal.aborted) return
            if (order === p) applyQuote(p, quote)
            else if (preview) context.lines.set(preview, quote.items[0])
          }),
        )
        if (!ac.signal.aborted && (preview || !p.items.length)) {
          context.error = ''
          set({})
        }
      } catch (e) {
        if (!ac.signal.aborted) {
          context.error = message(e)
          note(context.error)
        }
      }
    }, 170)
  }
  useStore.subscribe((a, b) => {
    const opening = a.dialog === 'Смета' && b.dialog !== a.dialog
    const resume =
      b.dialog === 'Смета' &&
      a.dialog !== b.dialog &&
      (a.p.items.some((item) => !context.lines.has(item)) ||
        (a.preview && !context.lines.has(a.preview)))
    if (opening || resume || (!a.before && (a.p !== b.p || a.preview !== b.preview || b.before)))
      prices()
  })
  document.documentElement.style.setProperty('--accent', site.accent)
  document.body.style.margin = '0'
  await import('../main')
  prices()
  if (!site.preview && !site.accepting)
    note('Сейчас доступны просмотр, примерка и сохранение. Приём проектов приостановлен.')
}

function Simple({
  s,
  initial,
  project,
  stored,
  manager,
}: {
  s: Store
  initial?: Item
  project: Project
  stored?: Quote
  manager?: { id: string; lead: string }
}) {
  const site = s.site
  const editable = !stored && !site.preview && !manager
  const [previous] = useState(() => {
    if (!editable) return
    const key = history.state?.simple || history.state?.formaDraft
    if (!/^d\d+$/.test(key)) return
    try {
      const data = load(key)
      if (data?.items.length)
        return {
          key,
          data,
          locked:
            key === history.state?.formaDraft || history.state?.simpleRoom || data.items.length > 1,
        }
    } catch {
      return { unavailable: true }
    }
  })
  const start = previous?.data?.items[0] || initial || project.items[0]
  const [composition, lock] = useState<Project | undefined>(
    previous?.locked ? previous.data : project.items.length ? project : undefined,
  )
  const [roomId, setRoomId] = useState(previous?.data?.room.id || project.room.id)
  const [selected, choose] = useState(start?.product || site.products[0].id)
  const offer = site.products.find((p) => p.id === selected)!
  const [item, select] = useState(() => start || productItem(offer, site.models))
  const [error, warn] = useState(
    previous?.unavailable
      ? 'Прошлая копия больше не подходит к текущему каталогу. Она осталась на устройстве. Проверьте ассортимент у компании.'
      : '',
  )
  const [copies, refresh] = useState<string[]>([])
  const write = useRef<ReturnType<typeof draftWriter> | undefined>(undefined)
  const from = useRef<string | undefined>(previous?.key)
  const [busy, freeze] = useState(false)
  const [price, setPrice] = useState<{ p: Project; q: Quote }>()
  const [copy, saved] = useState('')
  const model = !!item.asset
  const result = useMemo(() => {
    try {
      if (composition) return { p: composition }
      const checked = checkItem(item, offer, site.models)
      if (history.state?.keepLayout && previous?.data?.items[0]?.id === checked.id) {
        return {
          p: checkProject(
            { ...previous.data, items: [checked] },
            site.company,
            site.products,
            site.models,
          ),
        }
      }
      const p = roomWith(site, [checked])
      p.room.id = roomId
      return { p }
    } catch (e) {
      return { error: message(e).length < 180 ? message(e) : 'Проверьте параметры изделия' }
    }
  }, [item, composition, offer, roomId])
  useEffect(() => {
    if (!result.p || !editable) return
    try {
      write.current ??= draftWriter(localStorage, from.current || freshKey('d'))
      const { key, forked } = write.current(result.p)
      history.replaceState({ ...history.state, simple: key, simpleRoom: !!composition }, '')
      saved(
        forked
          ? 'В другой вкладке есть изменения. Создана отдельная копия.'
          : 'Копия сохранена в браузере',
      )
      refresh(list().filter((v) => v !== key))
    } catch {
      saved('Скачайте JSON, чтобы сохранить проект')
    }
  }, [result])
  function openCopy(p: Project) {
    if (!p.items.length) throw Error('В проекте нет изделий')
    write.current = undefined
    from.current = undefined
    const first = p.items[0]
    select(first)
    choose(first.product!)
    lock(p)
    warn('')
    setRoomId(p.room.id)
  }
  async function restore(source: string | File) {
    try {
      const p =
        typeof source === 'string'
          ? load(source)
          : await (await import('../core/archive')).readProject(source)
      if (!p) throw Error('Копия отсутствует')
      openCopy(p)
    } catch (e) {
      warn(
        message(e).length < 180
          ? message(e)
          : 'Откройте JSON или ZIP этой компании. Старый проект откройте в демо.',
      )
    }
  }
  const fixed = fixedItem(item)
  const chooseItem = (id: string) => {
    const p = site.products.find((p) => p.id === id)!
    select(productItem(p, site.models))
    choose(id)
  }
  const newItem = () => {
    write.current = undefined
    from.current = undefined
    lock(undefined)
    setRoomId(uid())
    chooseItem(selected)
    warn('')
  }
  return (
    <div className="pf">
      <main className="pf-main pf-stack pf-simple">
        <div className="pf-row between">
          <h1>{site.name}</h1>
          {!stored && !site.preview && site.publishPage !== false && (
            <a href={s.base || '/'}>К каталогу</a>
          )}
        </div>
        {!site.preview && !site.accepting && <Contacts site={site} />}
        <p>Расчёт без 3D · габариты указаны в миллиметрах.</p>
        {editable && (
          <details>
            <summary>Как рассчитать и сохранить проект</summary>
            <p>
              Выберите шкаф, введите размеры и раскройте «Наполнение секций». Нажмите «К смете», чтобы
              увидеть стоимость по позициям и услуги после замера.
            </p>
            <p>
              Можно скачать JSON и открыть его в «Мои проекты и импорт». При сбое связи сохраните файл.
              Если ответ после отправки не пришёл, повторите отправку в этой же вкладке.
            </p>
            <p>
              Код из SMS подтверждает номер. Проект и контакты уйдут компании только после отдельного
              нажатия «Отправить проект».
            </p>
          </details>
        )}
        {editable && result.p && (
          <div className="pf-simple-price pf-row between">
            <strong aria-live="polite">
              {price && price.p === result.p
                ? (price.q.total === null ? '' : price.q.partial ? 'от ' : '≈ ') +
                  labelAmount(price.q.total)
                : 'Расчёт…'}
            </strong>
            <button
              type="button"
              className="pf-primary"
              onClick={() => {
                const region = document.getElementById('estimate')
                region?.scrollIntoView({ block: 'start' })
                region?.focus({ preventScroll: true })
              }}
            >
              К смете
            </button>
          </div>
        )}
        <div className="pf-split">
          <section className="pf-card pf-stack">
            <fieldset disabled={busy} className="pf-simple-choice pf-stack">
              {composition ? (
                composition.items.map((o) => (
                  <div className="pf-item" key={o.id}>
                    <b>{site.products.find((p) => p.id === o.product)?.name}</b>
                    {[o.w, o.h, o.d].join(' × ')} мм · {finishes[o.body][0]}
                  </div>
                ))
              ) : (
                <>
                  <Select
                    label="Изделие"
                    value={selected}
                    on={chooseItem}
                    options={Object.fromEntries(
                      site.products.map((p) => [p.id, p.name + ' · ' + p.sku]),
                    )}
                  />
                  {offer.name.length > 28 && <strong>{offer.name}</strong>}
                  <img
                    style={{ objectFit: 'contain', height: 200, width: '100%' }}
                    src={item.asset ? s.media(item.asset, 'poster') : photo(s, offer)}
                    alt={offer.name}
                  />
                  {offer.samples
                    ?.filter((x) => x.photo && (x.finish === item.body || x.finish === item.front))
                    .map((x) => (
                      <figure key={x.code}>
                        <img width={80} height={80} src={s.media(x.photo)} alt={finishes[x.finish][0]} />
                        <figcaption>
                          Образец {x.code} · {finishes[x.finish][0]}
                        </figcaption>
                      </figure>
                    ))}
                  {offer.variants.length > 0 && (
                    <Select
                      label="Вариант"
                      value={item.variant || ''}
                      options={Object.fromEntries(offer.variants.map((v) => [v.id, v.name]))}
                      on={(v) => select(productItem(offer, site.models, v))}
                    />
                  )}
                  {fixed ? (
                    <b>{[item.w, item.h, item.d].join(' × ')} мм</b>
                  ) : (
                    <div className="pf-thirds">
                      {axes.map((a) => {
                        const r = dimension(offer, a, item.variant)
                        return (
                          <Field
                            key={a}
                            label={axisNames[a]}
                            type="number"
                            value={String(item[a] || '')}
                            min={r.min}
                            max={r.max}
                            step={r.step}
                            on={(v) => select({ ...item, [a]: +v })}
                            onBlur={() => {
                              // A valid project has already passed checkItem. Replacing it on
                              // focus loss would restart checkout even without a dimension change.
                              if (!result.p && item[a] >= r.min && item[a] <= r.max)
                                select(normalize(item))
                            }}
                            help={r.min + '–' + r.max + ' · шаг ' + r.step}
                          />
                        )
                      })}
                    </div>
                  )}
                  {!fixed && family(item) === 'wardrobe' && (
                    <Field
                      label="Секции"
                      type="number"
                      min={1}
                      max={Math.min(offer.maxSections, capacity(item))}
                      value={item.sections.length}
                      on={(v) => select(normalize(resizeSections(item, +v, offer)))}
                    />
                  )}
                  {!fixed && family(item) === 'wardrobe' && (
                    <details>
                      <summary>Наполнение секций</summary>
                      {item.sections.map((sec, i) => {
                        const update = (patch: Partial<typeof sec>) =>
                          select(
                            normalize({
                              ...item,
                              sections: item.sections.map((s, index) =>
                                index === i ? { ...s, ...patch } : s,
                              ),
                            }),
                          )
                        return (
                          <div key={i} className="pf-split">
                            <Field
                              type="number"
                              label={'Секция ' + (i + 1) + ' · ящики'}
                              min={0}
                              max={offer.drawers}
                              value={sec.drawers}
                              on={(v) =>
                                update({ drawers: Math.max(0, Math.min(offer.drawers, Math.floor(+v))) })
                              }
                            />
                            <Field
                              type="number"
                              label={'Секция ' + (i + 1) + ' · полки'}
                              min={0}
                              max={offer.shelves}
                              value={sec.shelves.length}
                              on={(v) =>
                                update({
                                  shelves: Array(
                                    Math.max(0, Math.min(offer.shelves, Math.floor(+v) || 0)),
                                  ).fill(0),
                                })
                              }
                            />
                          </div>
                        )
                      })}
                    </details>
                  )}
                  {!model && !offer.variants.find((v) => v.id === item.variant)?.finish && (
                    <Select<string>
                      label="Отделка"
                      value={item.body}
                      on={(v) => {
                        const f = v as Finish
                        select(
                          fixed
                            ? productItem(offer, site.models, item.variant, f)
                            : {
                                ...item,
                                body: f,
                                ...(palette(offer, 'frontFinishes').includes(f)
                                  ? { front: f, doors: item.doors.map((d) => ({ ...d, mat: f })) }
                                  : {}),
                              },
                        )
                      }}
                      options={Object.fromEntries(
                        palette(offer, 'bodyFinishes').map((f) => [f, finishes[f][0]]),
                      )}
                    />
                  )}
                  {!model && !offer.variants.find((v) => v.id === item.variant)?.finish && (
                    <>
                      <Select<string>
                        label="Фасады"
                        value={item.front}
                        on={(front) =>
                          select({
                            ...item,
                            front: front as Finish,
                            doors: item.doors.map((d) => ({ ...d, mat: front as Finish })),
                          })
                        }
                        options={Object.fromEntries(
                          palette(offer, 'frontFinishes').map((f) => [f, finishes[f][0]]),
                        )}
                      />
                      <Select<string>
                        label="Опоры и фурнитура"
                        value={item.hardware}
                        on={(hardware) => select({ ...item, hardware: hardware as Finish })}
                        options={Object.fromEntries(
                          hardwareChoices(offer, item).map((f) => [f, finishes[f][0]]),
                        )}
                      />
                    </>
                  )}
                  {model &&
                    !offer.variants.find((v) => v.id === item.variant)?.finish &&
                    offer.slots.map((slot) => (
                      <Select<string>
                        key={slot.index}
                        label={slot.name}
                        value={item.slots?.[slot.index] || ''}
                        on={(v) => {
                          const slots = { ...item.slots }
                          if (v) slots[slot.index] = v as Finish
                          else delete slots[slot.index]
                          select({ ...item, slots })
                        }}
                        options={{
                          '': 'Исходный материал',
                          ...Object.fromEntries(slot.finishes.map((f) => [f, finishes[f][0]])),
                        }}
                      />
                    ))}
                </>
              )}
              {editable && (
                <details className="pf-stack">
                  <summary>Мои проекты и импорт</summary>
                  <p>
                    Копии на этом устройстве относятся к этой компании. Файл откроется отдельной копией с
                    текущими ценами. Если модель снята с публикации, обратитесь в компанию.
                  </p>
                  <label className="pf-field">
                    <span>Импорт ZIP или JSON</span>
                    <input
                      type="file"
                      accept=".json,.zip"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.target.value = ''
                        if (f) void restore(f)
                      }}
                    />
                  </label>
                  {copies.map((key) => (
                    <button type="button" key={key} onClick={() => restore(key)}>
                      Открыть копию · {new Date(+key.slice(1)).toLocaleString('ru-RU')}
                    </button>
                  ))}
                  <button type="button" onClick={newItem}>
                    Начать новый проект
                  </button>
                </details>
              )}
            </fieldset>
            {editable && result.p && (
              <button disabled={busy} onClick={() => switchMode(s, result.p!, true)}>
                Спроектировать комнату в 3D
              </button>
            )}
            {error && <Feedback error={error} />}
            <small>{copy}</small>
            {result.p && (
              <button
                onClick={() => {
                  download('Проект.json', JSON.stringify(result.p, null, 2), 'application/json')
                  track(s, 'save')
                }}
              >
                Скачать проект JSON
              </button>
            )}
          </section>
          <section className="pf-card" id="estimate" tabIndex={-1}>
            {result.p ? (
              <Checkout
                s={s}
                project={result.p}
                stored={stored}
                manager={manager}
                onLock={freeze}
                onQuote={(p, q) => setPrice({ p, q })}
              />
            ) : (
              <Feedback error={result.error} />
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
