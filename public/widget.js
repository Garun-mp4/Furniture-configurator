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
    if (
      event.source !== frame.contentWindow ||
      event.origin !== origin ||
      event.data?.type !== 'forma:ready'
    )
      return
    if (status) status.textContent = 'Конфигуратор подключён'
    if (expand && frame.requestFullscreen && document.fullscreenEnabled) expand.hidden = false
    clearInterval(timer)
  }
  window.addEventListener('message', receive)
  frame.addEventListener('load', ping)
  expand?.addEventListener('click', () =>
    frame.requestFullscreen().catch(() => {
      if (status) status.textContent = 'Откройте редактор в отдельной вкладке'
    }),
  )
  const timer = setInterval(ping, 800)
  window.setTimeout(() => {
    clearInterval(timer)
    if (status && status.textContent === 'Подключение…')
      status.textContent = 'Если редактор не открылся, перейдите по ссылке'
  }, 20000)
  ping()
})()
