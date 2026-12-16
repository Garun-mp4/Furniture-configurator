import { useState } from 'react'
import { ImagePlus, RotateCcw } from 'lucide-react'
import { collections } from '../landing/Sections'
import { GraphicImage, symbols } from '../landing/BlockContent'
import { Modal, Field, Text, Select } from './common'
import { SiteAsset, AssetDialog } from './SiteAsset'
import type { Designer } from './Site'
import { changePart, type Block, type Graphic } from './schema'

export function IconField({
  w,
  b,
  slot = 'primary',
  label = 'Иконка кнопки',
}: {
  w: Designer
  b?: Block
  slot?: string
  label?: string
}) {
  const icon = b ? b.parts?.[slot]?.icon : w.draft.headerIcon
  return (
    <button className="pf-edit-icon" onClick={() => w.editIcon?.(b?.id || 'brand', slot)}>
      {icon?.file ? (
        <img src={'/api/' + w.path + '/media/' + icon.file + '/thumb'} alt="" />
      ) : (
        <ImagePlus />
      )}
      {label}
      <small>{icon?.hidden ? 'Скрыта' : icon?.size ? icon.size + ' px' : 'Настроить'}</small>
    </button>
  )
}

const names = {
  box: 'Куб',
  plus: 'Плюс',
  arrow: 'Стрелка',
  next: 'Вперёд',
  door: 'Дверь',
  layout: 'Макет',
  phone: 'Телефон',
  chat: 'Чат',
  image: 'Фото',
  check: 'Галочка',
}
export function IconDialog({
  w,
  b,
  slot,
  file,
  close,
  apply,
}: {
  w: Designer
  b?: Block
  slot: string
  file?: File
  close: () => void
  apply: (v?: Graphic) => void
}) {
  const initial = b ? b.parts?.[slot]?.icon : w.draft.headerIcon
  const [value, set] = useState<Graphic>(initial || {})
  const [upload, open] = useState<{ file?: File } | undefined>(file ? { file } : undefined)
  const size = value.size || 22
  const fallback = slot.startsWith('group')
    ? 'plus'
    : slot === 'catalog' || b?.kind === 'faq' || (b?.showcase && b.kind === 'catalog')
      ? 'next'
      : slot === 'tour'
        ? 'layout'
        : slot === 'doors'
          ? 'door'
          : b?.kind === 'hero' || (b?.kind === 'try' && !b.showcase)
            ? 'box'
            : 'arrow'
  const symbol = value.symbol || fallback
  const label = b
    ? slot.startsWith('group')
      ? b.parts?.[slot]?.label || collections[Number(slot.slice(5))]?.title
      : slot === 'second'
        ? b.second?.label
        : slot === 'primary'
          ? b.button
          : b.parts?.[slot]?.label
    : w.draft.cta
  return (
    <Modal title="Иконка кнопки" close={close}>
      <div className="pf-stack pf-icon-dialog">
        <div className="pf-icon-sample">
          <span style={{ background: w.draft.accent }}>
            <GraphicImage
              media={(id) => '/api/' + w.path + '/media/' + id + '/web'}
              value={{ ...value, symbol, size, hidden: false }}
              field="preview"
            />
            {label || 'Пример кнопки'}
          </span>
        </div>
        <div className="pf-symbols">
          {(Object.keys(symbols) as (keyof typeof symbols)[]).map((key) => {
            const Icon = symbols[key]
            return (
              <button
                key={key}
                aria-label={names[key]}
                title={names[key]}
                aria-pressed={!value.file && symbol === key}
                onClick={() => set({ symbol: key, size })}
              >
                <Icon />
              </button>
            )
          })}
        </div>
        <label>
          Размер на сайте · {size} px
          <input
            aria-label="Размер иконки"
            type="range"
            min="12"
            max="56"
            step="1"
            value={size}
            onChange={(e) => set({ ...value, size: +e.currentTarget.value })}
          />
        </label>
        <button onClick={() => open({})}>
          <ImagePlus />
          {value.file ? 'Заменить или обрезать' : 'Загрузить или выбрать из библиотеки'}
        </button>
        <small>
          Подойдёт PNG или WebP с прозрачным фоном. Перед загрузкой можно обрезать картинку и увеличить
          нужный фрагмент.
        </small>
        <div className="pf-row between">
          <button className="pf-link" onClick={() => apply(undefined)}>
            <RotateCcw />
            По умолчанию
          </button>
          <button onClick={() => apply({ hidden: true })}>Без иконки</button>
          <button
            className="pf-primary"
            onClick={() => apply(value.file ? { file: value.file, size } : { symbol, size })}
          >
            Применить
          </button>
        </div>
        {upload && (
          <AssetDialog
            w={w}
            kind="image"
            value={value.file || ''}
            label="Изображение иконки"
            file={upload.file}
            close={() => open(undefined)}
            on={(file) => {
              set({ ...value, file })
              open(undefined)
            }}
          />
        )}
      </div>
    </Modal>
  )
}

export type Settings = { w: Designer; b: Block; patch: (data: Partial<Block>) => void }
export function CardSettings({ w, b, patch }: Settings) {
  const groups = b.showcase
  const choices = groups
    ? collections.map((c, i) => ({ key: 'group' + i, title: c.title, description: '' }))
    : w.draft.products
        .filter((p) => p.status === 'available' && (!b.products.length || b.products.includes(p.id)))
        .map((p) => ({ key: 'item-' + p.id, title: p.name, description: p.description }))
  const groupsByName = new Map<string, string>()
  for (const p of w.draft.products)
    if (
      p.status === 'available' &&
      (!b.products.length || b.products.includes(p.id)) &&
      !groupsByName.has(p.category)
    )
      groupsByName.set(p.category, 'filter-' + p.id)
  const [local, choose] = useState('')
  const selected = choices.find((c) => c.key === (local || w.card)) || choices[0]
  if (!selected) return null
  const { key, title, description } = selected
  const part = b.parts?.[key]
  return (
    <div className="pf-stack">
      <Select
        label="Карточка"
        value={key}
        options={Object.fromEntries(choices.map((c) => [c.key, c.title]))}
        on={choose}
      />
      <Field
        label="Название на сайте"
        value={part?.label ?? title}
        maxLength={160}
        on={(label) => patch(changePart(b, key, { label }))}
      />
      {!groups && (
        <Text
          label="Описание на сайте"
          value={part?.description ?? description}
          on={(description) => patch(changePart(b, key, { description }))}
        />
      )}
      <SiteAsset
        w={w}
        label="Фото карточки"
        templates
        kind="image"
        value={part?.image || ''}
        on={(image) => patch(changePart(b, key, { image }))}
      />
      {groups && <IconField w={w} b={b} slot={key} label="Иконка карточки" />}
      {!groups && (
        <details>
          <summary>Подписи фильтров</summary>
          {[...groupsByName].map(([category, id]) => (
            <Field
              key={id}
              label={category}
              value={b.parts?.[id]?.label ?? category}
              on={(label) => patch(changePart(b, id, { label }))}
              maxLength={160}
            />
          ))}
        </details>
      )}
      <small>Изменения видны только в этом блоке. Данные и цены каталога сохранятся.</small>
      {part && (
        <button
          onClick={() => {
            const parts = { ...b.parts }
            delete parts[key]
            patch({ parts })
          }}
        >
          Вернуть исходную карточку
        </button>
      )}
    </div>
  )
}
export function ExtraLabels({ w, b, patch }: Settings) {
  const fields =
    b.kind === 'hero'
      ? { catalog: 'Каталог мебели', finish: 'Отделка' }
      : {
          tour: 'Обзор конфигуратора',
          width: 'Ширина',
          finish: 'Отделка',
          estimate: 'Предварительно',
          open: 'Открыть двери',
          close: 'Закрыть двери',
        }
  return (
    <>
      {Object.entries(fields).map(([key, title]) => (
        <Field
          key={key}
          label={title}
          value={b.parts?.[key]?.label ?? title}
          maxLength={160}
          on={(label) => patch(changePart(b, key, { label }))}
        />
      ))}
      {b.kind === 'hero' ? (
        <IconField w={w} b={b} slot="catalog" label="Иконка каталога" />
      ) : (
        <>
          <IconField w={w} b={b} slot="tour" label="Иконка обзора" />
          <IconField w={w} b={b} slot="doors" label="Иконка дверей" />
        </>
      )}
    </>
  )
}
