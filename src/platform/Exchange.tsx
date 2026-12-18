import { useState } from 'react'
import { download } from '../core/storage'
import { comparison, template } from './catalogCsv'
import { api, type Workplace } from './api'
export function Exchange({ w }: { w: Workplace }) {
  const [result, show] = useState<ReturnType<typeof comparison> & { source: string }>()
  const [undo, setUndo] = useState<{ before: typeof w.draft.products; after: string }>()
  return (
    <details>
      <summary>Импорт каталога CSV</summary>
      <p>
        Файл UTF-8 по образцу, без кавычек и разделителей в названиях. Артикул обновляет только ту же
        конструкцию. Единицы mm или cm, толщина в мм, базовая цена в рублях. Доплаты и ограничения
        сохраняются. Новые позиции остаются черновиками.
      </p>
      <button onClick={() => download('catalog.csv', '\uFEFF' + template, 'text/csv')}>
        Скачать образец CSV
      </button>
      <label className="pf-field">
        Сверить файл
        <input
          type="file"
          accept=".csv"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            show(undefined)
            if (file)
              w.run(async () => {
                if (file.size > 500000) throw Error('Максимальный размер файла 500 КБ')
                const media = await api<{ id: string; kind: string; state: string; archived: number }[]>(
                  w.path + '/assets',
                )
                const photos = media
                  .filter((m) => m.kind === 'image' && m.state === 'ready' && !m.archived)
                  .map((m) => m.id)
                show({
                  ...comparison(await file.text(), w.draft.products, photos),
                  source: JSON.stringify(w.draft.products),
                })
              })
          }}
        />
      </label>
      {result && (
        <div className="pf-stack">
          {result.errors.map((e) => (
            <p key={e} role="alert">
              {e}
            </p>
          ))}
          {result.changes.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {!result.changes.length && !result.errors.length && <p>Изменений нет</p>}
          {result.source !== JSON.stringify(w.draft.products) && (
            <p>Черновик изменился. Выберите файл заново.</p>
          )}
          <button
            disabled={
              w.busy ||
              !!result.errors.length ||
              !result.changes.length ||
              result.source !== JSON.stringify(w.draft.products)
            }
            onClick={() => {
              setUndo({ before: w.draft.products, after: JSON.stringify(result.products) })
              w.edit({ products: result.products })
              show(undefined)
            }}
          >
            Применить к черновику
          </button>
          <button onClick={() => show(undefined)}>Отменить импорт</button>
        </div>
      )}
      {undo && undo.after === JSON.stringify(w.draft.products) && (
        <button
          onClick={() => {
            w.edit({ products: undo.before })
            setUndo(undefined)
          }}
        >
          Откатить импорт
        </button>
      )}
    </details>
  )
}
