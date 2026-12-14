import {config} from './config'
import {DB} from './db'
import {server} from './http'
import {runJobs} from './jobs'
const cfg=config(),db=new DB(cfg)
const app=await server(db)
await app.listen({host:cfg.host,port:cfg.port})
console.log('Forma · '+cfg.mode+' · '+cfg.url.origin+'/business')
let running:Promise<unknown>|undefined
const timer=setInterval(()=>{
  if(!running)running=runJobs(db).catch(()=>console.error('Не удалось обработать очередь')).finally(()=>{running=undefined})
},1000)
async function shutdown(){clearInterval(timer);await app.close();await running;db.close()}
process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown)
