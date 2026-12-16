import './skeleton.css'

function line(width: string, height = 14) {
  return <i style={{ width, height }} />
}
function fields(n: number) {
  return Array.from({ length: n }, (_, i) => (
    <div key={i} className="sk-field">
      {line(i % 2 ? '35%' : '55%', 9)}
      {line(i % 2 ? '62%' : '38%', 14)}
    </div>
  ))
}
function tiles(n = 4) {
  return (
    <div className="sk-tiles">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="sk-box">
          {line('64%')}
          {line('46%', 26)}
          {line('85%', 10)}
        </div>
      ))}
    </div>
  )
}
function lines(n: number) {
  return Array.from({ length: n }, (_, i) => (
    <div key={i} className="sk-row">
      {line('7%', 24)}
      {line(i % 2 ? '35%' : '48%')}
      {line('22%', 12)}
      {line('11%', 17)}
    </div>
  ))
}
function content(tab: string, full: boolean) {
  switch (tab) {
    case 'dashboard':
      return (
        <>
          {tiles()}
          <div className="sk-columns">
            <div className="sk-box">
              {line('55%', 22)}
              {line('24%', 34)}
              {line('80%')}
              <div className="sk-bars">
                {[36, 48, 68, 34, 58, 98, 61, 83, 59, 33, 66, 79].map((h, i) => (
                  <i key={i} style={{ height: h + '%' }} />
                ))}
              </div>
            </div>
            <div className="sk-box">
              {line('61%', 22)}
              {line('100%', 12)}
              {lines(6)}
            </div>
          </div>
        </>
      )
    case 'home':
      return (
        <>
          {tiles()}
          <div className="sk-box">
            {line('36%', 22)}
            {lines(3)}
          </div>
          <div className="sk-box">
            {line('45%', 22)}
            {lines(2)}
          </div>
        </>
      )
    case 'site':
    case 'builder':
      return (
        <>
          {line('55%', 21)}
          <div className="sk-box">
            <div className="sk-row">
              {line('26%', 42)}
              {line('23%', 42)}
              {line('14%', 42)}
            </div>
            <div className="sk-studio">
              <div className="sk-box">
                {lines(1)}
                {line('100%', 325)}
              </div>
              <div className="sk-box">
                {line('82%', 20)}
                {fields(5)}
              </div>
            </div>
          </div>
        </>
      )
    case 'analytics':
      return (
        <>
          {full && (
            <div className="sk-box">
              <div className="sk-columns">{fields(4)}</div>
            </div>
          )}
          {tiles()}
          <div className="sk-box">
            {line('53%', 22)}
            {line('95%')}
          </div>
          <div className="sk-columns">
            <div className="sk-box">{lines(5)}</div>
            <div className="sk-box">{lines(4)}</div>
          </div>
        </>
      )
    case 'media':
    case 'catalog':
    case 'images':
      return (
        <>
          {line('50%', 30)}
          <div className="sk-tiles">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="sk-box">
                {line('100%', 148)}
                {line('70%')}
                {line('42%')}
              </div>
            ))}
          </div>
        </>
      )
    case 'finance':
    case 'ops':
    case 'company':
      return (
        <>
          {tiles(tab === 'ops' ? 3 : 4)}
          <div className="sk-box">
            {line('44%', 24)}
            <div className="sk-columns">{fields(2)}</div>
            {lines(6)}
          </div>
        </>
      )
    case 'billing':
    case 'setup':
    case 'account':
    case 'policy':
    case 'domains':
    case 'privacy':
    case 'connections':
      return (
        <div className="sk-box">
          {line('46%', 24)}
          {line('88%')}
          <div className="sk-columns">{fields(6)}</div>
          {line('32%', 44)}
        </div>
      )
    case 'preview':
      return line('100%', 220)
    case 'shop':
    case 'widget':
    case 'business':
      return (
        <>
          {tab !== 'widget' && lines(1)}
          <div className="sk-columns sk-hero">
            <div className="sk-copy">
              {line('80%', 44)}
              {line('60%', 44)}
              {line('96%')}
              {line('76%')}
              {line('46%', 48)}
            </div>
            {line('100%', 390)}
          </div>
          {tab !== 'widget' && tiles(3)}
        </>
      )
    case 'editor':
      return (
        <div className="sk-studio">
          {line('100%', 500)}
          <div className="sk-box">
            {line('62%', 24)}
            {fields(5)}
          </div>
        </div>
      )
    default:
      return (
        <div className="sk-box">
          {line('41%', 22)}
          <div className="sk-columns">{fields(2)}</div>
          {lines(7)}
        </div>
      )
  }
}
export function Skeleton({ full = false, view }: { full?: boolean; view?: string }) {
  const params = new URLSearchParams(location.search)
  const path = location.pathname
  const panel = path === '/control' || path === '/app'
  const tab =
    view ||
    (panel
      ? path === '/control' && params.has('id')
        ? 'company'
        : params.get('tab') || (path === '/control' ? 'dashboard' : 'home')
      : params.has('widget')
        ? 'widget'
        : params.has('edit') || /\/(edit|editor|form|embed|project)$/.test(path)
          ? 'editor'
          : path === '/business'
            ? 'business'
            : 'shop')
  return (
    <div
      className="pf-skeleton"
      data-full={full}
      data-view={tab}
      role="status"
      aria-label="Загружаем страницу"
    >
      <div aria-hidden className={full && panel ? 'sk-shell' : ''}>
        {full && panel && (
          <div className="sk-menu">
            {line('55%', 25)}
            {line('98%', 42)}
            {Array.from({ length: 8 }, (_, i) => (
              <div className="sk-row" key={i}>
                {line('10%', 20)}
                {line(i % 2 ? '59%' : '75%')}
              </div>
            ))}
          </div>
        )}
        <div className="sk-content">
          {full && panel && (
            <div className="sk-title">
              {line('28%', 12)}
              {line('32%', 32)}
            </div>
          )}
          {content(tab, full)}
        </div>
      </div>
    </div>
  )
}
