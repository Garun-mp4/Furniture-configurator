const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')

if (icon) {
  const darkTheme = window.matchMedia('(prefers-color-scheme: dark)')
  const defaultIcon = icon.href
  const updateIcon = () => {
    icon.href = darkTheme.matches ? '/mark-light.svg' : defaultIcon
  }

  updateIcon()
  darkTheme.addEventListener('change', updateIcon)
}
