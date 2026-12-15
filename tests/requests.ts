import { uid } from '../server/config'
import type { Platform } from './platform-fixture'
export type Shop = Awaited<ReturnType<Platform['company']>>
export async function saleDraft(a: Shop, phone: string) {
  const project = await a.project()
  const r = await a.call(a.shop + '/quote', { project })
  return {
    project,
    signature: r.signature,
    phone,
    city: a.draft.zones[0].id,
    consent: true,
    consentVersion: r.quote.release,
    track: { session: uid(), projectId: uid() },
  }
}
export async function saleReady(f: Platform, a: Shop, phone: string) {
  const data = await saleDraft(a, phone)
  const buyer = f.client()
  const { id } = await buyer.call(a.shop + '/request-code', data)
  const { proof } = await buyer.call(a.shop + '/verify', { id, code: await f.code(id), phone })
  return { ...data, proof, request: uid(), send: true }
}
