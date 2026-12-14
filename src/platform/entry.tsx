import '@fontsource-variable/inter/index.css'
import {createRoot} from 'react-dom/client'
import {useEffect,useState} from 'react'
import {api,message,type Info} from './api'
import {Loading} from './common'

const path=location.pathname
const root=document.getElementById('root')!
async function bootstrap(){
  const shop=document.documentElement.dataset.shop
  if(shop||path==='/preview'){
    const {openShop}=await import('./Shop')
    return openShop(root,shop)
  }
  await import('./platform.css')
  const info=await api<Info>('info')
  const app=createRoot(root)
  if(path==='/business'){
    const {Marketing}=await import('./Account')
    app.render(<div className="pf"><Marketing info={info}/></div>)
    return
  }
  const {Office}=await import('./Office')
  app.render(<div className="pf"><Office info={info}/></div>)
}
bootstrap().catch(async e=>{
  await import('./platform.css')
  createRoot(root).render(<div className="pf"><Loading error={e} retry={()=>location.reload()}/></div>)
})
