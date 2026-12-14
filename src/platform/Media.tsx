import {useQuery,type Workplace} from './api'
import {Check,Select} from './common'
import {FinishPicker} from './Catalog'
import type {ModelMeta,Product} from './schema'
export type Asset={id:string;name:string;kind:'glb'|'image'|'video';created:number;state:string;bytes:number;meta:ModelMeta;error:string|null;previous:string|null;archived:number|null;confirmed:number|null}
export function AssetField({w,label,kind,value,on}:{w:Pick<Workplace,'path'|'go'>;label:string;kind:Asset['kind'];value:string;on:(v:string)=>void}){
  const q=useQuery<Asset[]>(w.path+'/assets')
  const rows=q.data?.filter(a=>a.kind===kind&&!a.archived&&a.state==='ready'&&(kind!=='glb'||a.confirmed))||[]
  return <div className="pf-toolbar"><Select label={label} value={value} on={on} options={{'':q.busy?'Проверяем файлы…':'Не выбрано',...(value?{[value]:'Недоступен · '+value.slice(0,6)}:{}),...Object.fromEntries(rows.map(a=>[a.id,a.name+' · '+a.id.slice(0,6)]))}}/>
    <button onClick={()=>w.go('media')}>Медиатека</button></div>
}
export function ModelSlots({w,product:p,change}:{w:Workplace;product:Product;change:(patch:Partial<Product>)=>void}){
  const q=useQuery<Asset[]>(w.path+'/assets')
  const model=q.data?.find(a=>a.id===p.asset)
  if(!model)return <p>Сначала выберите подготовленную модель.</p>
  return <div className="pf-stack"><h3>Материалы модели</h3>
    <p>У частей с одним общим материалом цвет меняется вместе. Для независимой замены разделите материалы в 3D-редакторе.</p>
    {model.meta.slots.map((name,index)=>{
      const slot=p.slots.find(s=>s.index===index)
      return <div className="pf-stack" key={index}><Check checked={!!slot} on={enabled=>change({slots:enabled?[...p.slots,{index,name,finishes:p.finishes}]:p.slots.filter(s=>s.index!==index)})}>{name}</Check>
        {slot&&<FinishPicker choices={p.finishes} value={slot.finishes} on={finishes=>change({slots:p.slots.map(s=>s===slot?{...slot,finishes}:s)})}/>}</div>
    })}</div>
}
