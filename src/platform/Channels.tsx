import { Blocks, Check, CodeXml, Link2, MousePointerClick, PanelsTopLeft, Store } from 'lucide-react'
import type { Launch } from './schema'
import './channels.css'

export const channels = {
  site: [PanelsTopLeft, 'Готовый сайт', 'Мне нужен сайт с каталогом и контактами'],
  widget: [Blocks, '3D-виджет', 'Покажу модель и расчёт на своём сайте'],
  button: [MousePointerClick, 'Кнопка', 'Добавлю «Изменить в 3D» в карточку товара'],
  iframe: [CodeXml, 'Редактор в iframe', 'Встрою весь конфигуратор в страницу'],
  link: [Link2, 'Ссылка и QR-код', 'Отправлю ссылку в чат или размещу в рекламе'],
  salon: [Store, 'В салоне', 'Открою модель на планшете или распечатаю QR-код'],
} as const
export const instructions: Record<Launch, string> = {
  site: 'Настройте готовые блоки в «Дизайне сайта». При публикации оставьте галочку «Публиковать сайт вместе с конфигуратором».',
  widget:
    'Выберите модель и блоки, разрешите адрес своего сайта и опубликуйте. Вставьте код на страницу один раз. После следующей публикации виджет обновится сам.',
  button:
    'Выберите товар. Вставьте ссылку в существующую кнопку или скопируйте готовый HTML для карточки. Покупатель откроет именно этот товар.',
  iframe:
    'Разрешите адрес своего сайта и опубликуйте. Вставьте код на отдельную страницу с местом для редактора. Покупатель сможет развернуть его во весь экран.',
  link: 'Выберите изделие или комнату. Скопируйте ссылку в сообщение или скачайте QR-код для печати.',
  salon:
    'Выберите выставочный образец. Поставьте QR-код рядом с ценником. На общем планшете закройте вкладку с прошлым проектом и нажмите «Открыть в салоне» для следующего покупателя.',
}
export function Channels({ value, on }: { value: Launch; on: (v: Launch) => void }) {
  return (
    <div className="pf-channels" role="group" aria-label="Способы подключения">
      {(Object.keys(channels) as Launch[]).map((key) => {
        const [Icon, title, description] = channels[key]
        return (
          <button
            type="button"
            className="pf-tile"
            aria-label={title}
            aria-pressed={value === key}
            key={key}
            onClick={() => on(key)}
          >
            <Icon />
            <strong>
              {title}
              {value === key && <Check aria-hidden />}
            </strong>
            <small>{description}</small>
          </button>
        )
      })}
    </div>
  )
}
