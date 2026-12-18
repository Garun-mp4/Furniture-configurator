import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { platform, type Platform } from './platform-fixture'
import { saleReady, type Shop } from './requests'
import { identity, MiB, geometry } from '../src/platform/calibration'
import { newWidget } from '../src/platform/schema'
import { processAsset } from '../server/assetWorker'
import {
  asset,
  upload,
  calibrate,
  makeModel,
  table,
  readyProduct,
  publishDraft,
  testPhoto,
  testMovie,
} from './media-fixture'
import { prepareGlb } from '../server/glb'
import { NodeIO } from '@gltf-transform/core'
import { problem } from '../src/core/placement'
import { productItem, roomWith } from '../src/platform/products'

function media(f: Platform, path: string, id: string, part = 'web', a?: Shop, range?: string) {
  return f.app.inject({
    url: '/api/' + path + '/media/' + id + '/' + part,
    headers: { host: f.db.cfg.url.host, cookie: a?.cookie || '', ...(range ? { range } : {}) },
  })
}
test('Двоичный GLB, три оси, нормализация, подтверждение, план, отделки, права и сохранение старой версии', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2)
  await upload(a, 'unsupported.fbx', table, 415)
  await upload(a, 'table.glb', table, 400, { 'x-rights': 'no' })
  const { id } = await upload(a, 'Стол.glb', table)
  assert.equal((await asset(a, id)).state, 'queued')
  await processAsset(f.db)
  const item = await asset(a, id)
  assert.equal(item.state, 'ready', item.error)
  assert(!item.confirmed)
  await a.call(a.path + '/assets/' + id, { action: 'delete' }, 409)
  assert.deepEqual(item.meta.size, [1400, 750, 800])
  assert.equal(item.meta.slots.length, 3)
  assert.equal((await media(f, a.path, id, 'web', b)).statusCode, 403)
  assert.equal((await media(f, b.path, id, 'web', b)).statusCode, 404)
  assert.equal((await media(f, a.shop, id)).statusCode, 404)
  const glb = await media(f, a.path, id, 'web', a)
  assert(glb.rawPayload.length < table.length)
  assert(!glb.rawPayload.includes(Buffer.from('Столешница')))
  assert((await media(f, a.path, id, 'source', a)).rawPayload.equals(table))
  for (const part of ['poster', 'plan', 'thumb']) {
    const r = await media(f, a.path, id, part, a)
    assert.equal(r.statusCode, 200)
    const image = sharp(r.rawPayload)
    assert.equal((await image.metadata()).format, 'webp')
    if (part !== 'plan') {
      const alpha = (await image.stats()).channels[3]
      assert.equal(alpha.min, 0)
      assert.equal(alpha.max, 255)
    }
  }
  const prod = readyProduct(id)
  a.draft.products.unshift(prod)
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 3 }, 422)
  await calibrate(a, id, identity, [900, 750, 800], 409)
  await calibrate(a, id)
  await processAsset(f.db)
  assert((await asset(a, id)).confirmed)
  await calibrate(a, id, identity, undefined, 409)
  await a.call(a.path + '/site', { action: 'publish', revision: 3 })
  const site = await a.site(),
    o = productItem(site.products[0], site.models, undefined, 'walnut')
  assert.equal(o.y, 0)
  assert.equal(o.slots?.[0], 'walnut')
  const project = roomWith(site, [o])
  assert(!problem(project.items[0], project))
  assert.equal((await a.call(a.shop + '/quote', { project })).quote.total, 27050)
  await a.call(
    a.shop + '/quote',
    { project: { ...project, items: [{ ...project.items[0], w: 1300 }] } },
    422,
  )
  await a.call(
    a.shop + '/quote',
    { project: { ...project, items: [{ ...project.items[0], slots: { 5: 'oak' } }] } },
    422,
  )
  assert.equal((await media(f, a.shop, id)).statusCode, 200)
  assert.equal((await media(f, b.shop, id)).statusCode, 404)
  assert.equal((await media(f, a.shop, id, 'source')).statusCode, 404)
  await a.call(a.path + '/assets/' + id, { action: 'archive' }, 409)
  await f.client().call(a.shop + '/submit', await saleReady(f, a, '+79250001001'))
  const saved = f.db.one('SELECT id,lead FROM projects WHERE company=?', a.id)!
  const share = await a.call(a.path + '/leads/' + saved.lead + '/share', { id: saved.id, days: 2 })
  const next = await makeModel(f, a, id)
  assert.equal((await asset(a, next)).previous, id)
  prod.asset = next
  prod.price = 40000
  await publishDraft(a, 3)
  await a.call(a.path + '/assets/' + id, { action: 'archive' })
  assert.equal((await media(f, a.shop, id)).statusCode, 404)
  const old = await f.client().call('project', { key: share.url.split('#')[1] })
  assert.equal(old.quote.total, 25500)
  assert.equal(old.project.items[0].asset, id)
  const read = (target: string, part = 'web') =>
    f.app.inject({
      url: '/api/guest-media/' + old.site.grant + '/' + target + '/' + part,
      headers: { host: f.db.cfg.url.host },
    })
  assert.equal((await read(id)).statusCode, 200)
  assert.equal((await read(id, 'source')).statusCode, 404)
  assert.equal((await read(next)).statusCode, 404)
  await a.call(a.path + '/revoke', { id: share.id })
  assert.equal((await read(id)).statusCode, 410)
})

test('Поворот, масштаб и монтаж проверяются для всей модели, а не для отдельной сетки', async () => {
  const prepared = await prepareGlb(table, {
    rot: [0, 1, 0],
    height: 400,
    offset: 0,
    wall: true,
    scale: 0.8,
  })
  const meta = prepared.meta
  assert('size' in meta)
  assert.deepEqual(meta.size, [640, 600, 1120])
  assert.equal(meta.height, 400)
  const g = geometry(meta.bounds, { ...identity, rot: [1, 0, 0], offset: 10 })
  assert.deepEqual(g.size, [1400, 790, 750])
  assert(Math.abs(g.translation[1] - 390) < 0.01)
  await assert.rejects(prepareGlb(table, { ...identity, scale: 12 }), /Размер/)
})
test('Отказ в тяжёлой геометрии, внешних ресурсах, повреждённых файлах и неверных типах. Отмена и повтор', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const doc = await new NodeIO().readBinary(table)
  const root = doc.getRoot(),
    scene = root.listScenes()[0]
  for (let i = 0; i < 220; i++) scene.addChild(doc.createNode().setMesh(root.listMeshes()[0]))
  const big = Buffer.from(await new NodeIO().writeBinary(doc))
  await assert.rejects(prepareGlb(big), /треугольников/)
  const data = Buffer.from(table)
  const pos = data.indexOf(Buffer.from('"name"'))
  assert(pos > 0)
  data.write('"uri" ', pos)
  await assert.rejects(prepareGlb(data), /Встройте/)
  await upload(a, 'too-big.glb', Buffer.alloc(16 * MiB + 1), 413)
  const { id } = await upload(a, 'bad.glb', table.subarray(0, 40))
  await processAsset(f.db)
  assert.match((await asset(a, id)).error, /GLB/)
  await a.call(a.path + '/assets/' + id, { action: 'retry' })
  await a.call(a.path + '/assets/' + id, { action: 'cancel' })
  assert.equal((await asset(a, id)).bytes, 0)
  await a.call(a.path + '/assets/' + id, { action: 'discard' })
  const picture = await upload(a, 'photo.png', Buffer.from('<svg></svg>'))
  await processAsset(f.db)
  assert.equal((await asset(a, picture.id)).state, 'failed')
  const row = await upload(a, 'next.glb', table)
  const process = processAsset(f.db, async (w, advance) => {
    assert.equal(await processAsset(f.db), false)
    await a.call(a.path + '/assets/' + row.id, { action: 'cancel' })
    assert(!advance(50))
    throw Error('cancel')
  })
  await process
  assert.equal((await asset(a, row.id)).state, 'cancelled')
  assert.equal((await a.site()).name, a.draft.name)
})
test('Фото и видео, чистая веб-версия, диапазоны MP4, кадры, постер и закрытый предпросмотр', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1)
  const image = await upload(a, 'cover.jpg', await testPhoto())
  await processAsset(f.db)
  const video = await upload(a, 'hero.mp4', testMovie())
  await processAsset(f.db)
  const row = await asset(a, video.id)
  assert.equal(row.state, 'ready', row.error)
  assert.equal(row.meta.duration, 2)
  assert.equal(
    (await sharp((await media(f, a.path, image.id, 'web', a)).rawPayload).metadata()).exif,
    undefined,
  )
  const hero = a.draft.blocks[0]
  Object.assign(hero, {
    mode: 'video',
    media: video.id,
    poster: image.id,
    frames: [
      { time: 0, finish: 'ash' },
      { time: 2.5, finish: 'walnut' },
    ],
  })
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(a.path + '/site', { action: 'publish', revision: 3 }, 422)
  hero.frames[1].time = 1
  await a.call(a.path + '/draft', { draft: a.draft, revision: 3 }, 200, {}, 'PUT')
  const preview = await a.call(a.path + '/site', { action: 'preview', revision: 4 })
  const view = await f.client().call('preview', { key: preview.url.split('#')[1] })
  const r = await f.app.inject({
    url: '/api/guest-media/' + view.grant + '/' + video.id + '/web',
    headers: { host: f.db.cfg.url.host, range: 'bytes=0-63' },
  })
  assert.equal(r.statusCode, 206)
  assert.equal(r.rawPayload.length, 64)
  assert.match(r.headers['content-range'] as string, /bytes 0-63/)
  assert.equal((await media(f, a.shop, video.id)).statusCode, 404)
  await a.call(a.path + '/site', { action: 'publish', revision: 4 })
  assert.equal((await media(f, a.shop, video.id, 'web', undefined, 'bytes=9000000-')).statusCode, 416)
  const full = await media(f, a.shop, video.id)
  assert.equal(full.headers['content-type'], 'video/mp4')
  const bytes = full.rawPayload
  for (const range of [
    'bytes=-32',
    'bytes=' + (bytes.length - 32) + '-',
    'bytes=' + (bytes.length - 32) + '-' + bytes.length,
  ]) {
    const tail = await media(f, a.shop, video.id, 'web', undefined, range)
    assert.equal(tail.statusCode, 206)
    assert.equal(
      tail.headers['content-range'],
      `bytes ${bytes.length - 32}-${bytes.length - 1}/${bytes.length}`,
    )
    assert.deepEqual(tail.rawPayload, bytes.subarray(-32))
  }
  for (const range of ['bytes=-0', 'bytes=-', 'bytes=40-20']) {
    const invalid = await media(f, a.shop, video.id, 'web', undefined, range)
    assert.equal(invalid.statusCode, 416)
    assert.equal(invalid.headers['content-range'], 'bytes */' + bytes.length)
  }
  Object.assign(hero, { mode: 'photo', poster: '', media: '', frames: [] })
  await a.call(a.path + '/draft', { draft: a.draft, revision: 4 }, 200, {}, 'PUT')
  for (const id of [image.id, video.id]) {
    await a.call(a.path + '/assets/' + id, { action: 'delete' }, 409)
    await a.call(a.path + '/assets/' + id, { action: 'archive' })
    assert.equal((await media(f, a.shop, id)).statusCode, 200)
  }
})

test('Поворот, привязка, препятствия, настенное крепление, варианты и бюджет комнаты', async () => {
  const { complexity, checkProject } = await import('../src/platform/products')
  const { emptyRoom, uid } = await import('../src/core/model')
  const { snap } = await import('../src/core/placement')
  const prepared = await prepareGlb(table)
  const meta = prepared.meta
  assert('size' in meta)
  const id = 'a'.repeat(32),
    wall = 'b'.repeat(32)
  const models = { [id]: meta, [wall]: { ...meta, wall: true, height: 1200 } }
  const p = readyProduct(id)
  p.variants = [
    { id: 'one', enabled: true, name: 'На полу', sku: 'A', asset: id, extra: 0 },
    { id: 'two', enabled: true, name: 'Навесная', sku: 'B', asset: wall, extra: 200 },
  ]
  const o = productItem(p, models, 'one'),
    v = productItem(p, models, 'two')
  const room = emptyRoom()
  const project = {
    version: 2 as const,
    name: 'Тест',
    company: 'c'.repeat(32),
    release: 1,
    room,
    items: [{ ...o, x: 0, z: 0, angle: 90 }],
  }
  assert(!problem(project.items[0], project))
  assert.match(problem({ ...o, id: uid(), x: 0, z: 0 }, project), /пересекаются/)
  assert.match(problem({ ...o, x: room.w }, project), /границей/)
  assert.match(problem({ ...v, x: 0, z: 0 }, project), /вдоль стены/)
  const mounted = snap({ ...v, x: 0, z: -room.d / 2 + v.d / 2 + 18 }, project)
  assert.equal(mounted.y, 1200)
  assert.equal(mounted.z, -room.d / 2 + 400)
  assert(!problem(mounted, project))
  assert(checkProject({ ...project, items: [...project.items, mounted] }, project.company, [p], models))
  assert.throws(
    () => checkProject({ ...project, items: [{ ...mounted, y: 1300 }] }, project.company, [p], models),
    /крепление/,
  )
  assert(complexity(Array(6).fill(o), { [id]: { ...meta, triangles: 120000 } }))
  assert(!complexity(Array(5).fill(o), { [id]: { ...meta, triangles: 120000, memory: 80 * MiB } }))
})

test('Медиатека защищает чужие файлы и скрытые виджеты, очищает фото и видео без связей', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    other = await f.company(2)
  const image = await upload(a, 'sample.jpg', await testPhoto())
  const path = a.path + '/assets/' + image.id
  await a.call(path, { action: 'delete' }, 409)
  await processAsset(f.db)
  await other.call(other.path + '/assets/' + image.id, { action: 'delete' }, 404)
  const widget = newWidget(true)
  widget.enabled = false
  widget.blocks[1].hidden = true
  widget.blocks[1].entries[0].image = image.id
  a.draft.widgets = [widget]
  await a.call(a.path + '/draft', { draft: a.draft, revision: 2 }, 200, {}, 'PUT')
  await a.call(path, { action: 'delete' }, 409)
  await a.call(path, { action: 'archive' }, 409)
  widget.blocks[1].entries[0].image = ''
  await a.call(a.path + '/draft', { draft: a.draft, revision: 3 }, 200, {}, 'PUT')
  await a.call(path, { action: 'delete' })
  assert.equal((await media(f, a.path, image.id, 'source', a)).statusCode, 404)
  const video = await upload(a, 'video.mp4', testMovie())
  await processAsset(f.db)
  await a.call(a.path + '/assets/' + video.id, { action: 'archive' })
  await a.call(a.path + '/assets/' + video.id, { action: 'delete' })
  assert.equal(await asset(a, video.id), undefined)
})
