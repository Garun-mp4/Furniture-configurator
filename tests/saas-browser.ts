import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {chromium,type Page} from 'playwright'
import {server} from '../server/http'
import {DB} from '../server/db'
import {config,token} from '../server/config'
import {runJobs,localInbox} from '../server/jobs'
const root='artifacts/saas'
mkdirSync(root,{recursive:true})
const origin='http://127.0.0.1:3186'
const db=new DB({...config({FORMA_ENV:'test',FORMA_URL:origin,FORMA_KEY:token()}),file:':memory:'})
const app=await server(db)
await app.listen({host:'127.0.0.1',port:3186})
const browser=await chromium.launch({channel:process.env.CHROME||'chrome'})
const errors:string[]=[]
const page=await browser.newPage({viewport:{width:1440,height:940},reducedMotion:'reduce'})
function watch(p:Page){
  p.setDefaultTimeout(9000)
  p.on('dialog',d=>d.accept())
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  p.on('response',r=>{if(r.status()>=400&&r.status()!==401)console.log(r.status(),new URL(r.url()).pathname)})
  p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('401')){console.log(m.text().slice(0,200));errors.push(m.text())}})
}
watch(page)
const button=(name:string,p=page)=>p.getByRole('button',{name,exact:true})
const click=(name:string,p=page)=>button(name,p).click()
const fill=(name:string,value:string,p=page)=>p.getByLabel(name,{exact:true}).fill(value)
async function shot(name:string,p=page){
  await p.evaluate(()=>document.fonts.ready)
  await p.screenshot({path:root+'/'+name+'.png'})
  const flow=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth])
  assert(flow[0]>=flow[1],name+' overflow '+flow)
}
async function code(type:string){
  await runJobs(db)
  const value=localInbox(db).find(x=>x.type===type)?.code
  assert(value)
  return value
}
try{
  await page.goto(origin+'/business')
  await page.getByText('Создать витрину').waitFor()
  await shot('business')
  await page.getByText('Создать витрину').click()
  const email='join@example.test'
  await fill('Электронная почта',email);await fill('Пароль',token())
  await page.getByRole('checkbox').check()
  await click('Зарегистрироваться')
  await fill('Название компании','Мастерская дерева')
  await page.getByPlaceholder('mebel').fill('master-test')
  await page.getByRole('checkbox').check()
  await click('Сохранить и продолжить')
  await page.getByText('Как вас найдут покупатели').waitFor()
  await click('Подтвердить контакты')
  await click('Отправить письмо')
  await page.getByLabel('Код из письма').waitFor()
  await fill('Код из письма',await code('mail'))
  await click('Подтвердить')
  await button('Изменить').first().waitFor()
  await fill('Телефон +7','+79001112233')
  await click('Получить SMS')
  await page.getByLabel('Код из SMS').waitFor()
  await fill('Код из SMS',await code('sms'))
  await click('Подтвердить')
  await button('Изменить').nth(1).waitFor()
  await click('Настройка витрины')
  await fill('Рабочий телефон','+79001112233')
  await fill('Почта для клиентов',email)
  await click('Далее');await click('Добавить зону')
  await click('Далее')
  await fill('Согласие на обработку персональных данных','Тестовое согласие на обработку для расчёта мебели')
  await fill('Политика конфиденциальности','Локальная проверка согласия без реальных данных')
  await page.getByText('Черновик сохранён').waitFor()
  await page.reload()
  assert.equal(await page.getByLabel('Рабочий телефон').inputValue(),'+79001112233')
  await click('Каталог и цены')
  await shot('catalog')
  await click('Создать товар')
  await page.getByLabel('Цена, ₽',{exact:true}).fill('48000')
  await click('Проверить цену')
  await page.getByText('48 000 ₽',{exact:false}).first().waitFor()
  await click('Сделать доступным')
  await page.getByText('Все товары',{exact:true}).waitFor({state:'hidden'})
  await click('Настройка витрины')
  await click('К проверке')
  await click('Проверить ещё раз')
  await page.getByText('Обязательные поля заполнены').waitFor()
  await shot('publish')
  await click('Опубликовать')
  await page.getByText('Перейти на сайт').waitFor()
  await click('Обзор')
  await shot('office')
  await page.goto(origin+'/s/master-test')
  await page.locator('h1').waitFor()
  await page.waitForFunction(()=>document.querySelector<HTMLCanvasElement>('canvas')?.style.opacity==='1')
  await shot('shop')
  for(const [width,height] of [[360,740],[740,360],[768,1024],[1440,940]]){
    await page.setViewportSize({width,height})
    await shot('shop-'+width)
  }
  assert.deepEqual(errors,[])
  console.log('PASS registration, OTP, resume, tested price, publication, storefront WebGL, widths 360–1440')
}catch(e){
  console.log((await page.locator('body').innerText()).slice(0,1000));await page.screenshot({path:root+'/failed.png'})
  throw e
}finally{await browser.close();await app.close();db.close()}
