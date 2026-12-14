import {config,token} from './config'
import {DB,ensure,Failure} from './db'
import {provision} from './identity'
import {localInbox,runJobs} from './jobs'

async function main(){
  const action=process.argv[2]
  if(action==='key'){process.stdout.write(token()+'\n');return}
  const cfg=config(),db=new DB(cfg)
  try {
    if(action==='migrate'){console.log('Миграции применены. Проверка целостности',db.value('PRAGMA integrity_check'));return}
    if(action==='inbox'){
      ensure(cfg.local,'Ящик доступен только локально')
      await runJobs(db)
      for(const row of localInbox(db))console.log(row.type,row.address||'',row.title,row.code||row.body)
      return
    }
    if(action==='owner'||action==='recover'){
      const email=process.env.FORMA_OWNER_EMAIL,password=process.env.FORMA_OWNER_PASSWORD
      const recovery=action==='recover'?process.env.FORMA_RECOVERY:undefined
      ensure(email&&password&&(action==='owner'||recovery),'Укажите FORMA_OWNER_EMAIL и FORMA_OWNER_PASSWORD. Для восстановления нужен FORMA_RECOVERY.')
      const result=await provision(db,email,password,recovery)
      console.log('Сохраните в менеджере паролей. Одноразовый вывод для настройки TOTP.\n'+result.uri+'\nКлюч восстановления\n'+result.recovery)
      return
    }
    throw new Failure('Команды · key, migrate, inbox, owner, recover')
  }finally{db.close()}
}
main().catch(e=>{console.error(e instanceof Failure?e.message:'Проверьте конфигурацию и параметры команды');process.exitCode=1})
