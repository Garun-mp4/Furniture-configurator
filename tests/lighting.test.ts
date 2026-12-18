import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, make } from '../src/core/catalog'
import { generate } from '../src/core/parts'
import { supports } from '../src/scene/contact'
import { bounceTint } from '../src/scene/illumination'
import { projectSchema, emptyRoom } from '../src/core/model'
import { addLamp, clear, fits, lighting, preset, schemes, windows } from '../src/core/lighting'
import { preset as shape, templates } from '../src/core/outline'
import { storyboard, cameraSafe, frame, duration, tourAspect } from '../src/scene/tour'
import { PerspectiveCamera } from 'three'
import { total } from '../src/core/price'
import { parse } from '../src/core/storage'
import { get, set, travel } from '../src/core/store'
import { rotatePlan } from '../src/core/layout'

test('Дневной свет учитывает высокую мебель даже без изменения стен', () => {
  const p = { ...demo(), room: emptyRoom(), items: [] }
  const original = lighting(p).lamps[0]
  const furnished = { ...p, items: [{ ...make('swing'), h: p.room.h }] }
  assert(!fits(furnished, original))
  assert(fits(furnished, lighting(furnished).lamps[0]))
  assert.equal(lighting(p).lamps[0], original)
})

test('Поворот, отражение и отмена сохраняют споты и запасную ручную схему', () => {
  const p = demo()
  const spot = { ...lighting(p).lamps[0], kind: 'spot' as const, x: 800, z: 300, angle: 30 }
  const manual = { ...lighting(p), mode: 'manual' as const, lamps: [spot] }
  const auto = preset({ ...p, lighting: manual }, 'auto')
  const project = { ...p, lighting: { ...auto, lamps: [{ ...spot, x: -800 }] } }
  set({ p: project, past: [], future: [] })
  rotatePlan(false)
  assert.deepEqual(get().p.lighting?.lamps[0], { ...spot, x: -300, z: -800, angle: 120 })
  rotatePlan(true)
  const loaded = parse(JSON.stringify(get().p))
  assert.deepEqual(loaded.lighting?.lamps[0], { ...spot, x: 300, z: -800, angle: 60 })
  assert.deepEqual(preset(loaded, 'manual').lamps[0], { ...spot, x: 300, z: 800, angle: 60 })
  travel()
  travel()
  assert.equal(get().p, project)
})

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
test('Вид за окном сохраняется при импорте и подборе света', () => {
  const project = demo()
  assert.equal(lighting(project).outside, 'brooklyn')
  for (const outside of ['brooklyn', 'forest', 'city', 'lake', 'night'] as const) {
    const manual = { ...lighting(project), mode: 'manual' as const, outside }
    const auto = preset({ ...project, lighting: manual }, 'auto')
    const saved = parse(JSON.stringify({ ...project, lighting: auto }))
    assert.equal(lighting(saved).outside, outside)
    assert.equal(preset(saved, 'manual').outside, outside)
  }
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

test('Боковое окно смягчает автосвет только при видимости фасада', () => {
  const p = demo()
  p.items = [{ ...make('swing'), z: -1600 }]
  const opening = { ...p.room.openings[0], offset: 1350 }
  const forWall = (wall: string) =>
    preset({ ...p, room: { ...p.room, openings: [{ ...opening, wall }] } }, 'auto')
  const left = forWall('left'),
    right = forWall('right'),
    front = forWall('front')
  assert(left.contrast! < front.contrast!)
  assert.equal(left.contrast, right.contrast)
  assert.equal(left.power, right.power)
  p.room.obstacles.push({
    kind: 'partition',
    id: 'block',
    x: -1300,
    z: 0,
    w: 90,
    d: 4000,
    h: 2700,
    y: 0,
    angle: 0,
  })
  const blocked = forWall('left')
  assert.equal(blocked.contrast, front.contrast)
  assert(blocked.power > left.power)
  assert.equal(forWall('right').contrast, right.contrast)
  const demoLight = preset(demo(), 'auto')
  assert(demoLight.lamps[0].x > 0)
})

test('Цвет непрямого света зависит от пола и стен, вклад ограничен', () => {
  const r = emptyRoom()
  const dark = bounceTint({ ...r, floor: 'black', wall: 'black' })
  const warm = bounceTint({ ...r, floorColor: '#ff0000', wall: 'black' })
  const cool = bounceTint({ ...r, floor: 'black', wallColor: '#0000ff' })
  assert(warm.r > dark.r && cool.b > dark.b)
  assert.deepEqual(
    bounceTint({ ...r, wall: 'white', floor: 'oak' }),
    bounceTint({ ...r, wall: 'white', floorColor: '#b48962' }),
  )
  assert(
    bounceTint({ ...r, wallColor: '#ffffff', floorColor: '#ffffff' })
      .toArray()
      .every((v) => v > 0 && v <= 1),
  )
})

test('Контактная тень опирается на ножки, цоколь и основание тумбы', () => {
  const feet = (sku: string) => supports(generate(make(sku)))
  assert.equal(feet('dining').length, 4)
  assert(feet('dining').every((p) => p.shape === 'round'))
  assert.equal(feet('swing').length, 1)
  assert(feet('office').some((p) => p.role === 'body' && p.w > 300))
  assert(feet('office').some((p) => p.role === 'leg'))
  assert(feet('round').some((p) => p.shape === 'round' && p.w > 600))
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
  const demoShots = storyboard(p)
  assert.equal(demoShots.length, 4)
  assert.equal(demoShots[0].look.y, demoShots[0].start.y)
  assert.equal(p.items.find((o) => o.id === demoShots[1].subject)?.sku, 'desk')
  const camera = new PerspectiveCamera(55, tourAspect, 18, 120000)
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
