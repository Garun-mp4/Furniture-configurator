import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from './platform-fixture'
import { saleReady } from './requests'
import { makeModel } from './media-fixture'

test('К5 · изоляция двух команд, файла, карточки и отчёта после удаления сотрудника', async (t) => {
  const f = await platform()
  t.after(f.close)
  const a = await f.company(1),
    b = await f.company(2),
    manager = await f.register(3),
    editor = await f.register(4)
  for (const [role, u] of [
    ['manager', manager],
    ['editor', editor],
  ] as const)
    await u.call('team/join', await a.call(a.path + '/invite', { email: u.email, role }))
  const model = await makeModel(f, a)
  const { number } = await f.client().call(a.shop + '/submit', await saleReady(f, a, '+79007777771'))
  const card = a.path + '/leads/' + number,
    report = a.path + '/report',
    file = a.path + '/media/' + model + '/poster'
  await manager.call(card)
  assert.equal((await manager.call(report)).contacts, 1)
  for (const u of [editor, b]) for (const path of [card, report]) await u.call(path, undefined, 403)
  await b.call(b.path + '/leads/' + number, undefined, 404)
  for (const u of [manager, b]) await u.call(file, undefined, 403)
  await editor.call(a.path + '/assets')
  await editor.call(a.path + '/site', { action: 'review', revision: 2 }, 403)
  await a.call(a.path + '/members', { action: 'remove', id: manager.id })
  for (const path of [file, card, report]) await manager.call(path, undefined, 403)
})
