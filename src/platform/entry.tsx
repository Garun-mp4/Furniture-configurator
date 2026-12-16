import '@fontsource-variable/inter/index.css'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { api, message, type Info } from './api'
import { Skeleton } from './Skeleton'
import { Loading } from './common'

const path = location.pathname
if (path === '/business') document.title = 'Forma для мебельных компаний'
const root = document.getElementById('root')!
const splash = createRoot(root.firstElementChild!)
root.firstElementChild!.classList.remove('boot')
root.firstElementChild!.removeAttribute('role')
root.firstElementChild!.removeAttribute('aria-label')
splash.render(<Skeleton full />)
async function bootstrap() {
  const shop = document.documentElement.dataset.shop
  if (path === '/project' || path === '/editor') {
    const { openSaved } = await import('./Editor')
    return openSaved(root)
  }
  if (shop || path === '/preview') {
    const { openShop } = await import('./Shop')
    return openShop(root, shop)
  }
  await import('./platform.css')
  const info = await api<Info>('info')
  const app = createRoot(root)
  if (path === '/data') {
    const { DataPage } = await import('./subject')
    app.render(
      <div className="pf">
        <DataPage />
      </div>,
    )
    return
  }
  if (path === '/payment/local' && info.local) {
    const { LocalPayment } = await import('./Billing')
    app.render(
      <div className="pf">
        <LocalPayment />
      </div>,
    )
    return
  }
  if (path === '/control') {
    const { Control } = await import('./Control')
    app.render(
      <div className="pf">
        <Control info={info} />
      </div>,
    )
    return
  }
  if (path === '/business') {
    const { Marketing } = await import('./Marketing')
    app.render(
      <div className="pf">
        <Marketing info={info} />
      </div>,
    )
    return
  }
  const { Office } = await import('./Office')
  app.render(
    <div className="pf">
      <Office info={info} />
    </div>,
  )
}
bootstrap()
  .finally(() => splash.unmount())
  .catch(async (e) => {
    await import('./platform.css')
    createRoot(root).render(
      <div className="pf">
        <Loading error={e} retry={() => location.reload()} />
      </div>,
    )
  })
