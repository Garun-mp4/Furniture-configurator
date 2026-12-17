import test from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/core/catalog'
import { projectSchema, emptyRoom } from '../src/core/model'
import { addLamp, clear, fits, lighting, preset, schemes, windows } from '../src/core/lighting'
import { preset as shape, templates } from '../src/core/outline'
import { storyboard, cameraSafe, frame, duration } from '../src/scene/tour'
import { PerspectiveCamera } from 'three'
import { total } from '../src/core/price'
import { parse } from '../src/core/storage'

test('Освещение сохраняется отдельно от сметы и прежней ручной схемы', () => {
  const p = demo()
  assert.equal(parse(JSON.stringify(p)).lighting, undefined)
  const manual = { ...lighting(p), mode: 'manual' as const, power: 17 }
  const auto = preset({ ...p, lighting: manual }, 'auto')
  const loaded = parse(JSON.stringify({ ...p, lighting: auto }))
  assert.deepEqual(loaded.lighting, auto)
  assert.equal(total(loaded), total(p))
  assert.equal(preset(loaded, 'manual').power, 17)
  assert.deepEqual(preset(loaded, 'manual'), manual)
  assert.equal(projectSchema.safeParse({ ...p, lighting: { ...auto, contrast: 101 } }).success, false)
  assert.deepEqual(preset(p, 'auto'), preset(p, 'auto'))
  assert.equal(
    projectSchema.safeParse({ ...p, lighting: { ...auto, lamps: Array(13).fill(auto.lamps[0]) } })
      .success,
    false,
  )
  assert.equal(projectSchema.safeParse({ ...p, lighting: { ...auto, power: 104 } }).success, false)
})
test('Схемы делят общую яркость между источниками и оставляют основной свет сильнее', () => {
  const project = demo()
  const variants = schemes(project)
  const counts = new Set<number>()
  for (const { light } of variants) {
    counts.add(light.lamps.length)
    assert.equal(light.power, variants[0].light.power)
    assert.equal(
      light.lamps.reduce((sum, l) => sum + l.power, 0),
      85,
    )
    assert(light.lamps.slice(1).every((l) => l.power < light.lamps[0].power))
  }
  assert.deepEqual(counts, new Set([1, 2, 3]))
  const saved = {
    ...variants[0].light,
    lamps: variants[0].light.lamps.map((l) => ({ ...l, power: 100 })),
  }
  const loaded = parse(JSON.stringify({ ...project, lighting: saved }))
  assert.deepEqual(lighting(loaded), saved)
})

test('Автосвет компенсирует тёмную отделку, высокий потолок и нехватку дневного света', () => {
  const p = demo()
  const base = preset(p, 'auto')
  const dark = preset({ ...p, room: { ...p.room, wallColor: '#292929' } }, 'auto')
  const high = preset({ ...p, room: { ...p.room, h: 3600 } }, 'auto')
  const night = preset({ ...p, lighting: { ...base, outside: 'night' } }, 'auto')
  assert(dark.power > base.power)
  assert(high.power > base.power)
  assert(night.power > base.power && night.power <= 100)
  assert.equal(night.daylight, 0)
  assert.equal(night.power, preset({ ...p, room: { ...p.room, openings: [] } }, 'auto').power)
})

test('Свет и камера учитывают глухие стены, мебель и высоту', () => {
  const p = demo()
  const w = windows(p.room)[0]
  assert.equal(w.x, -p.room.w / 2 + 40)
  const l = addLamp(p, [], 'lamp')!
  assert(fits(p, l))
  assert(!fits(p, { ...l, x: p.items[0].x, z: p.items[0].z }))
  assert(!fits(p, { ...l, y: p.room.h + 1 }))
  const corner = { ...p, items: [], room: shape(emptyRoom(4000, 4000), 'Г-образная') }
  const a = { x: 0, y: 900, z: -1500 },
    b = { x: 1500, y: 900, z: 500 }
  assert(!clear(corner, a, b))
  assert(!cameraSafe(corner, a, b))
  assert.equal(preset(corner, 'auto').daylight, 0)
})
test('Ракурсы и схемы допустимы на разных контурах, в тесной и пустой комнате', () => {
  const p = demo()
  assert.equal(storyboard(p).length, 4)
  const camera = new PerspectiveCamera(55, 16 / 9, 18, 120000)
  for (const project of [
    p,
    ...Object.keys(templates).map((name) => ({
      ...p,
      room: shape(emptyRoom(1500, 1500), name),
      items: [],
    })),
  ]) {
    const shots = storyboard(project)
    assert(shots.length)
    for (const shot of shots) assert(shot.outside || cameraSafe(project, shot.start, shot.end))
    for (let i = 0; i <= duration * 24; i++) {
      frame(camera, shots, i / 24)
      assert(camera.matrixWorld.elements.every(Number.isFinite))
    }
    for (const { light, score } of schemes(project)) {
      assert(Number.isFinite(score))
      assert(light.lamps.every((l) => fits(project, l)))
    }
  }
})
