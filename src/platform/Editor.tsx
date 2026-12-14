import {createRoot} from 'react-dom/client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {download,list,load,save} from '../core/storage'
import {bindDrafts,freshKey} from '../core/drafts'
import {catalog,family,fixedItem,normalize,resizeSections,capacity} from '../core/catalog'
import {connectEditor,type EditorContext} from '../core/commerce'
import {finishes,uid,type Project,type Item,type Finish} from '../core/model'
import {api,message} from './api'
import {Checkout} from './Checkout'
import {Field,Select,Feedback,External} from './common'
import {axes,axisNames,complexity,blankProject,checkProject,checkItem,dimension,productItem,roomWith} from './products'
import {labelAmount,type Showroom,type Quote} from './schema'
import {photo,picked,roomProject,storefront,type Store} from './shopContext'
import {track,tracking} from './tracking'

type Saved={project:Project;quote:Quote;site:Showroom;lead?:string;id?:string}
export async function openSaved(root:HTMLElement){
  const read=location.pathname==='/project'
  const params=new URLSearchParams(location.search)
  const key=location.hash.slice(1)
  const path='team/'+encodeURIComponent(params.get('company')||'')+'/project/'+encodeURIComponent(params.get('project')||'')
  const data=await api<Saved>(read?'project':path,read?{key}:undefined)
  const s=storefront(data.site,read?key:undefined)
  if(!read){
    s.estimate=(project,signal)=>api(path+'/quote',{project},'POST',signal)
    s.media=(id,part='web')=>'/api/team/'+s.site.company+'/media/'+id+'/'+part+'?project='+data.id
  }
  await openEditor(root,s,data)
}

export async function openEditor(root:HTMLElement,s:Store,saved?:Saved){
  const site=s.site
  const readonly=!!saved&&!saved.lead
  const manager=saved?.lead?{lead:saved.lead,id:saved.id!}:undefined
  const params=new URLSearchParams(location.search)
  const start=params.get('item')
  const product=site.products.find(p=>p.id===start)||(!start?site.products[0]:undefined)
  if(!product&&!saved)throw Error('Этот товар больше недоступен. Перейдите в каталог компании.')
  const initial=!saved&&start&&product?picked(s,product,params):undefined
  const room=params.get('room')
  const project=saved?.project||(room?roomProject(s,room):blankProject(site))
  const validate=(p:Project)=>checkProject(p,site.company,site.products,site.models,true)
  const scope=site.company+(manager?':staff:'+manager.id:readonly?':view':site.preview?':preview':'')
  bindDrafts(scope,project,validate)
  await import('./platform.css')
  document.title=site.name+' · Проект в 3D'
  const test=document.createElement('canvas').getContext('webgl2')
  const fallback=!test||params.has('simple')||location.pathname.endsWith('/form')||!site.preview&&tracking(s).variant==='form'&&!room
  test?.getExtension('WEBGL_lose_context')?.loseContext()
  if(!saved)track(s,'editor',product?.id,project.room.id)
  if(fallback){
    createRoot(root).render(<Simple s={s} initial={initial} project={project} stored={readonly?saved?.quote:undefined} manager={manager}/>)
    return
  }
  const context:EditorContext={
    store:s,initial,manager,readonly,error:'',lines:new WeakMap(),quote:saved?.quote,
    list:Object.fromEntries(site.products.map(p=>{
      const o=productItem(p,site.models)
      return [p.id,{name:p.name,category:p.category,price:labelAmount(p.base),photo:photo(s,p),w:o.w,d:o.d,h:o.h,family:family(o),fixed:fixedItem(o)}]
    })),
    create:(id,v)=>productItem(site.products.find(p=>p.id===id)!,site.models,v),
    capacity:items=>complexity(items,site.models),
    validate:o=>checkItem(o,site.products.find(p=>p.id===o.product)!,site.models),
    checkout:p=><Checkout s={s} project={p} manager={manager} stored={readonly?saved?.quote:undefined}/>,
    track:(kind,product)=>track(s,kind,product,project.room.id),
  }
  connectEditor(context)
  if(saved)project.items.forEach((item,i)=>context.lines.set(item,saved.quote.items[i]))
  const {useStore,get,set,note}=await import('../core/store')
  let timer=0,controller:AbortController|undefined
  function prices(){
    clearTimeout(timer)
    controller?.abort()
    const {p,preview}=get()
    if(readonly)return
    const requests=[...(p.items.length?[p]:[]),...(preview?[roomWith(site,[{...preview,angle:0,x:0,z:0}])]:[])]
    const ac=controller=new AbortController()
    timer=window.setTimeout(async()=>{
      try{
        await Promise.all(requests.map(async(order,i)=>{
          const {quote}=await s.estimate(order,ac.signal)
          if(ac.signal.aborted)return
          if(order===p){
            context.quote=quote
            p.items.forEach((item,j)=>context.lines.set(item,quote.items[j]))
          }else if(preview)context.lines.set(preview,quote.items[0])
        }))
        if(!ac.signal.aborted){context.error='';set({})}
      }catch(e){if(!ac.signal.aborted){context.error=message(e);note(context.error)}}
    },170)
  }
  useStore.subscribe((a,b)=>{
    if(!a.before&&(a.p!==b.p||a.preview!==b.preview||b.before))prices()
    if(a.dialog==='Смета'&&b.dialog!==a.dialog)prices()
  })
  document.documentElement.style.setProperty('--accent',site.accent)
  document.body.style.margin='0'
  await import('../main')
  prices()
  if(site.limited)note('Сейчас доступны просмотр, примерка и сохранение. Приём проектов приостановлен.')
}

function Simple({s,initial,project,stored,manager}:{s:Store;initial?:Item;project:Project;stored?:Quote;manager?:{id:string;lead:string}}){
  const site=s.site
  const [selected,choose]=useState(initial?.product||project.items[0]?.product||site.products[0].id)
  const offer=site.products.find(p=>p.id===selected)!
  const [item,select]=useState(()=>initial||project.items[0]||productItem(offer,site.models))
  const [error,warn]=useState('')
  const [copy,saved]=useState('')
  const model=!!item.asset
  const result=useMemo(()=>{
    try{
      if(stored||project.items.length)return {p:project}
      return {p:roomWith(site,[checkItem(item,offer,site.models)])}
    }catch(e){return {error:message(e)}}
  },[item,project,offer])
  useEffect(()=>{
    if(!result.p||stored||site.preview||!item.product)return
    try{
      const k=history.state?.simple||freshKey('d')
      history.replaceState({...history.state,simple:k},'')
      save(result.p,k)
      saved('Копия сохранена в браузере')
    }catch{saved('Скачайте JSON, чтобы сохранить проект')}
  },[result])
  const fixed=fixedItem(item)
  const chooseItem=(id:string)=>{const p=site.products.find(p=>p.id===id)!;select(productItem(p,site.models));choose(id)}
  return <div className="pf"><main className="pf-main pf-stack">
    <div className="pf-row between"><h1>{site.name}</h1>{!stored&&!site.preview&&<a href={s.base||'/'}>К каталогу</a>}</div>
    <p>Расчёт без 3D · габариты указаны в миллиметрах.</p>
    <div className="pf-split"><section className="pf-card pf-stack">
      {project.items.length?project.items.map(o=><div className="pf-item" key={o.id}><b>{site.products.find(p=>p.id===o.product)?.name}</b>{[o.w,o.h,o.d].join(' × ')} мм · {finishes[o.body][0]}</div>):<>
      <Select label="Изделие" value={selected} on={chooseItem} options={Object.fromEntries(site.products.map(p=>[p.id,p.name+' · '+p.sku]))}/>
      <img style={{objectFit:'contain',height:200,width:'100%'}} src={item.asset?s.media(item.asset,'poster'):photo(s,offer)} alt={offer.name}/>
      {offer.variants.length>0&&<Select label="Вариант" value={item.variant||''} options={Object.fromEntries(offer.variants.map(v=>[v.id,v.name]))} on={v=>select(productItem(offer,site.models,v))}/>}
      {fixed?<b>{[item.w,item.h,item.d].join(' × ')} мм</b>:<div className="pf-thirds">
        {axes.map(a=>{
          const r=dimension(offer,a,item.variant)
          return <Field key={a} label={axisNames[a]} type="number" value={item[a]||''} min={r.min} max={r.max} step={r.step} on={v=>select({...item,[a]:+v})}
            onBlur={()=>{if(item[a]>=r.min&&item[a]<=r.max)select(normalize(item))}} help={r.min+'–'+r.max+' · шаг '+r.step}/>
        })}
      </div>}
      {!fixed&&family(item)==='wardrobe'&&<Field label="Секции" type="number" min={1} max={Math.min(offer.maxSections,capacity(item))} value={item.sections.length} on={v=>select(normalize(resizeSections(item,+v)))}/>}
      {!model&&!offer.variants.find(v=>v.id===item.variant)?.finish&&<Select<string> label="Отделка" value={item.body} on={v=>{
        const f=v as Finish
        select(fixed?productItem(offer,site.models,item.variant,f):{...item,body:f,front:f,doors:item.doors.map(d=>({...d,mat:f}))})
      }} options={Object.fromEntries(offer.finishes.map(f=>[f,finishes[f][0]]))}/>}
      {model&&!offer.variants.find(v=>v.id===item.variant)?.finish&&offer.slots.map(slot=><Select<string> key={slot.index} label={slot.name} value={item.slots?.[slot.index]||''} on={v=>{const slots={...item.slots};if(v)slots[slot.index]=v as Finish;else delete slots[slot.index];select({...item,slots})}} options={{'':'Исходный материал',...Object.fromEntries(slot.finishes.map(f=>[f,finishes[f][0]]))}}/>)}
      </>}
      <small>{copy}</small>
      {result.p&&<button onClick={()=>{download('Проект.json',JSON.stringify(result.p,null,2),'application/json');track(s,'save')}}>Скачать проект JSON</button>}
    </section>
      <section className="pf-card">{result.p?<Checkout s={s} project={result.p} stored={stored} manager={manager}/>:<Feedback error={result.error||error}/>}</section>
    </div>
  </main></div>
}
