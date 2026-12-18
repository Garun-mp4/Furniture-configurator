export async function readyToSkip(page) {
  // A modal can be in the DOM while WebGL is still compiling. Keep ordinary action deadlines.
  await page.waitForFunction(
    () =>
      document.querySelector('dialog.guide[open]') &&
      document.querySelector('canvas')?.stats?.().frames > 0,
    undefined,
    { timeout: 30000 },
  )
  const elapsed = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return Math.round(performance.now())
  })
  console.log('Interactive scene and guide, ms', elapsed)
  await page.getByRole('button', { name: 'Пропустить', exact: true }).click()
  await page.locator('dialog.guide[open]').waitFor({ state: 'detached' })
}
