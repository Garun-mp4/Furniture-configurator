// Optional host-page helper. The iframe has a normal link fallback without JavaScript.
;(() => {
  const box = document.currentScript?.previousElementSibling
  const frame = box?.querySelector('iframe[data-forma]')
  if (!frame) return
  const origin = new URL(frame.src).origin
  const status = box.querySelector('[data-status]')
  const expand = box.querySelector('[data-expand]')
  const ping = () => frame.contentWindow?.postMessage({ type: 'forma:connect' }, origin)
  function receive(event) {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    if (
      event.data?.type === 'forma:height' &&
      Number.isInteger(event.data.height) &&
      event.data.height > 0
    ) {
      frame.style.height = Math.min(50000, event.data.height) + 'px'
      const fallback = box.querySelector('[data-fallback]')
      if (fallback) fallback.hidden = true
      return
    }
    if (event.data?.type !== 'forma:ready') return
    if (status) status.textContent = 'Конфигуратор подключён'
    if (expand && frame.requestFullscreen && document.fullscreenEnabled) expand.hidden = false
    clearInterval(timer)
    clearTimeout(timeout)
  }
  let timer, timeout
  function connect() {
    clearTimeout(timeout)
    clearInterval(timer)
    timer = setInterval(ping, 800)
    timeout = setTimeout(() => {
      clearInterval(timer)
      if (status && status.textContent === 'Подключение…')
        status.textContent = 'Если редактор не открылся, перейдите по ссылке'
    }, 20000)
    ping()
  }
  window.addEventListener('message', receive)
  // Lazy frames may first load long after the host page.
  frame.addEventListener('load', connect)
  expand?.addEventListener('click', () =>
    frame.requestFullscreen().catch(() => {
      if (status) status.textContent = 'Откройте редактор в отдельной вкладке'
    }),
  )
  connect()
})()
