import { expect, test, type Page } from '@playwright/test'
import { ports } from './ports'

// The milestone 2 scenario, end to end, against a real `bun dev` (providers are live).
async function addFromProvider(page: Page, category: string, query: string, title: string) {
  await page.goto(`/${category}`)
  await page.keyboard.press('+')
  await page.getByPlaceholder(/.+/).first().fill(query)
  await expect(page.getByRole('dialog').getByText(title, { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Shift+Enter')
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
}

// Convex prints "functions ready" a moment before queries are served, so wait for one to succeed.
test.beforeAll(async () => {
  await expect
    .poll(
      async () => {
        const response = await fetch(`http://127.0.0.1:${ports.cloud}/api/query`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            path: 'runtime:paletteLibrary',
            args: { text: '', categories: ['movies'] },
            format: 'json',
          }),
        }).catch(() => null)
        const body = (await response?.json().catch(() => null)) as { status?: string } | null
        return body?.status ?? 'unreachable'
      },
      { timeout: 120_000 },
    )
    .toBe('success')
})

test('add a movie, a series and a game, track them, see Activity', async ({ page }) => {
  // A friend recommends a movie: find it, rate it, log a watch.
  await addFromProvider(page, 'movies', 'Arrival', 'Arrival')
  await page.getByRole('button', { name: 'Rate 9 of 10' }).first().click()
  await page.getByRole('button', { name: 'Log watch' }).first().click()
  await expect(page.getByText('Completed').first()).toBeVisible()

  // The completion survives a reload.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Arrival', exact: true })).toBeVisible()
  await expect(page.getByText('Completed').first()).toBeVisible()

  // Partner asks what to watch: a series, one episode marked.
  await addFromProvider(page, 'series', 'Severance', 'Severance')
  await page
    .getByRole('button', { name: /^Mark (S\d+ )?E\d+ watched$/ })
    .first()
    .click()
  await expect(page.getByRole('region', { name: 'History' }).getByText('Episodes', { exact: true })).toBeVisible()

  // Finish a game and review it: Steam doesn't have Pokémon Yellow, the broader games lookup does.
  await addFromProvider(page, 'games', 'Pokémon Yellow', 'Pokémon Yellow')
  await page.getByRole('button', { name: 'Log finish' }).first().click()
  await expect(page.getByText('Completed').first()).toBeVisible()

  // Activity shows what happened.
  await page.goto('/activity')
  await expect(page.getByText('Arrival').first()).toBeVisible()
  await expect(page.getByText('Pokémon Yellow').first()).toBeVisible()
})
