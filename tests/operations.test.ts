import test from 'node:test'
import assert from 'node:assert/strict'
import {platform} from './platform-fixture'
import {uid,day} from '../server/config'
import {runJobs,localInbox} from '../server/jobs'
import {processAsset} from '../server/assetWorker'
import {saleDraft} from './requests'
import {upload,table} from './media-fixture'

const reason={reason:'Проверка аварийного режима',confirm:true}
test('Потолок SMS проверяется и в очереди. Снижение предела прерывает повтор, расход и задержка видны оператору',async t=>{
  const f=await platform();t.after(f.close)
  const a=await f.company(1),op=await f.owner(),buyer=f.client(),{db}=f
  const path='control/sms-cap'
  const first=db.usage('sms:all').count
  assert.equal(first,1)
  await op.call(path,{...reason,cap:2},428)
  await op.renew()
  await a.call(path,{...reason,cap:2},401)
  await op.call(path,{...reason,cap:db.cfg.smsCap+1},422)
  await op.call(path,{cap:2},422)
  await op.call(path,{...reason,cap:2})
  const request=a.shop+'/request-code'
  const {id}=await buyer.call(request,await saleDraft(a,'+79559997701'))
  await buyer.call(request,await saleDraft(a,'+79559997702'),429)
  f.tick(3200)
  let attempts=0
  const errors={sms:async()=>{attempts++;throw new Error('confidential transport log')}}
  await runJobs(db,errors,1,'codes')
  assert.equal(db.usage('sms:all').count,2)
  assert.equal(db.usage('sms:'+a.id).count,1)
  await op.call(path,{...reason,cap:0})
  f.tick(6000)
  await runJobs(db,errors,1,'codes')
  assert.equal(attempts,1)
  const job=db.one('SELECT state,id FROM jobs WHERE challenge=?',id)!
  assert.equal(job.state,'failed')
  await op.call('control/retry',{...reason,id:job.id},400)
  const summary=await op.call('control/ops')
  assert.equal(summary.resources[0].sms,1)
  assert.equal(summary.cap,0)
  assert.equal(summary.sms,2)
  assert(!JSON.stringify(summary).includes('confidential'))
  assert(!JSON.stringify(summary).includes('795599977'))
  assert(summary.metrics.some((m:{name:string;maximum:number})=>m.name==='delay:code:sms'&&m.maximum>=3200))
  assert((await op.call('control')).notices.some((n:{title:string})=>n.title==='Расход SMS'))
  await op.call(path,{...reason,cap:3})
  const next=await buyer.call(request,await saleDraft(a,'+79559997703'))
  await f.code(next.id)
  assert.equal(db.usage('sms:all').count,3)
  assert.equal(db.value('SELECT count(*) FROM quota'),0)
  f.tick(day)
  assert.equal(db.usage('sms:all').count,0)
})

test('Устаревший код и закрытый магазин не тратят остаток. Коды обходят очередь обычных сообщений',async t=>{
  const f=await platform();t.after(f.close)
  const a=await f.company(1),buyer=f.client(),{db}=f
  const old=db.enqueue(a.id,'mail',{title:'Старое письмо',address:a.email})
  const request=a.shop+'/request-code',phone='+79109997701'
  const {id}=await buyer.call(request,await saleDraft(a,phone))
  f.tick()
  const fresh=await buyer.call(request,await saleDraft(a,phone))
  await runJobs(db,undefined,2)
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?',old),'queued')
  assert.equal(db.usage('sms:'+a.id).count,1)
  assert(!localInbox(db).some(m=>m.challenge===id))
  assert(localInbox(db).some(m=>m.challenge===fresh.id))
  f.tick()
  const canceled=await buyer.call(request,await saleDraft(a,phone))
  db.run('UPDATE companies SET paused=1 WHERE id=?',a.id)
  await runJobs(db,undefined,2,'codes')
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE challenge=?',canceled.id),'skipped')
  assert.equal(db.usage('sms:'+a.id).count,1)
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?',old),'queued')
  await runJobs(db,undefined,2,'regular')
  assert.equal(db.value<string>('SELECT state FROM jobs WHERE id=?',old),'done')
})

test('Трафик учитывается по проверенному контексту. Запреты и чужие идентификаторы не приписываются другой фабрике',async t=>{
  const f=await platform();t.after(f.close)
  const a=await f.company(1),b=await f.company(2),op=await f.owner(),{db}=f
  const traffic=(id:string)=>db.value("SELECT coalesce(sum(total),0) FROM metrics WHERE name='traffic.bytes' AND company=?",id)
  const before=traffic(a.id),second=traffic(b.id)
  const payload=await f.app.inject({url:'/api/'+a.shop+'/site',headers:{host:db.cfg.url.host}})
  assert.equal(traffic(a.id)-before,payload.rawPayload.length)
  await a.call(b.path,undefined,403)
  const other=uid()
  await a.call('team/'+other,undefined,403)
  assert.equal(traffic(b.id),second)
  assert(!db.one('SELECT 1 FROM metrics WHERE company=?',other))
  const report=await op.call('control/ops')
  assert.equal(report.resources.find((r:{company:string})=>r.company===a.id).traffic,traffic(a.id))
  assert(!report.metrics.some((r:{name:string})=>r.name==='traffic.bytes'))
})

test('Обработка не проходит при блокировке. Ручной повтор сбоя однократен и оставляет след',async t=>{
  const f=await platform();t.after(f.close)
  const a=await f.company(1),op=await f.owner(),{db}=f
  const {id}=await upload(a,'example.glb',table)
  const fail=async()=>{throw new Error('Тестовый сбой')}
  db.run('UPDATE companies SET blocked=1 WHERE id=?',a.id)
  assert.equal(await processAsset(db,fail),false)
  const state=()=>db.value<string>('SELECT state FROM assets WHERE id=?',id)
  assert.equal(state(),'queued')
  db.run('UPDATE companies SET blocked=0 WHERE id=?',a.id)
  assert.equal(await processAsset(db,fail),true)
  assert.equal(state(),'failed')
  const path='control/retry-media'
  await op.call(path,{...reason,id},428)
  await op.renew()
  const ops=await op.call('control/ops')
  assert.equal(ops.media[0].error,'Тестовый сбой')
  assert.equal(ops.resources[0].models,1)
  assert.equal(ops.resources[0].bytes,table.length)
  await op.call(path,{...reason,id})
  await op.call(path,{...reason,id},409)
  assert.equal(state(),'queued')
  assert.equal(db.value("SELECT count(*) FROM audit WHERE action='jobs.retry-media' AND object=?",id),1)
  await processAsset(db)
  assert.equal(state(),'ready')
  assert.equal(db.value('SELECT confirmed FROM assets WHERE id=?',id),null)
})
