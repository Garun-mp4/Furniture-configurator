import type { Finish } from './core/model'

// Shared by the two entry points without importing editor code on the landing page.
export const finishes = {
  walnut: 'Орех',
  ash: 'Светлый дуб',
  sand: 'Кашемир',
  graphite: 'Графит',
} as const satisfies Partial<Record<Finish, string>>
export type Sample = keyof typeof finishes
export const samples = Object.keys(finishes) as Sample[]

export const rooms = [
  {
    id: 'living',
    title: 'Гостиная',
    description: 'Закрытый шкаф для вещей и открытые полки для книг. Внизу — комод для мелочей.',
    finish: 'ash',
    alt: 'Светлый дуб, открытые полки и низкий комод',
  },
  {
    id: 'sleep',
    title: 'Спальня',
    description: 'В одной части шкафа — полки и ящики, в другой — штанга для длинной одежды.',
    finish: 'sand',
    alt: 'Шкаф с матовыми фасадами и секцией для одежды',
  },
  {
    id: 'work',
    title: 'Кабинет',
    description: 'Стол между двумя стеллажами. Настенные полки оставляют всю столешницу свободной.',
    finish: 'walnut',
    alt: 'Рабочее место со столом и книжными стеллажами из ореха',
  },
] as const
