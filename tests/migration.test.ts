import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { draftWriter, bindDrafts, draftPrefix } from '../src/core/drafts'
import { example } from '../src/core/examples'
import { parse } from '../src/core/storage'
import { unpack } from '../src/core/archive'
import { total } from '../src/core/price'

const original = readFileSync('tests/fixtures/demo-v2.json', 'utf8')

test('Эталон 8faed32 · JSON, ZIP и смета старых ссылок', () => {
  const p = parse(original)
  assert.deepEqual(unpack(zipSync({ 'project.json': strToU8(original) }, { level: 0 })), p)
  assert.deepEqual(
    p.items.map((o) => [o.sku, o.w, o.h, o.d]),
    [
      ['swing', 1660, 2400, 600],
      ['desk', 1400, 750, 600],
      ['dresser', 1100, 875, 450],
      ['hanging', 1100, 180, 260],
    ],
  )
  assert.equal(total(p), 144807)
  assert.equal(total(example(new URLSearchParams('room=cabinet&finish=walnut&width=2400'))!), 168174)
  assert.equal(total(example(new URLSearchParams('room=living&finish=walnut'))!), 223670)
})

test('Конфликт вкладок, исходные байты, отдельные компании', () => {
  const map = new Map([['mebel:v1:auto', original]])
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
  } as unknown as Storage
  const p = parse(original)
  const first = draftWriter(storage),
    second = draftWriter(storage)
  first({ ...p, name: 'Первая' })
  const result = second({ ...p, name: 'Вторая' })
  assert(result.forked)
  assert.equal(JSON.parse(storage.getItem('mebel:v1:auto')!).name, 'Первая')
  assert.equal(JSON.parse(storage.getItem('mebel:v1:' + result.key)!).name, 'Вторая')
  assert.equal(storage.getItem('mebel:v1:' + storage.getItem('mebel:v1:original')), original)
  for (const company of ['one', 'two']) {
    bindDrafts(company, p, (x) => x)
    assert.equal(storage.getItem(draftPrefix() + 'auto'), null)
    draftWriter(storage)({ ...p, name: company })
  }
  assert.equal(JSON.parse(storage.getItem('forma:v2:one:auto')!).name, 'one')
})
