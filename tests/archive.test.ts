import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { demo, catalog, make, normalize } from '../src/core/catalog'
import { rub } from '../src/core/model'
import { summary, total } from '../src/core/price'
import { pack, unpack, archiveName, readProject } from '../src/core/archive'
import { parse } from '../src/core/storage'

const views = {
  '3d.png': Uint8Array.of(1),
  '3d-reverse.png': Uint8Array.of(2),
  'plan.png': Uint8Array.of(3),
}
test('Обмен ZIP и JSON сохраняет отделку, имя, мебель и направление двери', async () => {
  const p = demo()
  p.name = 'Гостиная / дом №2'
  p.room.openings[1].swing = 'out'
  p.room.openings[1].hinge = 'left'
  p.items[0].doors[0] = { mat: 'walnut', color: '#674438', mirror: true }
  p.items[0].sections[1].open = true
  p.items[0] = normalize(p.items[0])
  const blob = pack(p, views)
  assert.equal(blob.type, 'application/zip')
  const archive = archiveName(p)
  assert.equal(archive.includes('/'), false)
  const res = await readProject(new File([blob], archive))
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  assert.deepEqual(
    Object.keys(files).sort(),
    [...Object.keys(views), 'project.json', 'specification.txt'].sort(),
  )
  const extracted = strFromU8(files['project.json'])
  assert.deepEqual(JSON.parse(extracted), p)
  assert.deepEqual(res, parse(extracted))
  assert.deepEqual(res, await readProject(new File([extracted], 'project.json')))
  assert.equal(res.room.openings[1].swing, 'out')
  assert.equal(res.items[0].doors[0].mirror, true)
  assert.equal(total(res), total(p))
  const info = strFromU8(files['specification.txt'])
  for (const part of [
    p.name,
    'зеркало',
    'Орех',
    '#674438',
    'открытая · да',
    'наружу, петли слева',
    'Распашные двери · 2 шт.',
    rub(total(p)),
  ])
    assert(info.includes(part), part)
})
test('Сводка показывает реальные настройки каждого семейства', () => {
  for (const sku in catalog) {
    const item = make(sku)
    const p = { ...demo(), items: [item] }
    const text = summary(p)
    assert(text.includes(catalog[sku].name))
    assert(!/NaN|undefined/.test(text))
    if (sku === 'round') assert(text.includes('центральная опора'))
    if (sku === 'rack') assert(text.includes('Секций 3'))
    if (sku === 'chest') assert(text.includes('Ящиков 3'))
    if (catalog[sku].family !== 'wardrobe') assert(!text.includes('Распашные двери'))
  }
})
test('Повреждённые, вложенные и превышающие лимиты файлы отвергаются до замены проекта', async () => {
  const project = strToU8(JSON.stringify(demo()))
  for (const value of [
    Uint8Array.of(1, 2, 3),
    zipSync({ 'project.json': strToU8('{}') }, { level: 0 }),
    zipSync({ 'folder/project.json': project }, { level: 0 }),
    zipSync({ 'project.json': project }, { level: 6 }),
    zipSync({ 'project.json': new Uint8Array(2_000_001) }, { level: 0 }),
  ])
    assert.throws(() => unpack(value))
  const invalid = new File(['{}'], 'file.json')
  await assert.rejects(readProject(invalid))
  const zip = zipSync(
    { 'project.json': project, 'other.bin': [new Uint8Array(200), { level: 6 }] },
    { level: 0 },
  )
  assert.deepEqual(unpack(zip), parse(strFromU8(project)))
})
