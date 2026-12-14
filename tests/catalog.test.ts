import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyRoom, type Project } from '../src/core/model'
import { make, catalog, demo } from '../src/core/catalog'
import { nearestWall } from '../src/core/placement'
import { suggestPlace, placementIssue, droppedAt } from '../src/core/catalogPlacement'
import { impact } from '../src/core/sound'

const empty: Project = { name: 'Студия', version: 2, items: [], room: emptyRoom() }
test('Auto placement uses the window, center and supporting walls', () => {
  const p = { ...demo(), items: [] }
  const desk = suggestPlace(make('desk'), p)!
  assert.equal(nearestWall(desk, p.room).e.id, 'left')
  const table = suggestPlace(make('dining'), p)!
  assert.equal(table.x, 0)
  assert.equal(table.z, 0)
  for (const sku of Object.keys(catalog)) {
    const v = suggestPlace(make(sku), p)!
    assert(v, sku)
    assert.equal(placementIssue(v, p), '')
    if (catalog[sku].family !== 'dining') assert(nearestWall(v, p.room).d < 0.01)
  }
})
test('Switching variants keeps the same wall and respects openings, clearance and collisions', () => {
  const next = suggestPlace(make('swing'), empty)!
  const other = suggestPlace(make('coupe'), empty, next)!
  assert.equal(other.x, next.x)
  assert.equal(other.z - other.d / 2, next.z - next.d / 2)
  const p = { ...empty, items: [next] }
  assert(placementIssue(other, p))
  assert.equal(placementIssue(suggestPlace(make('coupe'), p, next)!, p), '')
  assert(placementIssue(make('hanging'), empty))
  assert(placementIssue({ ...next, h: 3000 }, empty))
  const doorway = droppedAt(make('rack'), { x: 2030, z: -820 }, demo(), true)
  assert.match(placementIssue(doorway, { ...demo(), items: [] }), /дверь/)
})
test('Drag snaps against walls and can bypass the magnet', () => {
  const point = { x: -1995, z: 175 }
  const v = droppedAt(make('swing'), point, empty, true)
  assert.equal(v.angle, 90)
  assert.equal(v.x, -1750)
  assert.equal(placementIssue(v, empty), '')
  const free = droppedAt(v, point, empty, false)
  assert.equal(free.x, point.x)
  assert(placementIssue(free, empty))
})
test('Sound effects are short, quiet and end at zero', () => {
  for (const cue of ['place', 'undo', 'move'] as const)
    for (const rate of [44100, 48000]) {
      const data = impact(rate, cue)
      assert(data.length < rate * 0.2)
      assert(data.every((n) => Math.abs(n) < 0.2))
      assert(data.some((n) => Math.abs(n) > 0.025))
      assert.equal(Math.abs(data[0]) + Math.abs(data.at(-1)!), 0)
    }
  const peak = (data: Float32Array) => data.reduce((v, n) => Math.max(v, Math.abs(n)), 0)
  assert(peak(impact(48000, 'move')) < peak(impact(48000, 'place')))
})
