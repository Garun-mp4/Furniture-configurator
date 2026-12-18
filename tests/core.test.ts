import test from 'node:test'
import assert from 'node:assert/strict'
import {
  catalog,
  demo,
  make,
  normalize,
  limits,
  family,
  resizeSections,
  resizeOne,
  doorsFor,
  inner,
} from '../src/core/catalog'
import { generate } from '../src/core/parts'
import { cost, total } from '../src/core/price'
import {
  distances,
  findPlace,
  overlaps,
  problem,
  resizeRoom,
  snap,
  validOpening,
} from '../src/core/placement'
import { parse } from '../src/core/storage'
import { emptyRoom } from '../src/core/model'
import { begin, change, choose, finish, travel, get, set } from '../src/core/store'

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, a + ' ≠ ' + b)
test('Опоры и боковины тумбы остаются под столешницей при крайних пропорциях', () => {
  for (const sku of ['desk', 'office', 'dining']) {
    const base = make(sku)
    const [w, , , , , d] = limits[family(base)]
    for (const legs of ['slab', 'center', 'square'] as const) {
      const o = normalize({ ...base, w, d, t: 60, legs, pedestal: true })
      assert.equal(o.pedestal, legs !== 'center')
      assert.equal(normalize({ ...o, top: 'oval' }).pedestal, false)
      for (const part of generate(o)) {
        assert(Math.abs(part.x) + part.w / 2 <= w / 2)
        assert(Math.abs(part.z) + part.d / 2 <= d / 2 || ['handle', 'rail'].includes(part.role))
      }
    }
  }
})

test('Импорт не допускает совпадения идентификатора мебели с углом плана', () => {
  const p = demo()
  p.items[0].id = p.room.vertices[0].id
  assert.throws(() => parse(JSON.stringify(p)), /Некорректная комната/)
})
test('Все семейства, границы параметров и положительные размеры деталей', () => {
  for (const sku in catalog) {
    const first = make(sku)
    const [a, b, c, d, e, f] = limits[family(first)]
    for (const w of [a - 20, b + 200])
      for (const h of [c - 25, d + 100])
        for (const depth of [e - 10, f + 50])
          for (const t of [16, 30]) {
            const o = normalize({ ...first, w, h, d: depth, t })
            assert.ok(o.w >= a && o.w <= b && o.h >= c && o.h <= d && o.d >= e && o.d <= f)
            const parts = generate(o)
            assert.ok(parts.length > 1)
            for (const p of parts) {
              assert.ok([p.x, p.y, p.z, p.w, p.h, p.d].every(Number.isFinite))
              assert.ok(
                [p.w, p.h, p.d].every((v) => v > 0),
                sku + ' ' + JSON.stringify(p),
              )
              assert.ok(
                p.y >= p.h / 2 - 0.01 && p.y + p.h / 2 <= o.h + 0.01,
                sku + ' ' + JSON.stringify(p),
              )
            }
          }
  }
})
test('Секции сохраняют наполнение и суммарную полезную ширину', () => {
  let o = make('swing')
  o.sections[1].drawers = 2
  o = normalize(resizeSections(o, 5))
  assert.equal(o.sections[1].drawers, 2)
  const widths = resizeOne(
    o.sections.map((s) => s.width),
    2,
    525,
    230,
  )
  close(widths[2], 525)
  close(widths.reduce((a, b) => a + b) + 6 * o.t, o.w)
  o = normalize(resizeSections(o, 2))
  assert.equal(o.sections[1].drawers, 2)
  const tall = normalize({ ...o, h: 2800, w: 2400 })
  for (const size of [o, tall])
    assert.equal(generate(size).find((p) => p.role === 'body' && p.h > 1000)?.w, 18)
})
test('Антресоль, штанга и ящики ограничивают полки', () => {
  const o = make('coupe')
  o.sections[0] = { ...o.sections[0], drawers: 6, rod: true, shelves: Array(12).fill(0) }
  const v = normalize({ ...o, loft: true, h: 1400 })
  const s = v.sections[0]
  for (const y of s.shelves) assert.ok(y > s.drawers * 176 && y < inner(v) - 400)
  assert.ok(inner(v) - s.drawers * 176 >= 400)
})
test('Смета растёт с шириной, полками, ящиком, зеркалом и фурнитурой', () => {
  const o = make('swing'),
    base = cost(o).total
  for (const patch of [
    { w: 2300 },
    { doors: doorsFor(o, 5) },
    { light: true },
    { sections: o.sections.map((s) => ({ ...s, drawers: s.drawers + 1 })) },
    { sections: o.sections.map((s) => ({ ...s, shelves: [0, ...s.shelves] })) },
    { doors: o.doors.map((d) => ({ ...d, mirror: true })) },
  ]) {
    const item = normalize({ ...o, ...patch })
    assert.ok(cost(item).total > base)
  }
  const p = demo()
  assert.equal(
    total(p),
    p.items.reduce((v, o) => v + cost(o).lines.reduce((s, l) => s + l.value, 0), 0),
  )
})
test('Проект восстанавливается с прежней стоимостью. Неверный формат отклоняется', () => {
  const p = demo(),
    v = parse(JSON.stringify(p))
  assert.equal(total(v), total(p))
  assert.equal(v.items.length, 4)
  assert.deepEqual(v.room, p.room)
  assert.throws(() => parse('{"version":2}'))
  assert.throws(() => parse(JSON.stringify({ ...p, items: [p.items[0], p.items[0]] })))
  assert.throws(() => parse(JSON.stringify({ ...p, items: [{ ...p.items[0], sku: 'fake' }] })))
})
test('Поворот, касание, стены, привязка, высота и пересечения', () => {
  const a = make('swing'),
    b = { ...make('cube'), x: a.w / 2 + 230 }
  assert.ok(!overlaps(a, b))
  assert.ok(overlaps(a, { ...b, angle: 45 }))
  assert.ok(!overlaps(a, { ...b, x: 0, y: a.h }))
  const p = { ...demo(), items: [a] }
  assert.equal(snap({ ...b, x: b.x + 32 }, p).x, b.x)
  assert.ok(problem({ ...b, x: 0 }, p))
  assert.ok(!problem(findPlace({ ...b, x: 0 }, p)!, p))
  close(distances(a, p.room)[0], 1150)
})
test('Уменьшение комнаты не удаляет предметы, конфликт проёмов блокируется', () => {
  const p = demo()
  assert.ok(!resizeRoom(p, { ...emptyRoom(), h: 2100 }))
  const q = resizeRoom(p, emptyRoom(4000, 4000))!
  assert.equal(q.items.length, p.items.length)
  assert.ok(q.items.every((o) => !problem(o, q)))
  assert.ok(!validOpening({ ...p.room.openings[0], id: 'dup' }, p.room))
})
test('Один непрерывный ввод создаёт одно действие. Ошибочное перемещение отменяется', () => {
  const p = demo()
  set({ p, past: [], future: [] })
  choose(p.items[0].id)
  begin()
  for (let n = 0; n < 100; n++) change({ h: 2200 + n })
  finish()
  assert.equal(get().past.length, 1)
  travel()
  assert.equal(get().p.items[0].h, 2400)
  travel(true)
  assert.equal(get().p.items[0].h, 2299)
  begin()
  change({ x: 9000 })
  finish()
  assert.equal(get().p.items[0].x, -120)
})
test('Изменения габаритов готового изделия заблокированы', () => {
  const p = demo()
  set({ p })
  choose(p.items[2].id)
  change({ w: 1800, front: 'walnut' })
  assert.equal(get().p.items[2].w, 1100)
  assert.equal(get().p.items[2].front, 'walnut')
})
