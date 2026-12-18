import { starter, productSchema, type Product } from './schema'
import { checkProduct } from './products'
import { catalog } from '../core/catalog'
import { finishKeys, type Finish } from '../core/model'
export const template =
  'sku;name;template;unit;width;height;depth;price_rub;thickness_mm;body;front;samples\n' +
  'A-01;Шкаф на три секции;swing;mm;1800;2400;600;48000;18;sand,ash;sand,walnut;D01:sand:,D02:ash:,D03:walnut:\n'
export function comparison(input: string, current: Product[], photos: string[]) {
  const [header, ...lines] = input
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  const products = current.slice(),
    errors: string[] = [],
    changes: string[] = [],
    seen = new Set<string>()
  if (header !== template.split('\n')[0] || !lines.length || lines.length > 300)
    return { errors: ['Нужен заголовок из образца и 1–300 строк'], products, changes }
  const codes = new Map<string, string>()
  const incoming = new Set(lines.map((row) => row.split(';')[0].trim().toUpperCase()))
  for (const p of current)
    if (!incoming.has(p.sku.toUpperCase()))
      for (const m of p.samples ?? []) codes.set(m.code.toUpperCase(), [m.finish, m.photo].join(':'))
  lines.forEach((line, i) => {
    try {
      const fields = line.split(';').map((s) => s.trim())
      const [sku, name, kind, unit, w, h, d, price, t, body, front, samples] = fields
      const key = sku.toUpperCase()
      if (
        fields.length !== 12 ||
        !name ||
        !sku ||
        !Object.hasOwn(catalog, kind) ||
        !['mm', 'cm'].includes(unit) ||
        [w, h, d, t, price].some((x) => !/^\d+$/.test(x))
      )
        throw Error('Проверьте 12 полей, целые числа, единицы и шаблон')
      const matches = current.filter((p) => p.sku.toUpperCase() === key)
      if (
        matches.length > 1 ||
        seen.has(key) ||
        current.some((p) => p.variants.some((v) => v.sku.toUpperCase() === key))
      )
        throw Error('Неоднозначный артикул')
      seen.add(key)
      const old = matches[0]
      if (
        old &&
        (old.template !== kind ||
          old.variants.length ||
          old.status === 'archive' ||
          old.priceMode !== 'fixed')
      )
        throw Error('Смена модели, вариантов, архива или способа расчёта требует ручной проверки')
      const p = structuredClone(old ?? starter(kind))
      p.sku = sku
      p.name = name
      p.price = +price
      p.thickness = +t
      for (const [a, n] of [
        ['w', w],
        ['h', h],
        ['d', d],
      ] as const)
        p[a].value = +n * (unit === 'cm' ? 10 : 1)
      const list = (text: string) => text.split(',') as Finish[]
      p.bodyFinishes = list(body)
      p.frontFinishes = list(front)
      p.finishes = [...new Set([...p.bodyFinishes, ...p.frontFinishes])]
      if (!p.finishes.every((f) => finishKeys.includes(f))) throw Error('Неизвестный материал')
      const refs = samples.split(',').map((x) => x.split(':'))
      if (
        refs.length !== p.finishes.length ||
        new Set(refs.map((x) => x[0].toUpperCase())).size !== refs.length ||
        refs.some((x) => x.length !== 3)
      )
        throw Error('Нужен отдельный код для каждой отделки')
      p.samples = p.finishes.map((finish) => {
        const ref = refs.find((x) => x[1] === finish)
        if (!ref || !ref[0] || (ref[2] && !photos.includes(ref[2])))
          throw Error('Не найден образец или фото из медиатеки')
        const value = [finish, ref[2]].join(':')
        if (codes.has(ref[0].toUpperCase()) && codes.get(ref[0].toUpperCase()) !== value)
          throw Error('Конфликт кода материала')
        codes.set(ref[0].toUpperCase(), value)
        return {
          code: ref[0],
          finish,
          photo: ref[2],
          roles: [
            ...(p.bodyFinishes!.includes(finish) ? ['body' as const] : []),
            ...(p.frontFinishes!.includes(finish) ? ['front' as const] : []),
          ],
        }
      })
      const parsed = productSchema.parse(p)
      checkProduct({ ...parsed, status: 'available' }, {})
      if (old && JSON.stringify(productSchema.parse(old)) === JSON.stringify(parsed)) return
      const describe = (x: Product) =>
        [
          x.name,
          [x.w.value, x.h.value, x.d.value].join(' × ') + ' мм',
          (x.thickness ?? 'по модели') + (x.thickness ? ' мм' : ''),
          x.price + ' ₽',
          x.samples
            ?.map(
              (m) => m.code + ' ' + m.finish + ' ' + m.roles.join('/') + (m.photo ? ' #' + m.photo : ''),
            )
            .join(', ') || x.finishes.join(', '),
        ].join(' · ')
      changes.push(sku + ' · ' + (old ? describe(old) : 'новый черновик') + ' → ' + describe(parsed))
      if (old) products[current.indexOf(old)] = parsed
      else products.push(parsed)
    } catch (e) {
      errors.push(
        'Строка ' + (i + 2) + ' · ' + (e instanceof Error ? e.message.slice(0, 160) : 'Неверные данные'),
      )
    }
  })
  if (products.length > 300) errors.push('В каталоге будет более 300 изделий')
  return { errors, changes, products }
}
