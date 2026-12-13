import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyRoom, type Room, type Project, type Obstacle } from '../src/core/model'
import { demo, make } from '../src/core/catalog'
import { doorSwing } from '../src/core/door'
import { summary } from '../src/core/price'
import { parse } from '../src/core/storage'
import {
  edges,
  edge,
  inside,
  area,
  perimeter,
  templates,
  preset,
  transform,
  reattach,
  moveCorner,
  moveWall,
  lock,
  lockedError,
  scaleRoom,
  divide,
  removeCorner,
  insertRecess,
  recess,
  editRecess,
  flatten,
  bevel,
  cornerAngle,
  setAngle,
  setLength,
  dist,
  at,
} from '../src/core/outline'
import {
  footprint,
  within,
  overlaps,
  problem,
  invalidRoom,
  resizeRoom,
  blocked,
  fitOptions,
  nearestWall,
  aligned,
  snap,
  findPlace,
} from '../src/core/placement'

const base = emptyRoom(4000, 4000)
const project = (room: Room): Project => ({ room, name: 'Тест', items: [], version: 2 })
const wall = (room: Room, i = 0) => edges(room)[i]
const column: Obstacle = { id: 'a', kind: 'round', w: 400, d: 400, h: 2700, x: 0, z: 0, y: 0, angle: 0 }
const attached: Room = {
  ...base,
  openings: [
    { id: 'door', hinge: 'right', wall: 'back', type: 'door', w: 800, h: 2100, sill: 0, offset: 2700 },
  ],
}
test('Все шаблоны, перенос демопроёмов и поворот плана', () => {
  const p = demo()
  for (const name of Object.keys(templates)) {
    const r = reattach(p.room, preset(p.room, name))!
    assert.equal(invalidRoom(r), '', name)
    assert.equal(r.openings.length, p.room.openings.length)
    assert.ok(resizeRoom(p, r), name)
    for (const mirror of [true, false]) {
      let changed = r
      for (let i = 0; i < (mirror ? 2 : 4); i++) {
        changed = transform(changed, mirror)
        assert.equal(invalidRoom(changed), '')
        assert.ok(Math.abs(area(changed.vertices) - area(r.vertices)) < 0.01)
      }
      for (const e of edges(r)) assert.ok(dist(edge(changed, e.id)!.a, e.a) < 0.01)
      changed.openings.forEach((o, i) => assert.ok(Math.abs(o.offset - r.openings[i].offset) < 0.01))
    }
  }
  assert.equal(area(base.vertices), 16e6)
  assert.equal(perimeter(base), 16000)
  assert.equal(transform(attached, true).openings[0].hinge, 'left')
})
test('Длины, углы, замок, перенос стены и защита контура', () => {
  const r = lock(base, 'back')
  const resized = setLength(r, wall(r), 3100)
  assert.equal(wall(resized).length, 3100)
  assert.ok(lockedError(r, resized))
  assert.ok(lockedError(r, scaleRoom(r, 5000, 3500)))
  assert.equal(lockedError(r, moveWall(r, wall(r), 500)), '')
  const q = setAngle(base, wall(base), 70)
  assert.ok(Math.abs(cornerAngle(q, wall(q)) - 70) < 0.01)
  assert.equal(invalidRoom(q), '')
  assert.equal(invalidRoom(bevel(base, wall(base), 500)), '')
  assert.ok(invalidRoom(moveCorner(base, wall(base), { x: 0, z: 3000 }, false)))
  assert.ok(invalidRoom(divide(base, wall(base), 79)))
  assert.throws(() => parse(JSON.stringify(project({ ...base, w: 4110 }))))
})
test('Разделение стены, перенос проёма и восстановление исходной позиции', () => {
  const q = divide(attached, wall(attached), 2000)
  assert.equal(invalidRoom(q), '')
  assert.equal(q.openings[0].offset, 700)
  assert.deepEqual(removeCorner(q, wall(q, 1)), attached)
  assert.ok(invalidRoom(divide(attached, wall(attached), 3000)))
  const r = insertRecess(attached, wall(attached), 300, 1200, -660)
  const f = recess(r, wall(r, 2))!
  const changed = editRecess(r, f, 600, 1500, -500)
  assert.equal(invalidRoom(changed), '')
  assert.equal(changed.openings[0].offset, 600)
  assert.deepEqual(flatten(changed, recess(changed, wall(changed, 2))!), attached)
})
test('Выступ в середине шкафа с четырьмя углами внутри помещения', () => {
  const r = insertRecess(base, wall(base), 1900, 200, 900)
  const o = { ...make('swing'), x: 0, z: -1350 }
  assert.ok(footprint(o).every((p) => inside(p, r)))
  assert.ok(!within(o, r))
  assert.ok(problem(o, project(r)))
  assert.ok(within(findPlace(o, project(r))!, r))
  const p = resizeRoom({ ...project(base), items: [o] }, r)!
  assert.equal(p.items[0].id, o.id)
  assert.ok(within(p.items[0], r))
  assert.ok(!resizeRoom({ ...project(base), items: [o] }, emptyRoom(1500, 1500)))
})
test('Поворот, подгонка с двумя зазорами и привязка к косой стене', () => {
  const o = make('swing')
  let r = preset(base, 'С нишей')
  for (let i = 0; i < 4; i++) {
    const [{ item }] = fitOptions(o, r, 15)
    assert.equal(item.w, 1970)
    assert.ok(within(item, r))
    assert.ok(nearestWall(item, r).d < 0.01)
    r = transform(r, false)
  }
  const q = preset(base, 'Со скосом'),
    e = wall(q, 1)
  const along = { ...o, ...aligned(o, e, true) }
  assert.ok(within(along, q))
  const offset = { ...along, ...at(e, e.length / 2, o.d / 2 + 40) }
  const placed = snap(offset, project(q))
  assert.ok(dist(along, placed) < 0.01)
  assert.equal(nearestWall(placed, q).e.id, e.id)
})
test('Колонна, высота подоконника, перекрытие двери', () => {
  const o = { ...make('swing'), x: 1050, z: 450 }
  assert.equal(overlaps(o, column), false)
  assert.equal(overlaps(o, { ...column, kind: 'column' }), true)
  assert.ok(!overlaps(o, { ...column, x: 1050, y: o.h, h: 150 }))
  const r = { ...base, obstacles: [column] }
  assert.ok(problem({ ...o, x: 0, z: 0 }, project(r)))
  assert.equal(invalidRoom(r), '')
  assert.ok(invalidRoom({ ...r, obstacles: [{ ...column, x: 1900 }] }))
  assert.equal(blocked({ ...o, z: -1600 }, attached)?.id, 'door')
})
test('Четыре варианта открывания на прямой и косой стенах, отражение и сохранение', () => {
  const slant = preset(base, 'Со скосом')
  for (const [r, e] of [
    [base, wall(base)],
    [slant, wall(slant, 1)],
  ] as const) {
    for (const hinge of ['left', 'right'] as const)
      for (const swing of ['in', 'out'] as const) {
        const o = { ...attached.openings[0], hinge, swing, wall: e.id, offset: 200 }
        const { pivot, tip, start, sweep } = doorSwing(o, e)
        const t = hinge === 'left' ? 200 : 1000
        assert.deepEqual(pivot, at(e, t))
        assert.deepEqual(tip, at(e, t, swing === 'in' ? 800 : -800))
        assert.ok(
          dist(tip, {
            x: pivot.x + 800 * Math.cos(start + sweep),
            z: pivot.z + 800 * Math.sin(start + sweep),
          }) < 0.01,
        )
        const room = { ...r, openings: [o] },
          mirror = transform(room, true)
        assert.equal(mirror.openings[0].swing, swing)
        assert.notEqual(mirror.openings[0].hinge, hinge)
        const p = parse(JSON.stringify(project(room)))
        assert.deepEqual(p.room.openings, [o])
        assert.ok(
          summary(p).includes(
            'открывание ' +
              (swing === 'out' ? 'наружу' : 'внутрь') +
              ', петли ' +
              (hinge === 'left' ? 'слева' : 'справа'),
          ),
        )
      }
  }
})
test('Зона открывания зависит от петель, порог остаётся свободным для прохода', () => {
  const door = attached.openings[0]
  const left = { ...attached, openings: [{ ...door, hinge: 'left' as const }] }
  const outward = { ...attached, openings: [{ ...door, swing: 'out' as const }] }
  for (const kind of ['column', 'round'] as const) {
    const test = { ...column, kind, w: 80, d: 80, x: 1420, z: -1310, angle: 35 }
    assert.equal(blocked(test, attached)?.id, door.id)
    assert.equal(blocked(test, left), undefined)
    assert.equal(blocked(test, outward), undefined)
    assert.ok(blocked({ ...test, z: -1920 }, outward))
    assert.equal(blocked({ ...test, y: 2200, h: 200 }, attached), undefined)
  }
})
test('Переход с v1 на v2 и восстановление сложной формы из JSON', () => {
  const p = demo()
  const { vertices, id, obstacles, ...room } = p.room
  const loaded = parse(JSON.stringify({ ...p, version: 1, room }))
  assert.deepEqual(loaded.room.vertices, vertices)
  assert.deepEqual(loaded.room.openings, p.room.openings)
  assert.deepEqual(loaded.items, p.items)
  const r = { ...preset(base, 'С эркером'), obstacles: [column] }
  const v2 = project(lock(r, wall(r).id))
  assert.deepEqual(parse(JSON.stringify(v2)), v2)
  assert.throws(() => parse(JSON.stringify(project({ ...r, obstacles: [column, column] }))))
})
