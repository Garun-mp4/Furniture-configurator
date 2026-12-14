import {readFileSync,statSync} from 'node:fs'
import {basename} from 'node:path'
import {lookup} from './accounting'
import {config,token,uid} from './config'
import {DB,ensure,Failure} from './db'
import {provision} from './identity'
import {localInbox,runJobs} from './jobs'

async function main(){
  const action=process.argv[2]
  if(action==='key'){process.stdout.write(token()+'\n');return}
  const cfg=config(),db=new DB(cfg)
  try {
    if(action==='document'){
      const [, , ,company,payment,kind,file]=process.argv
      ensure(company&&payment&&file&&['receipt','act','contract','invoice'].includes(kind),'Укажите ID компании, платежа, вид документа и путь к PDF')
      const row=lookup(db,payment,company)
      db.company(company)
      ensure(row.confirmed||kind==='invoice'||kind==='contract','Оплата ещё не подтверждена')
      const stat=statSync(file)
      ensure(stat.isFile()&&stat.size<=10*1024*1024,'Нужен PDF размером не более 10 МБ')
      const body=readFileSync(file)
      ensure(body.subarray(0,5).toString()==='%PDF-'&&body.subarray(-2048).includes('%%EOF'),'Нужен сформированный PDF')
      const id=uid()
      db.tx(()=>{
        db.run("INSERT INTO financial_documents VALUES(?,?,?,?,?,?,?)",id,company,payment,kind,basename(file).slice(0,120),body,db.now)
        db.audit(company,'console','document.add',id,'Приложен документ продавца',{kind,payment})
        db.notice(company,'Добавлен документ','Откройте платёж № '+payment.slice(0,8),'billing',true)
      })
      console.log('Документ добавлен',id);return
    }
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
    throw new Failure('Команды · key, migrate, inbox, owner, recover, document')
  }finally{db.close()}
}
main().catch(e=>{console.error(e instanceof Failure?e.message:'Проверьте конфигурацию и параметры команды');process.exitCode=1})
