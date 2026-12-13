import { useEffect, useRef, useState } from 'react'
import { X, Trash2, Download } from 'lucide-react'
import { cost, summary, total } from '../core/price'
import { catalog, demo } from '../core/catalog'
import { emptyRoom, fmt, rub } from '../core/model'
import { Save } from './Save'
import { download, list, load, remove } from '../core/storage'
import { get, replace, set, useStore, view } from '../core/store'
const close = () => set({ dialog: '' })
function Estimate() {
  const p = useStore((s) => s.p)
  return (
    <>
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
function Tutorial() {
  const [step, go] = useState(0)
  const pages = [
    [
      'Осмотрите комнату',
      'Потяните за свободное место для вращения. Колесо или щипок меняет масштаб. Для сдвига используйте правую кнопку или два пальца.',
      'Показать план',
    ],
    [
      'Задайте форму комнаты',
      'В разделе «Комната» выберите «Форма комнаты». Попробуйте шаблон или нарисуйте контур. На плане тяните за угол или стену, нажимайте на размеры для точного ввода. Препятствия учитываются при расстановке мебели.',
      'Выбрать форму',
    ],
    [
      'Расставьте мебель',
      'Нажмите на карточку, чтобы добавить предмет. Тяните его по плану. На телефоне в 3D выберите инструмент со стрелками. Удерживайте Alt для отключения привязки.',
      'Открыть каталог',
    ],
    [
      'Настройте предмет',
      'Коснитесь предмета, затем выберите «Настроить наполнение». В открытом шкафу нажмите на секцию. «Расположение» в настройках изделия позволяет ввести отступы от стен и угол.',
      'Вернуться к работе',
    ],
  ]
  return (
    <>
      <small>
        Шаг {step + 1} из {pages.length}
      </small>
      <h3>{pages[step][0]}</h3>
      <p>{pages[step][1]}</p>
      <small>
        Ctrl + Z / Ctrl + Y — отмена и повтор
        <br />
        Ctrl + D — копия · Delete — удалить
        <br />F — фокус · R — поворот на 90° · Esc — закрыть
        <br />
        Ctrl + S — сохранить
      </small>
      <button
        className="wide primary"
        onClick={() => {
          if (step === 0) view('plan')
          if (step === 1)
            set({ panel: 'Комната', detail: 3, id: '', preview: '', sheet: true, compact: false })
          if (step === 2) set({ panel: 'Мебель', sheet: false })
          if (step === 3) {
            view('3d')
            close()
          } else go(step + 1)
        }}
      >
        {pages[step][2]}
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
  useEffect(() => {
    if (dialog) ref.current?.showModal()
    else ref.current?.close()
  }, [dialog])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <article>
        <h2>
          {dialog === 'Сохранить' ? 'Сохранить проект' : dialog}
          <button title="Закрыть" onClick={close}>
            <X />
          </button>
        </h2>
        {dialog === 'Смета' ? (
          <Estimate />
        ) : dialog === 'Управление' ? (
          <Tutorial />
        ) : dialog === 'Сохранить' ? (
          <Save />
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
