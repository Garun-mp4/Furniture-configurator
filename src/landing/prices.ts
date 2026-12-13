import { catalog, make } from '../core/catalog'
import { cost } from '../core/price'

export const defaultPrices = Object.fromEntries(
  Object.keys(catalog).map((id) => [id, cost(make(id)).total]),
)
