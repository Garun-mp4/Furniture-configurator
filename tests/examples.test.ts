import test from 'node:test'
import assert from 'node:assert/strict'
import { rooms, samples } from '../src/rooms'
import { example } from '../src/core/examples'
import { parse } from '../src/core/storage'
import { total } from '../src/core/price'
import { problem, blocked } from '../src/core/placement'

test('Примеры с лендинга помещаются в комнату и сохраняют отделку после импорта', () => {
  for (const room of rooms)
    for (const finish of samples) {
      const p = example(new URLSearchParams({ room: room.id, finish }))!
      assert(p.items.length >= 2)
      if (room.id === 'living') {
        const cabinet = p.items[0]
        assert.equal(cabinet.doors.length, 4)
        assert.equal(cabinet.sections.length, 2)
        assert(cabinet.light && cabinet.loft && cabinet.sections[0].rod)
        assert.equal(cabinet.sections[1].shelves.length, 3)
      }
      for (const o of p.items) {
        assert(!problem(o, p), room.id + ' ' + o.sku + ' ' + problem(o, p))
        assert(!blocked(o, p.room))
        assert.equal(o.body, finish)
        assert(o.doors.every((d) => d.mat === finish))
      }
      const copy = parse(JSON.stringify(p))
      assert.equal(total(p), total(copy))
      assert(total(p) > 0)
    }
})
test('Ссылки на модели и неизвестные комнаты не создают новую комнату', () => {
  assert.equal(example(new URLSearchParams('model=desk&room=living')), undefined)
  assert.equal(example(new URLSearchParams('room=constructor')), undefined)
  assert.equal(example(new URLSearchParams('room=work&finish=glass'))!.items[0].body, 'walnut')
})
