import { useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { Modal, Loading } from './common'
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
function Picker({ w, kind, value, on }: Props) {
  const q = useAssets(w.path)
  const [pending, watch] = useState('')
  const list = q.data?.filter((a) => !a.archived && a.kind === kind)
  if (!list) return <Loading error={q.error} retry={q.refresh} />
  const busy = list.find((a) => a.id === pending)
  return (
    <div className="pf-stack">
      <Upload
        path={w.path}
        only={kind}
        enabled={w.canUpload}
        cancel={() => {}}
        done={(id) => {
          watch(id)
          q.refresh()
        }}
      />
      {busy && (
        <div role="status">
          {busy.state === 'ready'
            ? 'Файл готов. Нажмите на него, чтобы добавить в блок.'
            : busy.error || 'Обрабатываем файл…'}
        </div>
      )}
      <div className="pf-assets-grid">
        {list
          .filter((a) => a.state === 'ready')
          .map((a) => (
            <button key={a.id} aria-pressed={value === a.id} onClick={() => on(a.id)}>
              <img loading="lazy" src={thumb(w, a.id)} alt="" />
              {a.name}
            </button>
          ))}
      </div>
    </div>
  )
}
export function SiteAsset(props: Props) {
  const { label, w, value, on } = props
  const [open, show] = useState(false)
  return (
    <div className="pf-row pf-asset">
      <button onClick={() => show(true)} aria-label={label}>
        {value ? <img src={thumb(w, value)} alt="" /> : <ImagePlus />}
        <span>
          {label}
          <small>{value ? 'Заменить' : 'Выбрать или загрузить'}</small>
        </span>
      </button>
      {value && (
        <button aria-label={'Убрать · ' + label} onClick={() => on('')}>
          <X />
        </button>
      )}
      {open && (
        <Modal title={label} close={() => show(false)}>
          <Picker
            {...props}
            on={(id) => {
              on(id)
              show(false)
            }}
          />
        </Modal>
      )}
    </div>
  )
}
