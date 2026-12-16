import { useState, useEffect, type DragEvent } from 'react'
import { Check, ImagePlus, Video, X } from 'lucide-react'
import { Modal, Loading, Field } from './common'
import { Upload, useAssets } from './Uploads'
import type { Designer } from './Site'

type Props = {
  w: Designer
  label: string
  kind: 'image' | 'video'
  value: string
  on: (value: string) => void
}
function thumb(w: Designer, id: string) {
  return '/api/' + w.path + '/media/' + id + '/thumb'
}
export function AssetDialog({
  w,
  kind,
  label,
  value,
  on,
  close,
  file,
}: Props & { close: () => void; file?: File }) {
  const q = useAssets(w.path)
  const [pending, watch] = useState('')
  const [search, find] = useState('')
  const list = q.data?.filter((a) => !a.archived && a.kind === kind)
  const busy = list?.find((a) => a.id === pending)
  const error = busy && ['failed', 'cancelled'].includes(busy.state)
  const ready = list?.filter((a) => a.state === 'ready') || []
  const matches = ready.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()))
  useEffect(() => {
    if (busy?.state === 'ready') on(busy.id)
  }, [busy?.state, busy?.id])
  return (
    <Modal title={label} close={close}>
      <div className="pf-picker pf-stack">
        {pending && !error ? (
          <div role="status" className="pf-processing">
            <progress /> Обрабатываем файл. Когда он будет готов, он появится в макете.
          </div>
        ) : w.canUpload !== false ? (
          <Upload
            path={w.path}
            only={kind}
            initialFile={file}
            cancel={() => {}}
            done={(id) => {
              watch(id)
              q.refresh()
            }}
          />
        ) : (
          <p>Загрузка недоступна. Выберите готовый файл из библиотеки.</p>
        )}
        {error && (
          <small className="pf-red" role="alert">
            {busy.error || 'Не удалось обработать файл. Выберите другой.'}
          </small>
        )}
        {!list ? (
          <Loading error={q.error} retry={q.refresh} />
        ) : (
          <>
            <div className="pf-row between">
              <b>Библиотека · {ready.length}</b>
              {ready.length > 3 && (
                <Field type="search" label="Поиск по имени файла" value={search} on={find} />
              )}
            </div>
            <div className="pf-assets-grid">
              {matches.map((a) => (
                <button
                  key={a.id}
                  aria-pressed={value === a.id}
                  disabled={!!pending && !error}
                  onClick={() => on(a.id)}
                >
                  <img loading="lazy" src={thumb(w, a.id)} alt="" />
                  {value === a.id && <Check />}
                  <span title={a.name}>{a.name}</span>
                </button>
              ))}
            </div>
            {!matches.length && (
              <small>
                {ready.length
                  ? 'По этому запросу ничего не нашлось.'
                  : kind === 'image'
                    ? 'Здесь появятся изображения вашей компании.'
                    : 'Здесь появятся видео вашей компании.'}
              </small>
            )}
          </>
        )}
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
        {value ? <img src={thumb(w, value)} alt="" /> : kind === 'video' ? <Video /> : <ImagePlus />}
        <span>
          {label}
          <small>
            {value
              ? 'Заменить'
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
