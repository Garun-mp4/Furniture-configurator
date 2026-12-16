import { useRef, useState, useEffect, useLayoutEffect, type DragEvent } from 'react'
import {
  ArrowLeft,
  Crop,
  Check,
  ImagePlus,
  Video,
  X,
  Trash2,
  Download,
  Archive,
  MoreHorizontal,
  ArchiveRestore,
  RefreshCw,
} from 'lucide-react'
import { Modal, Loading, Field, Feedback } from './common'
import { Upload, useAssets, mb, dependencies } from './Uploads'
import { ImageCrop } from './ImageCrop'
import { api, message } from './api'
import type { Asset } from './Media'
import type { Designer } from './Site'
import { interiors, interiorUrl } from './schema'

type Props = {
  w: Designer
  label: string
  kind: 'image' | 'video'
  templates?: boolean
  value: string
  on: (value: string) => void
}

function mediaUrl(w: Designer, id: string, part = 'thumb') {
  return interiorUrl(id) || '/api/' + w.path + '/media/' + id + '/' + part
}
type Command = 'archive' | 'restore' | 'delete'
function FileView({
  row,
  w,
  value,
  on,
  remove,
  back,
  action,
  crop,
  working,
}: Pick<Props, 'w' | 'value' | 'on'> & {
  row: Asset
  remove?: () => void
  back: () => void
  action: (op: Command) => void
  crop: (file: File) => void
  working: boolean
}) {
  const [cropping, edit] = useState(false)
  const [deleting, confirm] = useState(false)
  const refs = dependencies(w.libraryDraft || w.draft, row.id)
  const current = value === row.id
  const canEdit = w.canUpload !== false
  const manage = canEdit && !!w.flush
  const { width, height, duration } = row.meta as unknown as {
    width: number
    height: number
    duration?: number
  }
  return (
    <>
      <div className="pf-row between">
        <button className="pf-link" onClick={back} disabled={working}>
          <ArrowLeft />К файлам
        </button>
        {current && (
          <small>
            <Check /> В макете
          </small>
        )}
      </div>
      <div
        className="pf-file-preview"
        style={{ aspectRatio: width && height ? width / height : undefined }}
      >
        {row.kind === 'video' ? (
          <video
            playsInline
            controls
            preload="metadata"
            src={mediaUrl(w, row.id, 'web')}
            poster={mediaUrl(w, row.id, 'poster')}
          />
        ) : (
          <img src={mediaUrl(w, row.id, 'web')} alt={row.name} />
        )}
      </div>
      <div>
        <b>{row.name}</b>
        <small>
          {width} × {height} пикс. {duration ? ' · ' + duration.toFixed(1) + ' с' : ''} · В хранилище{' '}
          {mb(row.bytes)}
        </small>
      </div>
      {deleting ? (
        <div className="pf-delete-file" role="alert">
          <strong>Удалить файл навсегда?</strong>
          <p>Оригинал и все его размеры исчезнут из библиотеки компании. Отменить удаление нельзя.</p>
          <div className="pf-row">
            <button disabled={working} onClick={() => confirm(false)}>
              Отмена
            </button>
            <button
              className="pf-danger"
              disabled={working || !!refs.length}
              onClick={() => {
                confirm(false)
                action('delete')
              }}
            >
              <Trash2 />
              Удалить навсегда
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="pf-row pf-file-actions">
            {row.archived ? (
              <button
                className="pf-primary"
                disabled={working || !manage}
                onClick={() => action('restore')}
              >
                <ArchiveRestore />
                Вернуть в библиотеку
              </button>
            ) : (
              <>
                {current && remove ? (
                  <button disabled={working} onClick={remove}>
                    <X />
                    Убрать из макета
                  </button>
                ) : (
                  <button className="pf-primary" disabled={working} onClick={() => on(row.id)}>
                    <Check />
                    Использовать
                  </button>
                )}
                {row.kind === 'image' && canEdit && (
                  <button disabled={working} onClick={() => edit(true)}>
                    <Crop />
                    Обрезать и изменить размер
                  </button>
                )}
              </>
            )}
            {w.flush && (
              <a className="pf-btn" href={mediaUrl(w, row.id, 'source')} download>
                <Download />
                Исходник
              </a>
            )}
          </div>
          {refs.length > 0 && (
            <div className="pf-usage">
              <b>В черновике · {refs.length}</b>
              <ul>
                {refs.map((ref, i) => (
                  <li key={i}>{ref}</li>
                ))}
              </ul>
              <small>
                Чтобы удалить файл, сначала уберите его из{' '}
                {refs.length === 1 ? 'этого места' : 'всех этих мест'}.
              </small>
            </div>
          )}
          {manage && (
            <div className="pf-row pf-file-actions">
              {!row.archived && (
                <button disabled={working || !!refs.length} onClick={() => action('archive')}>
                  <Archive />В архив
                </button>
              )}
              <button
                className="pf-danger"
                disabled={working || !!refs.length}
                onClick={() => confirm(true)}
              >
                <Trash2 />
                Удалить из библиотеки
              </button>
            </div>
          )}
        </>
      )}
      {cropping && (
        <ImageCrop
          name={row.name}
          source={mediaUrl(w, row.id, w.flush ? 'source' : 'web')}
          close={() => edit(false)}
          apply={crop}
        />
      )}
    </>
  )
}

export function AssetDialog({
  w,
  kind,
  templates,
  label,
  value,
  on,
  close,
  file,
  remove,
}: Props & { close: () => void; file?: File; remove?: () => void }) {
  const q = useAssets(w.path)
  const content = useRef<HTMLDivElement>(null)
  const [pending, watch] = useState('')
  const [search, find] = useState('')
  const [selected, open] = useState('')
  const [archived, archive] = useState(false)
  const [problem, fail] = useState('')
  const [note, notice] = useState('')
  const [working, wait] = useState(false)
  const [incoming, stage] = useState(file)
  const [uploading, transfer] = useState(false)
  const list = q.data?.filter((a) => a.kind === kind)
  const row = list?.find((a) => a.id === selected)
  const busy = list?.find((a) => a.id === pending)
  const error = busy && ['failed', 'cancelled'].includes(busy.state)
  const processing = !!pending && !error
  const ready = list?.filter((a) => !!a.archived === archived && a.state === 'ready') || []
  const matches = ready
    .filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(b.id === value) - Number(a.id === value))
  useLayoutEffect(() => {
    content.current?.closest('dialog')?.scrollTo(0, 0)
  }, [selected, archived])
  useEffect(() => {
    if (busy?.state === 'ready') on(busy.id)
  }, [busy?.state, busy?.id])
  function show(id: string) {
    open(id)
    fail('')
    notice('')
  }
  async function action(command: Command) {
    if (working || !row || !w.flush) return
    wait(true)
    fail('')
    try {
      await w.flush()
      await api(w.path + '/assets/' + row.id, { action: command })
      if (command !== 'restore') w.forgetAsset?.(row.id)
      show('')
      notice(
        command === 'delete'
          ? 'Файл удалён.'
          : command === 'archive'
            ? 'Файл в архиве. Его можно вернуть в библиотеку.'
            : 'Файл снова в библиотеке.',
      )
      archive(false)
      find('')
      q.refresh()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title={row ? (kind === 'image' ? 'Изображение' : 'Видео') : label}
      close={() => {
        if (!working && (!uploading || confirm('Прервать загрузку файла?'))) close()
      }}
    >
      <div
        className="pf-picker pf-stack"
        key={selected || (archived ? 'archive' : 'list')}
        ref={content}
      >
        {row ? (
          <FileView
            w={w}
            row={row}
            value={value}
            on={on}
            remove={remove}
            back={() => show('')}
            action={action}
            working={working}
            crop={(f) => {
              stage(f)
              show('')
              notice('Сохраните копию, чтобы использовать её в макете. Исходник останется в библиотеке.')
            }}
          />
        ) : (
          <>
            {note && (
              <div role="status" className="pf-asset-note">
                {note}
              </div>
            )}
            {processing ? (
              <div role="status" className="pf-processing">
                <progress /> Обрабатываем файл. Когда он будет готов, он появится в макете.
                <button
                  onClick={() => {
                    watch('')
                    notice('Файл останется в библиотеке после обработки.')
                  }}
                >
                  Не добавлять в макет
                </button>
              </div>
            ) : (
              !archived &&
              (w.canUpload !== false ? (
                <Upload
                  path={w.path}
                  only={kind}
                  initialFile={incoming}
                  onStage={(file) => {
                    stage(file)
                    notice('')
                    watch('')
                  }}
                  onBusy={transfer}
                  cancel={() => {}}
                  done={(id) => {
                    stage(undefined)
                    watch(id)
                    notice('')
                    q.refresh()
                  }}
                />
              ) : (
                <p>Загрузка недоступна. Выберите готовый файл из библиотеки.</p>
              ))
            )}
            {error && (
              <small className="pf-red" role="alert">
                {busy.error || 'Не удалось обработать файл. Выберите другой.'}
              </small>
            )}
            {templates && kind === 'image' && !archived && !processing && !incoming && (
              <details open={!!interiorUrl(value)}>
                <summary>Фото из макетов</summary>
                <div className="pf-assets-grid">
                  {Object.entries(interiors).map(([id, name]) => (
                    <button
                      key={id}
                      className="pf-tile"
                      aria-pressed={value === id}
                      disabled={uploading}
                      onClick={() => on(id)}
                    >
                      <img loading="lazy" src={interiorUrl(id)} alt="" />
                      {value === id && <Check />}
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                {interiorUrl(value) && remove && (
                  <button
                    disabled={uploading}
                    onClick={() => {
                      remove()
                      close()
                    }}
                  >
                    <X /> Убрать из макета
                  </button>
                )}
              </details>
            )}
            {!list ? (
              <Loading view="images" error={q.error} retry={q.refresh} />
            ) : (
              <>
                <div className="pf-row between pf-picker-tools">
                  <b>
                    {archived ? 'Архив' : 'Библиотека'} · {ready.length}
                  </b>
                  <div className="pf-row">
                    {w.flush && (
                      <button
                        disabled={processing || uploading}
                        onClick={() => {
                          archive(!archived)
                          notice('')
                          find('')
                        }}
                      >
                        {archived ? <ArrowLeft /> : <Archive />}
                        {archived ? 'К файлам' : 'Архив'}
                      </button>
                    )}
                    <button
                      aria-label="Обновить библиотеку"
                      title="Обновить библиотеку"
                      disabled={q.busy}
                      onClick={q.refresh}
                    >
                      <RefreshCw />
                    </button>
                  </div>
                </div>
                {(ready.length > 3 || !!search) && (
                  <Field type="search" label="Поиск по имени файла" value={search} on={find} />
                )}
                {!!matches.length && (
                  <div className="pf-assets-grid">
                    {matches.map((a) => (
                      <button
                        key={a.id}
                        className="pf-tile"
                        aria-pressed={value === a.id}
                        disabled={processing || q.busy || uploading}
                        onClick={() => show(a.id)}
                      >
                        <img loading="lazy" src={mediaUrl(w, a.id)} alt="" />
                        {value === a.id && <Check />}
                        <span title={a.name}>{a.name}</span>
                        <MoreHorizontal />
                      </button>
                    ))}
                  </div>
                )}
                {!matches.length && (
                  <small>
                    {search
                      ? 'По этому запросу ничего не нашлось.'
                      : archived
                        ? 'В архиве пока нет файлов этого типа.'
                        : kind === 'image'
                          ? 'Здесь появятся изображения вашей компании.'
                          : 'Здесь появятся видео вашей компании.'}
                  </small>
                )}
              </>
            )}
          </>
        )}
        <Feedback error={problem} />
      </div>
    </Modal>
  )
}

export function SiteAsset(props: Props) {
  const { label, w, value, on, kind } = props
  const [open, show] = useState<{ file?: File }>()
  const [drag, highlight] = useState(false)
  function drop(e: DragEvent) {
    e.preventDefault()
    highlight(false)
    if (e.dataTransfer.files[0]) show({ file: e.dataTransfer.files[0] })
  }
  return (
    <div
      className="pf-row pf-asset"
      data-drag={drag}
      onDragOver={(e) => {
        e.preventDefault()
        highlight(true)
      }}
      onDragLeave={() => highlight(false)}
      onDrop={drop}
    >
      <button onClick={() => show({})} aria-label={label} aria-haspopup="dialog">
        {value ? <img src={mediaUrl(w, value)} alt="" /> : kind === 'video' ? <Video /> : <ImagePlus />}
        <span>
          {label}
          <small>
            {interiorUrl(value)
              ? 'Фото из макета · заменить'
              : value
                ? kind === 'video'
                  ? 'Посмотреть или заменить'
                  : 'Заменить или изменить'
                : w.canUpload === false
                  ? 'Выбрать в библиотеке'
                  : 'Выбрать или перетащить'}
          </small>
        </span>
      </button>
      {value && (
        <button aria-label={'Убрать · ' + label} title="Убрать из макета" onClick={() => on('')}>
          <X />
        </button>
      )}
      {open && (
        <AssetDialog
          {...props}
          file={open.file}
          remove={() => on('')}
          close={() => show(undefined)}
          on={(id) => {
            on(id)
            show(undefined)
          }}
        />
      )}
    </div>
  )
}

export function VideoPoster({
  w,
  video,
  value,
  on,
}: {
  w: Designer
  video: string
  value: string
  on: (poster: string) => void
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [open, show] = useState(false)
  const [frame, setFrame] = useState<File>()
  const [error, fail] = useState('')
  const [ready, allow] = useState(false)
  function close() {
    setFrame(undefined)
    allow(false)
    show(false)
    fail('')
  }
  function capture() {
    const el = player.current!
    if (!el.videoWidth || el.seeking) return fail('Дождитесь загрузки выбранного кадра.')
    el.pause()
    const canvas = document.createElement('canvas')
    canvas.width = el.videoWidth
    canvas.height = el.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return fail('Попробуйте выбрать другой кадр.')
    ctx.drawImage(el, 0, 0)
    canvas.toBlob(
      (blob) => {
        if (!player.current) return
        if (!blob) return fail('Кадр не сохранился. Попробуйте ещё раз.')
        setFrame(
          new File(
            [blob],
            'poster-' + video.slice(0, 6) + '-' + Math.round(el.currentTime * 1000) + '.jpg',
            { type: blob.type },
          ),
        )
      },
      'image/jpeg',
      0.92,
    )
  }
  return (
    <>
      <button onClick={() => show(true)}>
        <Video />
        Выбрать кадр из видео
      </button>
      {open && (
        <Modal title="Кадр для постера" close={close}>
          <div className="pf-picker pf-stack">
            <p>
              Остановите видео в нужный момент. Этот кадр увидят покупатели до начала воспроизведения.
            </p>
            <video
              ref={player}
              src={mediaUrl(w, video, 'web')}
              playsInline
              muted
              controls
              preload="auto"
              style={{ width: '100%', maxHeight: '44svh' }}
              onLoadedData={() => allow(true)}
              onError={() => fail('Не удалось открыть ролик. Проверьте файл в библиотеке.')}
            />
            <button disabled={!ready} className="pf-primary" onClick={capture}>
              Взять этот кадр
            </button>
            <Feedback error={error} />
            {frame && (
              <AssetDialog
                w={w}
                kind="image"
                value={value}
                label="Постер из видео"
                file={frame}
                close={() => setFrame(undefined)}
                on={(id) => {
                  on(id)
                  close()
                }}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
