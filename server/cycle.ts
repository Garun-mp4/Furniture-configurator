import {DB} from './db'
import {runJobs} from './jobs'
import {domainCycle} from './domains'
import {billingCycle} from './renewals'
import {minute} from './config'

export async function cycle(db:DB,max=100){
  await billingCycle(db)
  await domainCycle(db)
  await runJobs(db,undefined,max)
}

export function startWorkers(db:DB){
  const handles:ReturnType<typeof setInterval>[]=[]
  const promises=new Set<Promise<void>>()
  function start(name:string,work:()=>Promise<unknown>,period:number){
    let active=false
    const run=()=>{
      if(active)return
      active=true
      const started=db.now
      const current=work().then(()=>{db.metric('',name,db.now-started)}).catch(()=>{
        db.metric('',name,db.now-started,true)
        if(!db.one('SELECT 1 FROM notices WHERE company IS NULL AND body=? AND created>?',name,db.now-30*minute))db.notice(null,'Проверить фоновую обработку',name,'ops')
        console.error('Ошибка фоновой обработки',name)
      }).finally(()=>{active=false;promises.delete(current)})
      promises.add(current)
    }
    run()
    handles.push(setInterval(run,period))
  }
  start('messages',()=>runJobs(db),1000)
  start('domains',()=>domainCycle(db),minute)
  start('billing',()=>billingCycle(db),15000)
  return async()=>{for(const t of handles)clearInterval(t);await Promise.allSettled([...promises])}
}
