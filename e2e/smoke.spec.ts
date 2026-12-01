import { expect, test, type Page } from '@playwright/test'

// The milestone 2 scenario, end to end, against a real `bun dev` (providers are live; manual entry needs none).
async function addFromProvider(page: Page, category: string, query: string, title: string) {
  await page.goto(`/${category}`)
  await page.keyboard.press('+')
  await page.getByPlaceholder(/.+/).first().fill(query)
  await expect(page.getByRole('dialog').getByText(title, { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
}

test('add a movie, a series and a game, track them, see Activity', async ({ page }) => {
  // A friend recommends a movie: find it, rate it, log a watch.
  await addFromProvider(page, 'movies', 'Arrival', 'Arrival')
  await page.getByRole('button', { name: 'Set rating to 9 or 10' }).click()
  await page.getByRole('button', { name: 'Log watch' }).click()
  await expect(page.getByText('Completed').first()).toBeVisible()

  // The completion survives a reload.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Arrival', exact: true })).toBeVisible()
  await expect(page.getByText('Completed').first()).toBeVisible()

  // Partner asks what to watch: a series, one episode marked.
  await addFromProvider(page, 'series', 'Severance', 'Severance')
  await page
    .getByRole('button', { name: /^Mark next/ })
    .first()
    .click()
  await expect(page.getByText(/^Watched /).first()).toBeVisible()

  // Finish a game and review it: manual entry, no provider needed.
  await page.goto('/games')
  await page.keyboard.press('+')
  await page.getByRole('button', { name: /add manually/i }).click()
  await page.getByLabel(/^Title/).fill('Pokémon Yellow')
  await page.getByRole('combobox', { name: 'Status' }).click()
  await page.getByRole('option', { name: 'Completed' }).click()
  await page.getByRole('button', { name: 'Add to library' }).click()
  await expect(page.getByRole('heading', { name: 'Pokémon Yellow', exact: true })).toBeVisible()

  // Activity shows what happened.
  await page.goto('/activity')
  await expect(page.getByText('Arrival').first()).toBeVisible()
  await expect(page.getByText('Pokémon Yellow').first()).toBeVisible()
})
