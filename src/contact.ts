export const studioName = 'Forma'
export const configurator = '/configurator/'
export const contacts = [
  { name: 'Telegram', label: '@garun_web', url: 'https://t.me/garun_web' },
  { name: 'WhatsApp', label: '+7 996 420-65-69', url: 'https://wa.me/79964206569' },
] as const
export function chatLink(contact: (typeof contacts)[number], project = false) {
  const text = project
    ? 'Здравствуйте! Хочу обсудить проект мебели из конфигуратора. Прикрепляю ZIP с размерами и планом комнаты. Подскажите, пожалуйста, стоимость и сроки.'
    : 'Здравствуйте! Хочу обсудить изготовление мебели по моим размерам.'
  return contact.url + '?text=' + encodeURIComponent(text)
}
