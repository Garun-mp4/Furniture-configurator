import { useEffect, useRef, useState } from 'react'
import { ImageCrop } from './ImageCrop'
import { Crop, Trash2, X, Archive, Box, FileUp, Download, Images, RefreshCw, Plus } from 'lucide-react'
import { Field, Check, Select, Feedback, Loading, Modal } from './common'
import { api, date, useQuery, type Workplace } from './api'
import { limits, MiB } from './calibration'
import { starter, sectionLabels, type Draft } from './schema'
import type { Asset } from './Media'
import { CalibrationDialog } from './ModelPreview'

const kinds = { glb: 'Модель GLB', video: 'Видео', image: 'Изображение' }
const stages: Record<string, string> = {
  working: 'Обработка',
  queued: 'В очереди',
  ready: 'Готово',
  failed: 'Ошибка обработки',
  cancelled: 'Отменено',
}
export const mb = (n: number) =>
  n < 1024
    ? n + ' Б'
    : n < MiB
      ? Math.ceil(n / 1024) + ' КиБ'
      : (n / MiB).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' МиБ'
const pending = (a: Asset) => ['queued', 'working'].includes(a.state)
function fileProblem(file: File, only?: 'image' | 'video', previous?: Asset) {
  const ext = file.name.split('.').at(-1)?.toLowerCase()
  const kind =
    ext === 'mp4'
      ? 'video'
      : ext === 'glb'
        ? 'glb'
        : ext && ['png', 'jpg', 'jpeg', 'webp'].includes(ext)
          ? 'image'
          : null
  if (only && only !== kind)
    return only === 'image' ? 'Выберите PNG, JPEG или WebP.' : 'Выберите видео MP4.'
  if (!kind)
    return 'Экспортируйте OBJ, FBX или SKP в самодостаточный GLB 2.0 или закажите помощь в разделе «Услуги».'
  if (previous && previous.kind !== kind) return 'Новая версия должна быть того же типа.'
  if (file.size > limits[kind] * MiB) return 'Файл превышает лимит ' + limits[kind] + ' МиБ.'
  if (!file.size) return 'Файл пуст.'
  return ''
}
export function Upload({
  path,
  previous,
  done,
  cancel,
  enabled = true,
  only,
  initialFile,
  onStage,
  onBusy,
}: {
  path: string
  previous?: Asset
  done: (id: string) => void
  cancel: () => void
  enabled?: boolean
  only?: 'image' | 'video'
  initialFile?: File
  onStage?: (file?: File) => void
  onBusy?: (busy: boolean) => void
}) {
  const [cropping, crop] = useState(false)
  const [rights, accept] = useState(false),
    [file, choose] = useState<File | undefined>(initialFile),
    [error, fail] = useState('')
  const [loaded, set] = useState<number>()
  const request = useRef<XMLHttpRequest | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(
    () => () => {
      request.current?.abort()
    },
    [],
  )
  const [drag, highlight] = useState(false)
  const [url, show] = useState('')
  const problem = file ? fileProblem(file, only, previous) : ''
  useEffect(() => {
    if (!only || !file || problem) return
    const src = URL.createObjectURL(file)
    show(src)
    return () => URL.revokeObjectURL(src)
  }, [only, file, problem])
  function pick(f?: File) {
    if (!f || loaded !== undefined || !enabled) return
    choose(f)
    onStage?.(f)
    accept(false)
    fail('')
  }
  function submit() {
    if (!file || !rights || !enabled) return
    if (problem) return fail(problem)
    const x = new XMLHttpRequest()
    request.current = x
    fail('')
    set(0)
    onBusy?.(true)
    x.open('POST', '/api/' + path + '/assets')
    x.setRequestHeader('content-type', 'application/octet-stream')
    x.setRequestHeader('x-file', encodeURIComponent(file.name))
    x.setRequestHeader('x-rights', 'yes')
    x.setRequestHeader('x-forma', '1')
    if (previous) x.setRequestHeader('x-previous', previous.id)
    x.timeout = 120000
    x.responseType = 'json'
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) set(Math.round((100 * e.loaded) / e.total))
    }
    x.onabort = () => {
      set(undefined)
      fail('Загрузка отменена. Можно повторить.')
    }
    x.onerror = x.ontimeout = () => {
      set(undefined)
      fail('Не удалось передать файл. Проверьте сеть и обновите список перед повтором.')
    }
    x.onload = () => {
      set(undefined)
      if (!x.response?.id || x.status !== 200)
        return fail(x.response?.error || 'Проверьте размер и формат файла.')
      if (input.current) input.current.value = ''
      choose(undefined)
      accept(false)
      done(x.response.id)
    }
    x.onloadend = () => {
      onBusy?.(false)
      request.current = null
    }
    x.send(file)
  }
  return (
    <section className="pf-card pf-stack">
      {only ? (
        <label
          className="pf-drop"
          data-drag={drag}
          onDragOver={(e) => {
            e.preventDefault()
            highlight(true)
          }}
          onDragLeave={() => highlight(false)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            highlight(false)
            pick(e.dataTransfer.files[0])
          }}
        >
          <input
            type="file"
            ref={input}
            aria-label="Файл с устройства"
            disabled={loaded !== undefined || !enabled}
            accept={only === 'image' ? '.png,.jpeg,.jpg,.webp' : '.mp4'}
            onChange={(e) => pick(e.target.files?.[0])}
          />
          {url && file && !problem ? (
            only === 'image' ? (
              <img src={url} alt="Предпросмотр файла" />
            ) : (
              <video src={url} muted playsInline preload="metadata" />
            )
          ) : (
            <FileUp />
          )}
          <b>
            {file ? file.name + ' · ' + mb(file.size) : 'Перетащите файл или выберите на устройстве'}
          </b>
          <small>
            {only === 'image'
              ? 'PNG, JPEG или WebP до 10 МиБ'
              : 'MP4 с H.264 до 30 МиБ и 60 секунд. Звук будет удалён.'}
          </small>
        </label>
      ) : (
        <>
          <h2>{previous ? 'Новая версия · ' + previous.name : 'Добавить файл'}</h2>
          <div className="pf-row">
            <a href="/artist.txt" download className="pf-btn">
              <Download />
              ТЗ для 3D-художника
            </a>
            <a href="/forma-table.glb" download className="pf-btn">
              <Box />
              Стол · пример GLB
            </a>
          </div>
          <p>
            Самодостаточный GLB 2.0 до 16 МиБ или PNG, JPEG, WebP до 10 МиБ. Для первого экрана подходит
            MP4 с H.264 до 30 МиБ и 60 секунд. Звук удаляется.
          </p>
          <details>
            <summary>Ограничения моделей и помощь</summary>
            <p>
              До 120 000 треугольников, 32 материалов, текстуры до 2048 × 2048. Исходник хранится
              отдельно. Браузер получает подготовленную геометрию, которую можно скопировать. Для OBJ,
              FBX и SKP нужен экспорт в GLB. Для подготовки по фото или чертежам закажите моделирование.
            </p>
          </details>
        </>
      )}
      {!only && (
        <label className="pf-field">
          <span>Файл с устройства</span>
          <input
            ref={input}
            type="file"
            accept=".glb,.png,.jpeg,.jpg,.webp,.mp4"
            disabled={loaded !== undefined || !enabled}
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>
      )}
      {!only && file && (
        <small>
          {file.name} · {mb(file.size)}
        </small>
      )}
      {only && file && loaded === undefined && (
        <div className="pf-row between">
          {only === 'image' && !problem && (
            <button onClick={() => crop(true)}>
              <Crop />
              Обрезать и изменить размер
            </button>
          )}
          <button
            onClick={() => {
              choose(undefined)
              onStage?.()
              fail('')
              accept(false)
              if (input.current) input.current.value = ''
            }}
          >
            <X />
            Убрать файл
          </button>
          {cropping && (
            <ImageCrop
              source={file}
              name={file.name}
              close={() => crop(false)}
              apply={(f) => {
                pick(f)
                crop(false)
              }}
            />
          )}
        </div>
      )}
      {only && problem && <Feedback error={problem} />}
      {(!only || (file && !problem)) && (
        <>
          <Check disabled={!enabled || loaded !== undefined} checked={rights} on={accept}>
            Подтверждаю права на использование и размещение этого файла.
          </Check>
          {loaded === undefined ? (
            <div className="pf-row">
              <button className="pf-primary" disabled={!file || !rights || !enabled} onClick={submit}>
                <FileUp />
                {error ? 'Повторить загрузку' : only ? 'Загрузить и применить' : 'Загрузить файл'}
              </button>
              {previous && <button onClick={cancel}>Отменить замену</button>}
            </div>
          ) : (
            <div className="pf-row" role="status">
              <progress value={loaded} max="100" />
              Загрузка {loaded}%<button onClick={() => request.current?.abort()}>Отменить</button>
            </div>
          )}
          <Feedback error={error} />
        </>
      )}
    </section>
  )
}

export function useAssets(path: string) {
  const q = useQuery<Asset[]>(path + '/assets')
  useEffect(() => {
    if (q.busy || !q.data?.some(pending)) return
    const timer = setTimeout(q.refresh, 1100)
    return () => clearTimeout(timer)
  }, [q.data, q.busy])
  return q
}
const replaceInDraft = (draft: Draft, id: string, next: string) => {
  const change = (x: string) => (x === id ? next : x)
  const p = draft.products.map((p) => ({
    ...p,
    asset: change(p.asset),
    photo: change(p.photo),
    variants: p.variants.map((v) => ({ ...v, asset: change(v.asset) })),
  }))
  const replaceBlocks = (rows: Draft['blocks']) =>
    rows.map((b) => ({
      ...b,
      media: change(b.media),
      poster: change(b.poster),
      parts:
        b.parts &&
        Object.fromEntries(
          Object.entries(b.parts).map(([key, v]) => [
            key,
            {
              ...v,
              image: v.image && change(v.image),
              icon: v.icon && { ...v.icon, file: v.icon.file && change(v.icon.file) },
            },
          ]),
        ),
      entries: b.entries.map((e) => ({ ...e, image: change(e.image) })),
    }))
  return {
    products: p,
    blocks: replaceBlocks(draft.blocks),
    widgets: draft.widgets?.map((w) => ({ ...w, blocks: replaceBlocks(w.blocks) })),
    headerIcon: draft.headerIcon && {
      ...draft.headerIcon,
      file: draft.headerIcon.file && change(draft.headerIcon.file),
    },
    logo: change(draft.logo),
    icon: change(draft.icon),
    cover: change(draft.cover),
  }
}
export function dependencies(d: Draft, id: string) {
  function blockRefs(rows: Draft['blocks'], area: string) {
    return rows.flatMap((b, i) => {
      const label = area + ' · ' + (i + 1) + ' · ' + (b.title || sectionLabels[b.kind])
      return [
        ...(b.media === id ? [label] : []),
        ...Object.values(b.parts || {}).flatMap((part) =>
          part.image === id ? [label + ' · фото'] : part.icon?.file === id ? [label + ' · иконка'] : [],
        ),
        ...(b.poster === id ? [label + ' · постер'] : []),
        ...b.entries.flatMap((e, n) => (e.image === id ? [label + ' · карточка ' + (n + 1)] : [])),
      ]
    })
  }
  return [
    ...[
      d.headerIcon?.file === id ? 'Иконка в шапке' : '',
      d.logo === id ? 'Логотип' : '',
      d.icon === id ? 'Иконка' : '',
      d.cover === id ? 'Обложка' : '',
    ].filter(Boolean),
    ...d.products
      .filter((p) => p.asset === id || p.photo === id || p.variants.some((v) => v.asset === id))
      .map((p) => 'Товар · ' + (p.name || p.sku)),
    ...blockRefs(d.blocks, 'Сайт'),
    ...(d.widgets || []).flatMap((w) => blockRefs(w.blocks, 'Виджет «' + w.name + '»')),
  ]
}
export function MediaLibrary({ w }: { w: Workplace }) {
  const q = useAssets(w.path)
  const [key, show] = useState(''),
    [previous, replace] = useState<Asset>(),
    [next, choose] = useState('')
  const [kind, pick] = useState(''),
    [search, find] = useState(''),
    [archived, archive] = useState(false)
  const [uploaded, mark] = useState('')
  const top = useRef<HTMLDivElement>(null)
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />
  const list = q.data.filter(
    (a) =>
      !!a.archived === archived &&
      (!kind || a.kind === kind) &&
      a.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const row = q.data.find((a) => a.id === key)
  const refs = row ? dependencies(w.draft, row.id) : []
  const can = w.data.access.upload
  const refresh = () => {
    q.refresh()
    w.refresh()
  }
  function action(a: Asset, action: string) {
    if (
      ['archive', 'cancel', 'discard', 'delete'].includes(action) &&
      !confirm(
        (
          {
            archive:
              'Убрать файл в архив? Ранее отправленные проекты и опубликованные версии сохранят доступ.',
            cancel: 'Отменить обработку?',
            discard: 'Удалить запись о неудачной загрузке и файл?',
            delete: 'Удалить «' + a.name + '» навсегда? Восстановить файл будет нельзя.',
          } as Record<string, string>
        )[action],
      )
    )
      return
    w.run(async () => {
      await w.flush()
      await api(w.path + '/assets/' + a.id, { action })
      show('')
      refresh()
    })
  }
  function create(a: Asset) {
    const p = starter('glb')
    p.name = a.name.replace(/\.glb$/i, '').slice(0, 120)
    p.sku = 'GLB-' + a.id.slice(0, 6).toUpperCase()
    p.asset = a.id
    w.edit({ products: [...w.draft.products, p] })
    w.go('catalog')
    history.replaceState({ product: p.id }, '')
  }
  const link = (a: Asset, part: string) => '/api/' + w.path + '/media/' + a.id + '/' + part
  return (
    <div ref={top} className="pf-stack">
      <Upload
        path={w.path}
        key={previous?.id}
        enabled={can}
        previous={previous}
        cancel={() => replace(undefined)}
        done={(id) => {
          replace(undefined)
          mark(id)
          pick('')
          find('')
          archive(false)
          refresh()
        }}
      />
      {!can && <p>Для добавления и замены файлов требуется активный доступ.</p>}
      <section className="pf-card pf-stack">
        <div className="pf-row between">
          <h2>Медиатека</h2>
          <button onClick={refresh}>
            <RefreshCw />
            Обновить
          </button>
        </div>
        <small>
          Занято {mb(q.data.reduce((sum, a) => sum + a.bytes, 0))} из {w.data.policy.storageMb} МиБ с
          учётом архива. До {w.data.policy.modelsPerDay} новых моделей в сутки.
        </small>
        <div className="pf-toolbar">
          <Field type="search" label="Поиск по файлам" value={search} on={find} />
          <Select label="Тип файла" value={kind} on={pick} options={{ '': 'Все', ...kinds }} />
          <Check checked={archived} on={archive}>
            Архив
          </Check>
        </div>
        {!list.length && (
          <p>
            {archived
              ? 'Подходящих файлов в архиве нет.'
              : 'Загрузите модель, видео или фотографию. Файл можно использовать сразу в нескольких разделах.'}
          </p>
        )}
        <div className="pf-library">
          {list.map((a) => {
            const ready = a.state === 'ready'
            const review = a.kind === 'glb' && !a.confirmed
            const openDetails = () => {
              show(a.id)
              choose('')
            }
            return (
              <article className="pf-stack" key={a.id} data-new={uploaded === a.id || undefined}>
                {ready ? (
                  <button
                    className="pf-tile"
                    aria-label={'Открыть файл ' + a.name}
                    onClick={openDetails}
                  >
                    <img loading="lazy" src={link(a, 'thumb')} alt="" />
                  </button>
                ) : (
                  <div className="pf-doc">
                    <Images />
                  </div>
                )}
                <div>
                  <b>{a.name}</b>
                  <small>
                    {date(a.created, w.draft.timezone)} · {mb(a.bytes)}
                  </small>
                  <small>
                    {a.id.slice(0, 6)}
                    {a.previous ? ' · версия после ' + a.previous.slice(0, 6) : ''}
                  </small>
                </div>
                <strong role="status">{ready && review ? 'Проверьте габариты' : stages[a.state]}</strong>
                {pending(a) && (
                  <>
                    <progress max="100" value={a.progress} aria-label="Обработка" />
                    <button onClick={() => action(a, 'cancel')}>Отменить обработку</button>
                  </>
                )}
                <Feedback error={a.error || ''} />
                {ready && (
                  <div className="pf-row">
                    {a.kind === 'glb' && !archived && (
                      <button className={review ? 'pf-primary' : ''} onClick={() => show('3d' + a.id)}>
                        {review ? 'Настроить модель' : 'Смотреть в 3D'}
                      </button>
                    )}
                    {a.kind === 'glb' && !review && !archived && can && (
                      <button onClick={() => create(a)}>
                        <Plus />
                        Создать товар
                      </button>
                    )}
                    <button className="pf-link" onClick={openDetails}>
                      Файл и связи
                    </button>
                  </div>
                )}
                {a.state === 'failed' && can && (
                  <button onClick={() => action(a, 'retry')}>Повторить обработку</button>
                )}
                {['failed', 'cancelled'].includes(a.state) && (
                  <button onClick={() => action(a, 'discard')}>Удалить запись</button>
                )}
              </article>
            )
          })}
        </div>
      </section>
      {q.data
        .filter((a) => key === '3d' + a.id)
        .map((a) => (
          <CalibrationDialog key={a.id} row={a} path={w.path} close={() => show('')} refresh={refresh} />
        ))}
      {row && (
        <Modal title={row.name} close={() => show('')}>
          <div className="pf-stack">
            {row.kind === 'video' ? (
              <video controls playsInline src={link(row, 'web')} poster={link(row, 'poster')} />
            ) : (
              <img className="pf-proof" src={link(row, 'poster')} alt={row.name} />
            )}
            <div className="pf-row">
              <a className="pf-btn" href={link(row, 'source')} download>
                <Download />
                Исходник
              </a>
              {!archived && can && (
                <button
                  onClick={() => {
                    show('')
                    replace(row)
                    top.current?.scrollIntoView()
                  }}
                >
                  Загрузить новую версию
                </button>
              )}
            </div>
            <h3>Связи в черновике</h3>
            {refs.length ? (
              <>
                <ul>
                  {refs.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                <Select
                  label="Заменить во всех связях"
                  value={next}
                  on={choose}
                  options={{
                    '': 'Выберите версию',
                    ...Object.fromEntries(
                      q.data
                        .filter(
                          (a) =>
                            a.id !== row.id &&
                            a.kind === row.kind &&
                            a.state === 'ready' &&
                            a.confirmed &&
                            !a.archived,
                        )
                        .map((a) => [a.id, a.name + ' · ' + a.id.slice(0, 6)]),
                    ),
                  }}
                />
                <button
                  disabled={!next || !can}
                  onClick={() => {
                    if (
                      confirm(
                        'Заменить в черновике? Проверьте материалы, размеры и связанные блоки перед публикацией.',
                      )
                    ) {
                      w.edit(replaceInDraft(w.draft, row.id, next))
                      show('')
                    }
                  }}
                >
                  Заменить в черновике
                </button>
              </>
            ) : (
              <p>В черновике нет привязок к файлу.</p>
            )}
            <small>Предыдущие публикации и заявки сохраняют свою версию на срок хранения.</small>
            <button
              disabled={!can || (!archived && refs.length > 0 && row.kind !== 'glb')}
              onClick={() => action(row, archived ? 'restore' : 'archive')}
            >
              <Archive />
              {archived ? 'Вернуть из архива' : 'В архив'}
            </button>
            {row.kind !== 'glb' && can && (
              <>
                <button
                  className="pf-danger"
                  disabled={!!refs.length}
                  onClick={() => action(row, 'delete')}
                >
                  <Trash2 />
                  Удалить навсегда
                </button>
                {refs.length > 0 && <small>Сначала уберите файл из всех мест в черновике.</small>}
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
