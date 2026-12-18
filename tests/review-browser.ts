import type { Page } from 'playwright'
export async function reviewPrices(page: Page) {
  const review = page.locator('[data-price-review]').first()
  await review.or(page.getByText('Состояние сайта обновлено')).first().waitFor()
  if (!(await review.isVisible())) return
  for (const field of await review.getByRole('checkbox').all()) await field.check()
  await review.getByRole('button', { name: 'Выпустить проверенные позиции' }).click()
}
