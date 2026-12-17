import { Tour } from './Tour'
import { useEffect, useRef, useState } from 'react'
import { X, Trash2, Download } from 'lucide-react'
import { cost, summary, total } from '../core/price'
import { commerce } from '../core/commerce'
import { catalog, demo } from '../core/catalog'
import { emptyRoom, fmt, rub } from '../core/model'
import { startGuide } from './Guide'
import { Save } from './Save'
import { download, list, load, remove } from '../core/storage'
import { get, replace, set, useStore } from '../core/store'
const close = () => set({ dialog: '' })
function Estimate({ children }: { children?: React.ReactNode }) {
  const p = useStore((s) => s.p)
  if (commerce)
    return (
      <>
        <Tour name={p.name} />
        {children}
        {commerce.checkout(p)}
        {!commerce.readonly && (
          <button className="wide" onClick={() => set({ dialog: 'Сохранить' })}>
            Сохранить проект
          </button>
        )}
        <button className="wide" onClick={() => download(p.name + ' — смета.txt', summary(p))}>
          <Download />
          Скачать сводку
        </button>
      </>
    )
  return (
    <>
      {children}
      {p.items.map((o) => (
        <details key={o.id}>
          <summary>
            {catalog[o.sku].name} · {rub(cost(o).total)}
          </summary>
          <small>
            {[o.w, o.h, o.d].map(fmt).join(' × ')} мм · {cost(o).square.toFixed(2)} м²
          </small>
          {cost(o).lines.map((l) => (
            <div className="row" key={l.name}>
              {l.name}
              <strong>{rub(l.value)}</strong>
            </div>
          ))}
        </details>
      ))}
      <h3 className="row">
        Итого <b>{rub(total(p))}</b>
      </h3>
      <p>
        Предварительный расчёт по демонстрационным тарифам. Конструкция и стоимость требуют проверки у
        производителя.
      </p>
      <button
        className="wide primary"
        disabled={!!get().sketch}
        onClick={() => set({ dialog: 'Сохранить' })}
      >
        Сохранить проект
      </button>
      <button className="wide" onClick={() => download(p.name + ' — смета.txt', summary(p))}>
        <Download />
        Скачать сводку
      </button>
    </>
  )
}
function Help() {
  const mobile = useStore((s) => s.mobile)
  return (
    <>
      <p>
        Плюс на карточке сразу добавляет мебель. Нажмите на модель, чтобы примерить её и выбрать отделку.
        {!mobile && ' Можно также перетащить карточку прямо на план или в 3D.'}
      </p>
      {mobile && (
        <p>
          Коснитесь предмета и нажмите «Настроить». Чтобы изменить размер панели, потяните за серую
          полоску. Касание полоски переключает размеры. В меню «Ещё» есть точное положение, копирование и
          удаление.
        </p>
      )}
      <p>
        {mobile
          ? 'Одним пальцем поворачивайте вид в 3D. Двумя пальцами сдвигайте и масштабируйте комнату.'
          : 'Тяните за свободное место левой кнопкой мыши, чтобы повернуть вид в 3D. Правой кнопкой сдвигайте камеру, колесом меняйте масштаб.'}
      </p>
      <p>
        Выберите предмет, чтобы изменить размеры и отделку. Для точного размещения укажите угол и отступы
        от стен в настройках изделия.
      </p>
      <h3>Горячие клавиши</h3>
      <p>
        Ctrl + Z / Ctrl + Y — отменить и повторить
        <br />
        Ctrl + D — создать копию
        <br />
        Delete — удалить предмет
        <br />
        F — фокус на предмете
        <br />
        R — повернуть на 90°
        <br />
        Alt — временно отключить привязку
        <br />
        Ctrl + S — сохранить проект
        <br />
        Esc — закрыть
      </p>
      <button className="wide primary" onClick={startGuide}>
        Пройти обучение
      </button>
    </>
  )
}
function Saved() {
  const [keys, update] = useState(() => {
    try {
      return list()
    } catch {
      return []
    }
  })
  return (
    <>
      {!keys.length && <p>Сохранённых копий пока нет.</p>}
      {keys.map((k) => {
        let p
        try {
          p = load(k)
        } catch {
          p = undefined
        }
        const project = p
        return (
          <div key={k} className="row">
            <button disabled={!project} onClick={() => project && replace(project)}>
              {p?.name || 'Не удалось прочитать'}
              <small>
                {k.startsWith('d') ? 'Черновик · ' : ''}
                {new Date(+k.slice(1)).toLocaleString('ru-RU')}
              </small>
            </button>
            <button
              title="Удалить копию"
              onClick={() => {
                if (confirm('Удалить эту сохранённую копию?')) {
                  remove(k)
                  update(list())
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
        )
      })}
      <button className="wide" onClick={() => set({ dialog: 'Сохранить' })}>
        Сохранить текущий проект
      </button>
    </>
  )
}
export function Dialogs() {
  const dialog = useStore((s) => s.dialog),
    ref = useRef<HTMLDialogElement>(null)
  const notice = useStore((s) => !!s.preview) && (
    <p>
      Модель на примерке не включена в проект и смету. Чтобы учесть её, сначала добавьте её в комнату.
    </p>
  )
  useEffect(() => {
    if (dialog) ref.current?.showModal()
    else ref.current?.close()
  }, [dialog])
  return (
    <dialog
      ref={ref}
      aria-label={dialog === 'Сохранить' ? 'Сохранить проект' : dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <article>
        <h2>
          <span>{dialog === 'Сохранить' ? 'Сохранить проект' : dialog}</span>
          <button title="Закрыть" onClick={close}>
            <X />
          </button>
        </h2>
        {dialog === 'Смета' ? (
          <Estimate>{notice}</Estimate>
        ) : dialog === 'Управление' ? (
          <Help />
        ) : dialog === 'Сохранить' ? (
          <Save>{notice}</Save>
        ) : dialog === 'Проекты' ? (
          <Saved />
        ) : dialog ? (
          <>
            <p>
              {dialog === 'Очистка'
                ? 'Убрать все предметы мебели?'
                : 'Заменить текущий проект? Изменение можно отменить.'}
            </p>
            <div className="pair">
              <button className="wide" onClick={close}>
                Отмена
              </button>
              <button
                className="wide primary"
                onClick={() => {
                  if (dialog === 'Очистка')
                    replace({ ...get().p, room: { ...get().p.room, rug: false }, items: [] })
                  else if (dialog === 'Демонстрация') replace(demo(), true)
                  else replace({ version: 2, name: 'Новый проект', items: [], room: emptyRoom() })
                }}
              >
                Продолжить
              </button>
            </div>
          </>
        ) : null}
      </article>
    </dialog>
  )
}
