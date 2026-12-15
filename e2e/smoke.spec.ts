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

/** Finish the item by picking Completed in the status menu: the Count (and its "Log watch") shows only once something
 * is finished. */
async function complete(page: Page) {
  await page
    .getByRole('button', { name: /^Status: / })
    .first()
    .click()
  await page.getByRole('menuitemradio', { name: 'Completed', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Status: Completed' }).first()).toBeVisible()
}

/** One call to the throwaway backend's HTTP API, as the client would make it. */
async function convex(kind: 'query' | 'mutation', path: string, args: object) {
  const response = await fetch(`http://127.0.0.1:${ports.cloud}/api/${kind}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, args, format: 'json' }),
  }).catch(() => null)
  return (await response?.json().catch(() => null)) as { status?: string; value?: unknown } | null
}

// Convex prints "functions ready" a moment before queries are served, so wait for one to succeed.
test.beforeAll(async () => {
  await expect
    .poll(
      async () =>
        (await convex('query', 'library:search', { text: '', categories: ['movies'] }))?.status ?? 'unreachable',
      { timeout: 120_000 },
    )
    .toBe('success')
})

test('add a movie, a series and a game, track them, see Activity', async ({ page }) => {
  // A friend recommends a movie: find it, rate it, finish it, then watch it again.
  await addFromProvider(page, 'movies', 'Arrival', 'Arrival')
  await page.getByRole('radio', { name: '9 of 10' }).first().click()
  await expect(page.getByRole('button', { name: /^Watched / })).toHaveCount(0)
  await complete(page)
  await page.getByRole('button', { name: 'Log watch' }).first().click()
  await expect(page.getByRole('button', { name: 'Watched 2 times. Type a number' }).first()).toBeVisible()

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
  await complete(page)
  await expect(page.getByRole('button', { name: 'Log finish' }).first()).toBeVisible()

  // Activity shows what happened.
  await page.goto('/activity')
  await expect(page.getByText('Arrival').first()).toBeVisible()
  await expect(page.getByText('Pokémon Yellow').first()).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })

  test('the daily loop: open an item, change its status, mark an episode, see it in Activity', async ({ page }) => {
    // An anime already on the watchlist (added by hand, so no provider is involved).
    const added = await convex('mutation', 'items:create', {
      category: 'anime',
      title: 'Frieren',
      details: { category: 'anime', totalEpisodes: 28 },
    })
    expect(added?.status).toBe('success')

    await page.goto('/anime')
    await page.getByRole('link', { name: /Frieren/ }).tap()
    await expect(page.getByRole('heading', { name: 'Frieren', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Status: Watchlist' }).tap()
    await page.getByRole('dialog', { name: 'Status' }).getByRole('button', { name: 'Watching' }).tap()
    await expect(page.getByRole('button', { name: 'Status: Watching' })).toBeVisible()

    // One +1, beside Status.
    await page.getByRole('button', { name: 'Mark E1 watched' }).tap()
    await expect(page.getByRole('button', { name: 'Mark E2 watched' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Activity' }).tap()
    await expect(page).toHaveURL(/\/activity/)
    // The title's row sums up the period in one phrase ("Started, watched E1"), so match inside it.
    await expect(
      page
        .getByRole('button', { name: /Frieren/ })
        .getByText(/watched E1$/i)
        .first(),
    ).toBeVisible()
  })
})
