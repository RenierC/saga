import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
})

test('Cinemeta tracer selects a later movie candidate and preserves exact identity, plot, poster, and notes', async ({ page, request }) => {
  const posterUrl = 'https://images.invalid/dune-2021.jpg'
  await page.route('https://images.invalid/**', route => route.fulfill({ path: 'src/api/fixtures/local-cover.png', contentType: 'image/png' }))
  await page.goto('/movies')
  const updatePayloads: string[] = []
  page.on('request', requestEvent => { if (requestEvent.method() === 'PATCH') updatePayloads.push(requestEvent.postData() ?? '') })
  await page.keyboard.press('Control+n')
  const input = page.getByPlaceholder('Search providers by title…')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Movies' }).click()
  await input.fill('Cinemeta Dune tracer')
  const first = page.getByRole('button', { name: /Dune.*1984/ })
  const selected = page.getByRole('button', { name: /Dune.*2021/ })
  await expect(first).toBeVisible()
  await expect(selected).toBeVisible()
  await selected.click()
  await expect(page).toHaveURL(/\/movies\/[A-Za-z0-9_-]+$/)
  const id = page.url().split('/').pop()!
  await expect(page.getByRole('heading', { name: 'Dune', exact: true })).toBeVisible()
  await expect(page.getByText('A fictional fixture plot.', { exact: true })).toBeVisible()
  await expect.poll(() => page.locator(`img[src="${posterUrl}"]`).first().evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const detail = await request.get(`/api/libraries/demo/items/${id}`)
  const body = await detail.json() as { item: { title: string; year: number; coverImage: string | null; notes: string }; details: Record<string, unknown>; externalIds: Array<{ source: string; externalId: string }> }
  expect(body.item).toMatchObject({ title: 'Dune', year: 2021, coverImage: posterUrl, notes: '' })
  expect(body.externalIds).toContainEqual(expect.objectContaining({ source: 'cinemeta', externalId: 'tt1160419', canonicalUrl: 'https://www.imdb.com/title/tt1160419/' }))
  expect(body.details).toMatchObject({ plot: 'A fictional fixture plot.', director: 'Fixture Director', runtime: 155 })
  await page.getByRole('button', { name: 'Add notes for Dune' }).click()
  await page.getByPlaceholder('Your thoughts...').fill('My private viewing note.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('My private viewing note.', { exact: true })).toBeVisible()
  expect(updatePayloads).toEqual([JSON.stringify({ notes: 'My private viewing note.', rating: null })])
  const savedBeforeReload = await request.get(`/api/libraries/demo/items/${id}`)
  expect(await savedBeforeReload.json()).toMatchObject({ item: { notes: 'My private viewing note.', coverImage: posterUrl } })
  await page.reload()
  await expect(page.getByText('A fictional fixture plot.', { exact: true })).toBeVisible()
  await expect(page.getByText('My private viewing note.', { exact: true })).toBeVisible()
  const retry = await request.post(`/api/libraries/demo/items/${id}/enrich`)
  expect(retry.ok()).toBe(true)
  expect(await retry.json()).toMatchObject({ skipped: true, reason: 'already_enriched' })
  const afterRetry = await request.get(`/api/libraries/demo/items/${id}`)
  expect(await afterRetry.json()).toMatchObject({ item: { notes: 'My private viewing note.', coverImage: posterUrl }, details: { plot: 'A fictional fixture plot.' }, externalIds: [{ externalId: 'tt1160419' }] })
  expect((await request.delete(`/api/libraries/demo/items/${id}`)).ok()).toBe(true)
})

test('searches a seeded movie and opens its detail page', async ({ page, request }) => {
  const title = `E2E Tracer Movie ${Date.now()}`
  const consoleErrors: string[] = []

  page.on('console', message => {
    if (message.type() !== 'error') return
    const location = message.location()
    consoleErrors.push(`${message.text()} (${location.url || 'unknown URL'})`)
  })

  const seedResponse = await request.post('/api/libraries/demo/items', {
    data: { category: 'movies', title },
  })
  expect(seedResponse.ok()).toBe(true)
  const seeded = await seedResponse.json() as { item: { id: string } }

  // Non-empty stored details prevent ItemDetailPage's auto-enrichment effect,
  // keeping this browser test completely provider-free.
  const detailsResponse = await request.post(`/api/libraries/demo/items/${seeded.item.id}/movie-details`, {
    data: { plot: 'Deterministic Playwright fixture.' },
  })
  expect(detailsResponse.ok()).toBe(true)

  await page.goto('/movies')
  const searchTrigger = page.getByRole('button', { name: 'Search your library' })
  await expect(searchTrigger).toBeVisible()
  await searchTrigger.click()

  const searchInput = page.getByPlaceholder('Search your library…')
  await expect(searchInput).toBeVisible()
  await searchInput.fill(title)
  await expect(page.locator('button.result-item').filter({ hasText: title })).toBeVisible()
  await searchInput.press('Enter')

  await expect(page).toHaveURL(new RegExp(`/movies/${seeded.item.id}$`))
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('persists detail tracking status and rating after a fresh load', async ({ page, request }) => {
  const title = `E2E Tracking Movie ${Date.now()}`
  const consoleErrors: string[] = []

  page.on('console', message => {
    if (message.type() !== 'error') return
    const location = message.location()
    consoleErrors.push(`${message.text()} (${location.url || 'unknown URL'})`)
  })

  const seedResponse = await request.post('/api/libraries/demo/items', {
    data: { category: 'movies', title, status: 'watchlist' },
  })
  expect(seedResponse.ok()).toBe(true)
  const seeded = await seedResponse.json() as { item: { id: string } }

  const detailsResponse = await request.post(`/api/libraries/demo/items/${seeded.item.id}/movie-details`, {
    data: { plot: 'Deterministic tracking fixture.' },
  })
  expect(detailsResponse.ok()).toBe(true)

  await page.goto(`/movies/${seeded.item.id}`)
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
  await page.getByRole('button', { name: 'Active', exact: true }).click()
  await expect(page.locator('#root').getByRole('button', { name: 'Active', exact: true })).toBeVisible()

  const rating = page.getByLabel('Personal rating').getByLabel('Set rating to 7 or 8')
  await rating.click({ position: { x: 20, y: 9 } })
  await expect(page.getByLabel('Personal rating').getByText('8', { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.locator('#root').getByRole('button', { name: 'Active', exact: true })).toBeVisible()
  await expect(page.getByLabel('Personal rating').getByText('8', { exact: true })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('opens a book result from the Movies Command Palette on its category route', async ({ page, request }) => {
  const title = `E2E Cross-Category Book ${Date.now()}`
  const consoleErrors: string[] = []

  page.on('console', message => {
    if (message.type() !== 'error') return
    const location = message.location()
    consoleErrors.push(`${message.text()} (${location.url || 'unknown URL'})`)
  })

  const seedResponse = await request.post('/api/libraries/demo/items', {
    data: { category: 'books', title },
  })
  expect(seedResponse.ok()).toBe(true)
  const seeded = await seedResponse.json() as { item: { id: string } }

  const detailsResponse = await request.post(`/api/libraries/demo/items/${seeded.item.id}/book-details`, {
    data: { description: 'Deterministic cross-category fixture.' },
  })
  expect(detailsResponse.ok()).toBe(true)

  await page.goto('/movies')
  const searchTrigger = page.getByRole('button', { name: 'Search your library' })
  await expect(searchTrigger).toBeVisible()
  await searchTrigger.click()

  const searchInput = page.getByPlaceholder('Search your library…')
  await searchInput.fill(title)
  await expect(page.locator('button.result-item').filter({ hasText: title })).toBeVisible()
  await searchInput.press('Enter')

  await expect(page).toHaveURL(new RegExp(`/books/${seeded.item.id}$`))
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('adds and enriches a resolved book with injected provider data', async ({ page, request }) => {
  const title = 'The Deterministic Atlas'
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.goto('/movies')
  await page.keyboard.press('Control+n')
  const input = page.getByPlaceholder('Search providers by title…')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Books' }).click()
  await input.fill(title)
  const selectedResult = page.locator('button.result-item').filter({ has: page.locator('.result-title').getByText(title, { exact: true }) })
  await expect(selectedResult).toBeVisible()
  await selectedResult.click()

  await expect(page).toHaveURL(/\/books\/[A-Za-z0-9_-]+$/)
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()

  const itemsResponse = await request.get('/api/libraries/demo/items?category=books')
  const { items } = await itemsResponse.json() as { items: Array<{ id: string; title: string }> }
  const item = items.find(candidate => candidate.title === title)
  expect(item).toBeDefined()
  const itemResponse = await request.get(`/api/libraries/demo/items/${item?.id}`)
  expect(await itemResponse.json()).toMatchObject({
    externalIds: [{ source: 'openlibrary', externalId: '/works/OL_E2E_FIXTURE' }],
    details: { author: 'Fixture Author', totalPages: 320, publisher: 'Fixture Press' },
  })
  expect(consoleErrors).toEqual([])
})

test('keeps movie detail links and subordinate metadata accessible', async ({ page, request }) => {
  const title = `E2E Detail Contract Movie ${Date.now()}`
  const imdbUrl = 'https://www.imdb.com/title/tt1234567/'
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() !== 'error') return
    const location = message.location()
    consoleErrors.push(`${message.text()} (${location.url || 'unknown URL'})`)
  })

  const seedResponse = await request.post('/api/libraries/demo/items', {
    data: { category: 'movies', title, notes: 'Personal fixture note.' },
  })
  expect(seedResponse.ok()).toBe(true)
  const seeded = await seedResponse.json() as { item: { id: string } }

  const detailsResponse = await request.post(`/api/libraries/demo/items/${seeded.item.id}/movie-details`, {
    data: {
      plot: 'A deterministic movie plot.',
      runtime: 110,
      director: 'Fixture Director',
      genres: ['Drama'],
      imdbRating: 7.1,
    },
  })
  expect(detailsResponse.ok()).toBe(true)
  const externalIdResponse = await request.post(`/api/libraries/demo/items/${seeded.item.id}/external-ids`, {
    data: { source: 'omdb', externalId: 'tt1234567', canonicalUrl: imdbUrl },
  })
  expect(externalIdResponse.ok()).toBe(true)

  await page.goto(`/movies/${seeded.item.id}`)
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /IMDb/ })).toHaveAttribute('href', imdbUrl)
  await expect(page.getByText('Plot', { exact: true })).toBeVisible()
  await expect(page.getByText('Personal note', { exact: true })).toBeVisible()
  await expect(page.getByText('Timeline', { exact: true })).toBeVisible()

  const disclosure = page.locator('details').filter({ has: page.getByText('Facts and cast', { exact: true }) })
  await expect(disclosure).toBeVisible()
  await expect(disclosure).not.toHaveAttribute('open')
  await expect(disclosure.locator('summary')).toBeVisible()
  await disclosure.locator('summary').click()
  await expect(disclosure.getByText('Runtime')).toBeVisible()

  const secondTitle = `E2E Provider-Free Movie ${Date.now()}`
  const secondSeedResponse = await request.post('/api/libraries/demo/items', {
    data: { category: 'movies', title: secondTitle },
  })
  expect(secondSeedResponse.ok()).toBe(true)
  const secondSeeded = await secondSeedResponse.json() as { item: { id: string } }
  const secondDetailsResponse = await request.post(`/api/libraries/demo/items/${secondSeeded.item.id}/movie-details`, {
    data: { plot: 'A deterministic provider-free plot.', runtime: 95 },
  })
  expect(secondDetailsResponse.ok()).toBe(true)

  await page.goto(`/movies/${secondSeeded.item.id}`)
  await expect(page.getByRole('heading', { name: secondTitle, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /IMDb/ })).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
