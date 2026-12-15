import assert from 'node:assert/strict'
import test from 'node:test'
import { rights, states, type Mode } from '../server/access'
import type { Company } from '../server/db'
import { initialPolicy } from '../server/config'

test('Единая таблица режимов доступа, приоритет блокировки, паузы и отдельная публикация', () => {
  const policy = { ...initialPolicy(true), id: 1 }
  const published = { published: 1, bonus: 0, review: 'ok' } as Company
  const paid = { paid_once: 1, paid_until: 200 }
  const matrix: Record<Mode, [Partial<Company>, number, boolean, boolean, boolean, boolean]> = {
    draft: [{ published: null }, 0, false, false, false, true],
    trial: [{}, 2, true, true, true, true],
    limit: [{}, 3, true, false, false, false],
    paid: [paid, 3, true, true, false, true],
    grace: [{ paid_once: 1, paid_until: 99, grace_until: 150 }, 3, true, true, false, true],
    expired: [{ paid_once: 1, paid_until: 99, grace_until: 100 }, 0, true, false, false, false],
    blocked: [{ ...paid, blocked: 1 }, 0, false, false, false, false],
  }
  for (const key of Object.keys(states) as Mode[]) {
    const [patch, used, visible, accepting, chargeQuota, edit] = matrix[key]
    const c = { ...published, ...patch }
    const a = rights(c, policy, used, 100)
    assert.equal(a.mode, key)
    assert.deepEqual(
      [
        a.visible,
        a.accepting,
        a.chargeQuota,
        a.edit,
        a.publish,
        a.upload,
        a.manageLeads,
        a.export,
        a.contacts,
        a.unpublish,
      ],
      [visible, accepting, chargeQuota, edit, edit, edit, true, true, true, true],
      key,
    )
    assert(!rights({ ...c, paused: 1 }, policy, used, 100).accepting)
    assert(!rights({ ...c, published: null }, policy, used, 100).accepting)
    assert(!rights({ ...c, deleted: 1 }, policy, used, 100).export)
  }
  assert(!rights({ ...published, review: 'pending' }, policy, 0, 100).accepting)
  assert(rights({ ...published, ...paid, review: 'pending' }, policy, 0, 100).accepting)
})
