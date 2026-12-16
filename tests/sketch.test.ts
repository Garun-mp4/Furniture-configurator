import test from 'node:test'
import assert from 'node:assert/strict'
import { previewWall, sketchPreview } from '../src/core/sketch'
import { emptyRoom } from '../src/core/model'
import { invalidOutline, reshape, vertex } from '../src/core/outline'

const point = (x: number, z: number) => ({ x, z })
const a = point(0, 0),
  b = point(4000, 0),
  c = point(4000, 3000),
  d = point(0, 3000)
const draft = { points: [a, b, c, point(2000, 3000)], angle: 270, length: '' }

test('Пересечение и касание до клика, точный ввод и исправление без изменения черновика', () => {
  const hover = point(2000, -1000)
  const issue = sketchPreview({ ...draft, hover }).issue
  assert.deepEqual(issue?.walls, [3, 0])
  assert.deepEqual(sketchPreview({ ...draft, length: '4000' }).issue, issue)
  assert.deepEqual(previewWall(draft.points, point(2000, 0)).issue, issue)
  assert.equal(sketchPreview({ ...draft, length: '2000' }).issue, undefined)
  assert.equal(draft.points.length, 4)
  const room = reshape(emptyRoom(4000, 4000), [...draft.points, hover].map(vertex))
  assert.equal(invalidOutline(room), issue?.message)
})

test('Возврат по стене запрещён, продолжение и оба направления обхода разрешены', () => {
  assert.deepEqual(previewWall([a, b], a).issue?.walls, [1, 0])
  assert.equal(previewWall([a, b], point(5000, 0)).issue, undefined)
  assert.equal(previewWall([a, b, c, d], a).issue, undefined)
  assert.equal(previewWall([a, d, c, b], a).issue, undefined)
  assert.deepEqual(previewWall([a, b, c], point(4000, 500)).issue?.walls, [2, 1])
  assert.deepEqual(previewWall([a, b, c, d], b).issue?.walls, [3, 0, 1])
})

test('Пересечение только при замыкании не мешает добавить ещё один угол', () => {
  const points = [a, b, d, c]
  const closure = sketchPreview({ ...draft, points })
  assert.equal(closure.closing, true)
  assert.deepEqual(closure.issue?.walls, [3, 1])
  assert.equal(previewWall(points, point(5000, 3000)).issue, undefined)
  assert.deepEqual(previewWall([a, b, c, point(6000, 0)], a).issue?.walls, [3, 0, 1])
})

test('При зазоре проверяется и показывается исправленная стена', () => {
  const points = [a, b, c, d, point(0, 20)]
  const closure = sketchPreview({ ...draft, points, close: true })
  assert.deepEqual(closure.points, [a, b, c, d])
  assert.equal(closure.end, a)
  assert.equal(closure.issue, undefined)
  assert.equal(points.length, 5)
})

test('Ограничения длины и габаритов учитывают стадию рисования', () => {
  assert.ok(previewWall([a], point(79, 0)).issue)
  assert.equal(previewWall([a], point(80, 0)).issue, undefined)
  assert.equal(previewWall([a], point(15000, 0)).issue, undefined)
  assert.ok(previewWall([a], point(15001, 0)).issue)
  assert.match(previewWall([a, b, point(4000, 1000)], a).issue!.message, /1,5 м/)
  assert.match(previewWall([a, point(2000, 2000), point(1500, 1900)], a).issue!.message, /0,5 м²/)
  const points = Array.from({ length: 80 }, (_, i) => point(i * 100, 0))
  assert.match(previewWall(points, point(8000, 0)).issue!.message, /80 углов/)
})
