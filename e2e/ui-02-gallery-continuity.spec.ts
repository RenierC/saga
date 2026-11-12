import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

type Library = 'demo' | 'personal'
const itemApi = (library: Library) => `/api/libraries/${library}/items`

async function createMovie(request: APIRequestContext, library: Library, title: string, status = 'watchlist') {
  const created = await request.post(itemApi(library), { data: { category: 'movies', title, status } })
  expect(created.status(), await created.text()).toBe(201)
  const id = (await created.json()).item.id as string
  try {
    const details = await request.post(`${itemApi(library)}/${id}/movie-details`, { data: { plot: `Fixture plot for ${title}.` } })
    expect([200, 201], await details.text()).toContain(details.status())
  } catch (error) {
    const cleanup = await request.delete(`${itemApi(library)}/${id}`)
    expect(cleanup.status(), await cleanup.text()).toBe(200)
    throw error
  }
  return id
}

async function removeOwnedItems(request: APIRequestContext, library: Library, ids: string[]) {
  for (const id of ids) {
    const response = await request.delete(`${itemApi(library)}/${id}`)
    expect(response.status(), await response.text()).toBe(200)
  }
}

async function loadWatchlistGallery(page: Page, title: string) {
  await page.setViewportSize({ width: 1000, height: 700 })
  await page.goto('/movies?sort=title&status=watchlist')
  const gallery = page.getByRole('region', { name: 'Gallery results' })
  await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
  const origin = gallery.getByRole('button', { name: new RegExp(title) })
  await expect(origin).toBeVisible()
  const scrollport = page.locator('[data-gallery-scrollport]')
  await scrollport.evaluate(element => { element.scrollTop = element.scrollHeight })
  const before = await scrollport.evaluate(element => ({ top: element.scrollTop, height: element.scrollHeight, client: element.clientHeight }))
  expect(before.top, `fixture gallery did not scroll: ${JSON.stringify(before)}`).toBeGreaterThan(0)
  return { gallery, origin, scrollport, beforeTop: before.top }
}

async function loadWatchlistGalleryByUi(page: Page, title: string) {
  await page.setViewportSize({ width: 1000, height: 700 })
  await page.goto('/movies')
  const gallery = page.getByRole('region', { name: 'Gallery results' })
  await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
  await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
  await expect(page).toHaveURL(/\/movies\?status=watchlist$/)
  await expect(page.getByRole('button', { name: 'Watchlist', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('title')
  await expect(page).toHaveURL(/\/movies\?status=watchlist&sort=title$/)
  await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
  const origin = gallery.getByRole('button', { name: new RegExp(title) })
  await expect(origin).toBeVisible()
  const scrollport = page.locator('[data-gallery-scrollport]')
  await scrollport.evaluate(element => { element.scrollTop = element.scrollHeight })
  const before = await scrollport.evaluate(element => ({ top: element.scrollTop, height: element.scrollHeight, client: element.clientHeight }))
  expect(before.top, `fixture gallery did not scroll: ${JSON.stringify(before)}`).toBeGreaterThan(0)
  return { gallery, origin, scrollport, beforeTop: before.top }
}

async function expectNearbySurvivorFocus(page: Page, scrollport: ReturnType<Page['locator']>, token: string) {
  const gallery = page.getByRole('region', { name: 'Gallery results' })
  await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
  await expect.poll(() => scrollport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  const focused = page.locator(':focus')
  await expect(focused).toHaveAccessibleName(new RegExp(token))
  await expect(focused).toHaveAttribute('type', 'button')
  expect(await focused.evaluate(element => element.closest('[data-gallery-scrollport]') !== null)).toBe(true)
  await expect(page.locator('body')).not.toBeFocused()
}

test('UI-02 changed or deleted gallery origins fall back to nearby survivors with real scroll and focus', async ({ page, request }) => {
  const token = `UI02 fallback ${Date.now()}`
  const ids: string[] = []
  const titles = Array.from({ length: 18 }, (_, index) => `${token} ${String(index).padStart(2, '0')}`)
  let deletedId: string | undefined
  try {
    for (const title of titles) ids.push(await createMovie(request, 'demo', title))
    const changedTargetId = ids[12]
    const deletedTargetId = ids[14]
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })

    let context = await loadWatchlistGallery(page, titles[12])
    await context.origin.click()
    await expect(page.getByRole('heading', { name: titles[12], exact: true })).toBeVisible()
    const statusSave = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith(`/items/${changedTargetId}`))
    await page.getByRole('button', { name: /Watchlist/ }).click()
    await page.getByRole('button', { name: 'Completed', exact: true }).click()
    expect((await statusSave).status()).toBe(200)
    const changedReadback = await request.get(`${itemApi('demo')}/${changedTargetId}`)
    expect(changedReadback.status(), await changedReadback.text()).toBe(200)
    expect((await changedReadback.json()).item.status).toBe('completed')
    await page.getByRole('button', { name: /^Back(?: to gallery)?$/ }).click()
    await expect(page).toHaveURL(/\/movies\?sort=title&status=watchlist$/)
    await expect(context.gallery.getByRole('button', { name: new RegExp(titles[12]) })).toHaveCount(0)
    await expectNearbySurvivorFocus(page, context.scrollport, token)

    context = await loadWatchlistGallery(page, titles[14])
    await context.origin.click()
    await expect(page.getByRole('heading', { name: titles[14], exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Edit details' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
    const confirm = page.getByRole('dialog')
    await expect(confirm).toBeVisible()
    const deletion = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/items/${ids[14]}`))
    await expect(confirm.getByText(/permanently\?/)).toBeVisible()
    await confirm.getByRole('button', { name: 'Remove', exact: true }).click()
    expect((await deletion).status()).toBe(200)
    deletedId = deletedTargetId
    const deletedReadback = await request.get(`${itemApi('demo')}/${deletedId}`)
    expect(deletedReadback.status(), await deletedReadback.text()).toBe(404)
    await expect(page).toHaveURL(/\/movies\?sort=title&status=watchlist$/)
    await expect(context.gallery.getByRole('button', { name: new RegExp(titles[14]) })).toHaveCount(0)
    await expectNearbySurvivorFocus(page, context.scrollport, token)
  } finally {
    const survivors = ids.filter(id => id !== deletedId)
    await removeOwnedItems(request, 'demo', survivors)
  }
})

test('UI-02 gallery continuity does not cross category or active-library contexts', async ({ page, request }) => {
  const token = `UI02 context ${Date.now()}`
  const demoIds: string[] = []
  const personalIds: string[] = []
  const titles = Array.from({ length: 16 }, (_, index) => `${token} ${String(index).padStart(2, '0')}`)
  try {
    for (const title of titles) demoIds.push(await createMovie(request, 'demo', title))
    const personalTitle = `${token} personal survivor`
    personalIds.push(await createMovie(request, 'personal', personalTitle))
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })

    const context = await loadWatchlistGalleryByUi(page, titles[12])
    await context.origin.click()
    await expect(page.getByRole('heading', { name: titles[12], exact: true })).toBeVisible()
    await page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: 'Anime' }).click()
    await expect(page).toHaveURL(/\/anime$/)
    const animeGallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(animeGallery).toHaveAttribute('data-gallery-ready', 'true')
    const animeScrollport = page.locator('[data-gallery-scrollport]')
    await expect.poll(() => animeScrollport.evaluate(element => element.scrollTop)).toBe(0)
    await expect(animeGallery.getByRole('button', { name: new RegExp(token) })).toHaveCount(0)
    await expect(page.locator(':focus')).not.toHaveAccessibleName(new RegExp(token))

    await page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name: 'Movies' }).click()
    await expect(page).toHaveURL('/movies')
    const movieGallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(movieGallery).toHaveAttribute('data-gallery-ready', 'true')
    const movieScrollport = page.locator('[data-gallery-scrollport]')
    await expect.poll(() => movieScrollport.evaluate(element => element.scrollTop)).toBe(0)
    await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
    await expect(page).toHaveURL(/\/movies\?status=watchlist$/)
    await expect(page.getByRole('button', { name: 'Watchlist', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('combobox', { name: 'Sort by' }).selectOption('title')
    await expect(page).toHaveURL(/\/movies\?status=watchlist&sort=title$/)
    await expect(movieGallery).toHaveAttribute('data-gallery-ready', 'true')
    const freshOrigin = movieGallery.getByRole('button', { name: new RegExp(titles[12]) })
    await expect(freshOrigin).toBeVisible()
    await movieScrollport.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect.poll(() => movieScrollport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    await freshOrigin.click()
    await expect(page.getByRole('heading', { name: titles[12], exact: true })).toBeVisible()
    await page.getByRole('navigation', { name: 'Utilities' }).getByRole('link', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await page.getByRole('button', { name: 'Open my library' }).click()
    await expect(page).toHaveURL('/movies')
    const personalGallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(personalGallery).toHaveAttribute('data-gallery-ready', 'true')
    await expect(personalGallery.getByRole('button', { name: new RegExp(personalTitle) })).toBeVisible()
    await expect(personalGallery.getByRole('button', { name: new RegExp(titles[12]) })).toHaveCount(0)
    const personalScrollport = page.locator('[data-gallery-scrollport]')
    await expect.poll(() => personalScrollport.evaluate(element => element.scrollTop)).toBe(0)
    expect(await page.evaluate(() => document.activeElement?.closest('[data-item-id]')?.getAttribute('data-item-id') ?? null)).not.toBe(demoIds[12])
    expect((await request.get(`${itemApi('demo')}/${demoIds[12]}`)).status()).toBe(200)
    const personalReadback = await request.get(`${itemApi('personal')}/${personalIds[0]}`)
    expect(personalReadback.status(), await personalReadback.text()).toBe(200)
    expect((await personalReadback.json()).item.title).toBe(personalTitle)
  } finally {
    await removeOwnedItems(request, 'demo', demoIds)
    await removeOwnedItems(request, 'personal', personalIds)
  }
})

test('UI-02 filtered-empty stays truthful while the unfiltered aggregate is pending and failing', async ({ page, request }) => {
  const title = `UI02 aggregate failure ${Date.now()}`
  const ids: string[] = []
  let aggregateFailures = 0
  let releaseAggregate!: () => void
  const aggregateHeld = new Promise<void>(resolve => { releaseAggregate = resolve })
  let holdAggregate = true
  let filteredResponses = 0
  const fixture503Urls: string[] = []
  const unexpectedConsoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', message => {
    if (message.type() !== 'error') return
    const url = message.location().url
    if (message.text().includes('503') && fixture503Urls.includes(url)) return
    unexpectedConsoleErrors.push(`${message.text()} @ ${url}`)
  })
  page.on('pageerror', error => pageErrors.push(error.message))
  try {
    ids.push(await createMovie(request, 'demo', title))
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })
    await page.route('**/api/libraries/demo/items**', async route => {
      const outgoing = route.request()
      const url = new URL(outgoing.url())
      if (outgoing.method() === 'GET' && url.pathname.endsWith('/items') && url.searchParams.get('category') === 'movies' && url.searchParams.get('status') === 'paused') {
        filteredResponses++
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) })
        return
      }
      if (outgoing.method() === 'GET' && url.pathname.endsWith('/items') && url.searchParams.get('category') === 'movies' && !url.searchParams.has('status')) {
        if (holdAggregate) await aggregateHeld
        aggregateFailures++
        fixture503Urls.push(outgoing.url())
        await route.fulfill({ status: 503, contentType: 'text/plain', body: 'isolated aggregate fixture unavailable' })
        return
      }
      await route.continue()
    })
    await page.goto('/movies?status=paused&sort=title')
    const gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
    await expect(gallery.getByText('No matching items')).toBeVisible()
    expect(filteredResponses).toBeGreaterThan(0)
    await expect(gallery.getByRole('button', { name: 'Clear filter' })).toBeVisible()
    await expect(gallery.getByText('No items yet')).toHaveCount(0)
    await expect(gallery.getByRole('button', { name: 'Add item' })).toHaveCount(0)

    holdAggregate = false
    releaseAggregate()
    await expect.poll(() => aggregateFailures).toBeGreaterThanOrEqual(3)
    await expect(gallery.getByText('No matching items')).toBeVisible()
    await expect(gallery.getByRole('button', { name: 'Clear filter' })).toBeVisible()
    await expect(gallery.getByText('No items yet')).toHaveCount(0)
    await expect(gallery.getByRole('button', { name: 'Add item' })).toHaveCount(0)
    expect(fixture503Urls.length).toBeGreaterThanOrEqual(3)
    for (const value of fixture503Urls) {
      const url = new URL(value)
      expect(url.pathname).toBe('/api/libraries/demo/items')
      expect(url.searchParams.get('category')).toBe('movies')
      expect(url.searchParams.has('status')).toBe(false)
    }
    expect(unexpectedConsoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
  } finally {
    holdAggregate = false
    releaseAggregate()
    await removeOwnedItems(request, 'demo', ids)
  }
})
