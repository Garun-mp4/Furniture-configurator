import { extent, sqm, perimeter, edges, cornerAngle, edge } from './outline'
import { area, rates } from './tariff'
import { commerce, itemName, offer } from './commerce'
import { generate } from './parts'
import { rub, kinds, type Item, type Project, finishes } from './model'
import { baseHeight, catalog, isRack, isTable, isChest, family } from './catalog'
const cache = new WeakMap<Item, ReturnType<typeof calculate>>()
export function calculate(o: Item, book = { area, rates }) {
  const { area: materialRates, rates: partsRates } = book
  return compute(o, materialRates, partsRates)
}
function compute(o: Item, area: typeof import('./tariff').area, rates: typeof import('./tariff').rates) {
  let board = 0,
    front = 0,
    equipment = 0,
    extras = 0,
    square = 0
  for (const p of generate(o)) {
    const [a, b, t] = [p.w, p.h, p.d].sort((a, b) => b - a)
    const m = (a * b) / 1e6
    switch (p.role) {
      case 'light':
        extras += rates.light
        break
      case 'handle':
        equipment += o.handle === 'knob' ? rates.knob : rates.bar
        break
      case 'rod':
        equipment += rates.rod
        break
      case 'leg':
        equipment += rates.leg + area[p.mat] * m
        break
      case 'rail':
        equipment += rates.rail
        break
      case 'glass':
        front += m * area.mirror
        square += m
        break
      case 'door':
        front += (m * area[p.mat] * t) / rates.thickness
        equipment += o.mode === 'slide' ? rates.slide : rates.swing
        square += m
        break
      case 'drawer':
        front += m * area[p.mat]
        equipment += rates.drawer + (o.frame ? rates.frame : 0)
        square += m
        break
      default:
        square += m
        board +=
          m *
          area[p.mat] *
          (p.role === 'back' ? rates.back : p.mat === 'glass' ? 1 : t / rates.thickness)
        if (p.role === 'shelf') equipment += rates.shelf
    }
  }
  const lines = [
    ['Корпус и полки', board],
    ['Фасады и зеркала', front],
    ['Фурнитура', equipment],
    ['Опции', extras],
    ['Изготовление', rates.unit + (board + front + equipment + extras) * (rates.assembly - 1)],
  ]
    .map(([name, value]) => ({ name: String(name), value: Math.round(Number(value)) }))
    .filter((l) => l.value)
  return { lines, total: lines.reduce((s, l) => s + l.value, 0), square }
}
export function cost(o: Item) {
  if (commerce) {
    const line = commerce.lines.get(o)
    if (line) return { lines: line.lines, total: line.amount ?? NaN, square: line.square }
    return { lines: [], total: Infinity, square: 0 }
  }
  if (!cache.has(o)) cache.set(o, calculate(o))
  return cache.get(o)!
}
export const total = (p: Project) => {
  if (!commerce || !p.items.length) return p.items.reduce((s, o) => s + cost(o).total, 0)
  const amounts = p.items.map((o) => cost(o).total)
  if (amounts.some((n) => n === Infinity)) return Infinity
  if (amounts.every(Number.isNaN)) return NaN
  const fees = commerce.quote || commerce.store.site
  return amounts.reduce((s, n) => s + (n || 0), 0) + fees.assembly + fees.delivery
}
export const totalLabel = (p: Project) => {
  const n = total(p)
  return (
    (Number.isFinite(n) &&
    commerce &&
    (commerce.quote?.partial || p.items.some((o) => Number.isNaN(cost(o).total)))
      ? 'от '
      : '') + rub(n)
  )
}
const mm = (n: number) => Number(n.toFixed(2)).toLocaleString('ru-RU')
const yn = (v: boolean) => (v ? 'да' : 'нет')
const size = (...ns: number[]) => ns.map(mm).join(' × ') + ' мм'
function configuration(o: Item) {
  const product = offer(o)
  const sku = product?.variants.find((v) => v.id === o.variant)?.sku || product?.sku || o.sku
  if (o.asset)
    return [
      'Артикул ' + sku + ' · готовая модель',
      size(o.w, o.h, o.d),
      ...Object.entries(o.slots || {}).map(([k, v]) => 'Материал ' + k + ' · ' + finishes[v][0]),
    ]
  const lines = [
    'Артикул ' + sku + ' · ' + (catalog[o.sku].fixed ? 'готовое изделие' : 'по размерам'),
    'Ширина × высота × глубина · ' + size(o.w, o.h, o.d) + ' · толщина ' + mm(o.t) + ' мм',
  ]
  const table = isTable(o),
    wardrobe = family(o) === 'wardrobe'
  if (table) {
    const shape = { rect: 'прямая', oval: 'овальная', soft: 'с фаской' }[o.top]
    const legs = { square: 'квадратные', round: 'круглые', slab: 'панели', center: 'центральная опора' }[
      o.legs
    ]
    lines.push(
      'Столешница · ' + shape + ' · ' + finishes[o.body][0],
      'Опоры · ' + legs + ' · ' + finishes[o.hardware][0] + ' · тумба · ' + yn(o.pedestal),
    )
  } else {
    lines.push(
      'Корпус · ' + finishes[o.body][0] + ' · задняя стенка · ' + yn(o.back),
      'Основание · ' + { feet: 'ножки', flat: 'без опор', plinth: 'цоколь' }[o.base],
    )
  }
  if (wardrobe) lines.push('Антресоль · ' + yn(o.loft) + ' · подсветка · ' + yn(o.light))
  if (wardrobe || isRack(o)) {
    lines.push('Секций ' + o.sections.length + ' · перегородок ' + (o.sections.length - 1))
    o.sections.forEach((s, i) => {
      const info = [
        'Секция ' + (i + 1) + ' · ширина ' + mm(s.width) + ' мм',
        'полок ' + s.shelves.length,
      ]
      if (s.shelves.length) {
        info.push(
          { board: 'обычные', glass: 'стекло', half: 'половинной глубины' }[s.kind],
          'высоты центров от низа изделия ' +
            s.shelves.map((n) => mm(n + baseHeight(o) + o.t)).join(' / ') +
            ' мм',
        )
      }
      if (wardrobe)
        info.push(
          'ящиков ' + s.drawers,
          'штанга · ' + yn(s.rod),
          'открытая · ' + yn(o.mode === 'none' || s.open),
        )
      lines.push(info.join(' · '))
    })
  }
  const drawers = isChest(o) || o.pedestal || (wardrobe && o.sections.some((s) => s.drawers))
  if (drawers) {
    lines.push('Фасады ящиков · ' + finishes[o.front][0] + ' · рамочные · ' + yn(o.frame))
    if (o.heights.length)
      lines.push(
        'Ящиков ' + o.heights.length + ' · высоты снизу вверх ' + o.heights.map(mm).join(' / ') + ' мм',
      )
  }
  if (wardrobe) {
    const doors = generate(o).filter((p) => p.role === 'door')
    if (!doors.length) lines.push('Без дверей')
    else {
      lines.push(
        (o.mode === 'slide' ? 'Раздвижные двери' : 'Распашные двери') + ' · ' + doors.length + ' шт.',
      )
      const visible = o.doors.filter((_, i) => !o.sections[i]?.open)
      doors.forEach((part, i) => {
        const d = visible[i]
        lines.push(
          'Дверь ' +
            (i + 1) +
            ' · ' +
            size(part.w, part.h, part.d) +
            ' · ' +
            finishes[d.mat][0] +
            (d.color ? ' · ' + d.color : '') +
            (d.mirror ? ' · зеркало' : ''),
        )
      })
    }
  }
  if (drawers || wardrobe)
    lines.push(
      'Ручки · ' +
        { bar: 'скобы', knob: 'кнопки', none: 'нет' }[o.handle] +
        ' · фурнитура · ' +
        finishes[o.hardware][0],
    )
  lines.push('Декор для просмотра · ' + yn(o.decor))
  return lines
}
export function summary(p: Project) {
  const r = p.room,
    box = extent(r.vertices)
  const coords = (v: { x: number; z: number }) =>
    'X ' + mm(v.x - box.left) + ' · Z ' + mm(v.z - box.back)
  const position = (v: { x: number; z: number; y: number; angle: number }) =>
    'Центр · ' + coords(v) + ' · от пола ' + mm(v.y) + ' мм · поворот ' + mm(v.angle) + '°'
  return [
    p.name,
    'Размеры в мм. План читается от левого верхнего угла по X вправо и по Z вниз.',
    'Стены · ' +
      finishes[r.wall][0] +
      (r.wallColor ? ' ' + r.wallColor : '') +
      ' · пол · ' +
      finishes[r.floor][0] +
      (r.floorColor ? ' ' + r.floorColor : '') +
      ' · ковёр · ' +
      yn(r.rug),
    'Комната · длина × ширина × высота · ' + size(r.w, r.d, r.h),
    'Площадь ' + sqm(p.room) + ' · периметр ' + Math.round(perimeter(p.room)) + ' мм',
    ...edges(p.room).map(
      (e) =>
        'Стена ' +
        (e.i + 1) +
        ' · начало ' +
        coords(e.a) +
        ' · длина ' +
        mm(e.length) +
        ' мм, угол в начале ' +
        Math.round(cornerAngle(p.room, e) * 10) / 10 +
        '°',
    ),
    ...p.room.openings.map(
      (o) =>
        (o.type === 'door' ? 'Дверь' : 'Окно') +
        ' · стена ' +
        (edge(p.room, o.wall)!.i + 1) +
        ', отступ ' +
        mm(o.offset) +
        ' мм, ' +
        size(o.w, o.h) +
        ', от пола ' +
        mm(o.sill) +
        ' мм' +
        (o.type === 'door'
          ? ', открывание ' +
            (o.swing === 'out' ? 'наружу' : 'внутрь') +
            ', петли ' +
            (o.hinge === 'left' ? 'слева' : 'справа') +
            ' со стороны комнаты'
          : ''),
    ),
    ...p.room.obstacles.map((a) => kinds[a.kind] + ' · ' + size(a.w, a.d, a.h) + ' · ' + position(a)),
    ...p.items.map((o, i) =>
      [
        '\n' + (i + 1) + '. ' + itemName(o) + ' — ' + rub(cost(o).total),
        position(o),
        ...configuration(o),
        ...cost(o).lines.map((l) => l.name + ' ' + rub(l.value)),
      ].join('\n'),
    ),
    ...(commerce && p.items.length
      ? [
          ...(['delivery', 'assembly'] as const).map((k) => {
            const fee = (commerce!.quote || commerce!.store.site)[k]
            return (
              (k === 'delivery' ? 'Доставка ' : 'Монтаж ') +
              (fee ? rub(fee) : commerce!.store.site.included?.includes(k) ? 'включено' : 'после замера')
            )
          }),
        ]
      : []),
    '\nПредварительная стоимость ' + totalLabel(p),
    commerce
      ? commerce.store.site.name +
        ' · версия ' +
        (commerce.quote?.release ?? commerce.store.site.release) +
        (commerce.quote?.partial ? ' · часть позиций по запросу' : '')
      : 'Демонстрационные тарифы',
  ].join('\n')
}
