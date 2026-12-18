import '@fontsource-variable/inter/index.css'
// Load SaaS styles with the document so a lazy stylesheet cannot block sign-in.
import './platform.css'
import './skeleton.css'
import './channels.css'
import './welcome.css'
import './guide.css'
import './dashboard.css'
import './media.css'
import './crop.css'
import './preview.css'
import './site.css'
import './shop.css'
import '../landing/animations.css'
import './showcase.css'
import './order.css'
import './leads.css'
import { createRoot } from 'react-dom/client'
import { api, type Info } from './api'
import { Skeleton } from './Skeleton'
import { Loading } from './common'

const path = location.pathname
// A second private link can replace only the fragment of an already open tab.
if (
  path === '/project' ||
  (new URLSearchParams(location.search).has('continue') && path.endsWith('/form'))
)
  window.addEventListener('hashchange', () => location.reload())
if (path === '/business') document.title = 'Forma для мебельных компаний'
const root = document.getElementById('root')!
const splash = createRoot(root.firstElementChild!)
root.firstElementChild!.classList.remove('boot')
root.firstElementChild!.removeAttribute('role')
root.firstElementChild!.removeAttribute('aria-label')
splash.render(<Skeleton full />)
async function bootstrap() {
  const shop = document.documentElement.dataset.shop
  if (path === '/project' && new URLSearchParams(location.search).has('offer')) {
    const { Proposal } = await import('./Proposal')
    createRoot(root).render(<Proposal />)
    return
  }
  if (path === '/project' || path === '/editor') {
    const { openSaved } = await import('./Editor')
    return openSaved(root)
  }
  if (shop || path === '/preview') {
    const { openShop } = await import('./Shop')
    return openShop(root, shop)
  }
  const info = await api<Info>('info')
  if (path === '/data') {
    const { DataPage } = await import('./subject')
    createRoot(root).render(
      <div className="pf">
        <DataPage />
      </div>,
    )
    return
  }
  if (path === '/payment/local' && info.local) {
    const { LocalPayment } = await import('./Billing')
    createRoot(root).render(
      <div className="pf">
        <LocalPayment />
      </div>,
    )
    return
  }
  if (path === '/control') {
    const { Control } = await import('./Control')
    createRoot(root).render(
      <div className="pf">
        <Control info={info} />
      </div>,
    )
    return
  }
  if (path === '/business') {
    const { Marketing } = await import('./Marketing')
    createRoot(root).render(
      <div className="pf">
        <Marketing info={info} />
      </div>,
    )
    return
  }
  const { Office } = await import('./Office')
  createRoot(root).render(
    <div className="pf">
      <Office info={info} />
    </div>,
  )
}
// A stale tab can reference chunks from the previous build. Retry only during
// startup, before a form is mounted, and never loop on a blocked resource.
const retryKey = 'forma:startup-retry'
function retryStartup() {
  try {
    if (sessionStorage.getItem(retryKey) === path) return false
    sessionStorage.setItem(retryKey, path)
    location.reload()
    return true
  } catch {
    return false
  }
}
let assetError = false
function failedImport() {
  assetError = true
}
window.addEventListener('vite:preloadError', failedImport)
bootstrap()
  .then(() => {
    try {
      sessionStorage.removeItem(retryKey)
    } catch {
      // Storage may be disabled in an embedded storefront.
    }
  })
  .finally(() => {
    window.removeEventListener('vite:preloadError', failedImport)
    splash.unmount()
  })
  .catch((e) => {
    if (assetError && retryStartup()) return
    const error = assetError
      ? new Error('Не удалось загрузить файлы страницы. Проверьте подключение и повторите попытку.')
      : e
    createRoot(root).render(
      <div className="pf">
        <Loading error={error} retry={() => location.reload()} />
      </div>,
    )
  })
