import { sqm, perimeter, edges, cornerAngle, edge } from './outline'
import { area, rates } from './tariff'
import { generate } from './parts'
import { rub, kinds, type Item, type Project, finishes } from './model'
import { catalog, isRack, isTable, isChest, family } from './catalog'
const cache = new WeakMap<Item, ReturnType<typeof calculate>>()
function calculate(o: Item) {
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
  if (!cache.has(o)) cache.set(o, calculate(o))
  return cache.get(o)!
}
export const total = (p: Project) => p.items.reduce((s, o) => s + cost(o).total, 0)
export function summary(p: Project) {
  return [
    p.name,
    'Комната ' + [p.room.w, p.room.d, p.room.h].map(Math.round).join(' × ') + ' мм',
    'Площадь ' + sqm(p.room) + ' · периметр ' + Math.round(perimeter(p.room)) + ' мм',
    ...edges(p.room).map(
      (e) =>
        'Стена ' +
        (e.i + 1) +
        ' · ' +
        Math.round(e.length) +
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
        Math.round(o.offset) +
        ' мм, ' +
        [o.w, o.h].map(Math.round).join(' × ') +
        ' мм, от пола ' +
        o.sill +
        ' мм' +
        (o.type === 'door'
          ? ', открывание ' +
            (o.swing === 'out' ? 'наружу' : 'внутрь') +
            ', петли ' +
            (o.hinge === 'left' ? 'слева' : 'справа') +
            ' со стороны комнаты'
          : ''),
    ),
    ...p.room.obstacles.map(
      (a) =>
        kinds[a.kind] +
        ' · ' +
        [a.w, a.d, a.h].map(Math.round).join(' × ') +
        ' мм, от пола ' +
        a.y +
        ' мм',
    ),
    ...p.items.map((o, i) =>
      [
        '\n' + (i + 1) + '. ' + catalog[o.sku].name + ' — ' + rub(cost(o).total),
        [o.w, o.h, o.d].join(' × ') + ' мм, толщина ' + o.t + ' мм',
        finishes[o.body][0] + ', ' + finishes[o.front][0],
        ...(isRack(o) || family(o) === 'wardrobe' ? o.sections : []).map(
          (s, i) =>
            'Секция ' +
            (i + 1) +
            ' · ' +
            Math.round(s.width) +
            ' мм · полок ' +
            s.shelves.length +
            ' · ящиков ' +
            s.drawers +
            (s.rod ? ' · штанга' : ''),
        ),
        ...(isTable(o)
          ? [
              'Столешница ' +
                { rect: 'прямая', oval: 'овальная', soft: 'с фаской' }[o.top] +
                ', опоры ' +
                finishes[o.hardware][0] +
                (o.pedestal ? ', с тумбой' : ''),
            ]
          : ['Основание · ' + { feet: 'ножки', flat: 'без опор', plinth: 'цоколь' }[o.base]]),
        ...(isChest(o) || o.pedestal
          ? ['Ящики · ' + o.heights.map((h) => Math.round(h)).join(', ') + ' мм']
          : []),
        ...(o.mode === 'none'
          ? []
          : [
              o.mode === 'slide' ? 'Купе' : 'Распашные двери',
              ...o.doors.map(
                (d, i) =>
                  'Дверь ' +
                  (i + 1) +
                  ' · ' +
                  finishes[d.mat][0] +
                  (d.color ? ' · ' + d.color : '') +
                  (d.mirror ? ' · зеркало' : ''),
              ),
            ]),
        ...(o.loft ? ['Антресоль'] : []),
        ...(o.light ? ['Подсветка'] : []),
        ...cost(o).lines.map((l) => l.name + ' ' + rub(l.value)),
      ].join('\n'),
    ),
    '\nПредварительная стоимость ' + rub(total(p)),
    'Демонстрационные тарифы',
  ].join('\n')
}
