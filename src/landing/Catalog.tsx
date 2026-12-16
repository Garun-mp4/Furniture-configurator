import { useEffect, useState } from 'react'
import { ModelList } from './ShowDialog'
import { catalog } from '../core/products'
import { configurator } from '../contact'

import { collections } from './Sections'
const models = Object.entries(catalog).map(([id, value]) => ({
  id,
  ...value,
  href: configurator + '?model=' + id,
  image: '/models/' + id + '.webp',
  group: collections.findIndex((c) => c.types.includes(value.family)),
}))
export const counts = collections.map((_, i) => models.filter((m) => m.group === i).length)
export function Models({ category }: { category: number }) {
  const [prices, setPrices] = useState<Record<string, number>>()
  useEffect(() => {
    let active = true
    // Leave the editor's pricing module out of the landing page's initial payload.
    import('./prices').then(({ defaultPrices }) => {
      if (active) setPrices(defaultPrices)
    })
    return () => {
      active = false
    }
  }, [])
  return <ModelList category={category} models={models} prices={prices} />
}
