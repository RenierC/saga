import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
const ownedQuickAddFixtureIds: string[] = []

test.afterEach(async ({ request }) => {
  const failures: string[] = []
  for (const id of ownedQuickAddFixtureIds.splice(0)) {
    try {
      const response = await request.delete(`/api/libraries/demo/items/${id}`)
      if (response.status() !== 200) failures.push(`${id}: ${response.status()} ${await response.text()}`)
    } catch (error) {
      failures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  expect(failures, 'failed to delete every selected-provider quick-add fixture').toEqual([])
})
const viewports = [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
  })
})

async function settle(page: Page) {
  await expect(page.getByText(/loading…|loading\.\.\./i)).toHaveCount(0)
  await page.evaluate(async () => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))))
}

async function capture(page: Page, name: string, state: string) {
  await settle(page)
  const viewport = page.viewportSize()!
  const layout = await page.evaluate(() => ({
    route: location.pathname + location.search,
    viewport: { width: innerWidth, height: innerHeight },
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    dialog: [...document.querySelectorAll('[role="dialog"]')].filter(el => {
      const r = el.getBoundingClientRect(); const s = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && s.visibility === 'visible' && Number(s.opacity) > 0
    }).map(el => (el.textContent ?? '').trim().slice(0, 300)),
    markers: [...document.querySelectorAll('h1, [role="status"], [role="alert"], .add-form')].filter(el => {
      const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible'
    }).map(el => (el.textContent ?? '').trim().slice(0, 200)),
    loading: /loading…|loading\.\.\./i.test(document.body.innerText),
  }))
  expect(layout.documentWidth, `${name}: no horizontal overflow`).toBe(viewport.width)
  expect(layout.loading, `${name}: settled content`).toBe(false)
  await mkdir(evidenceDir, { recursive: true })
  const screenshot = path.join(evidenceDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, state, screenshot, ...layout }
}

async function openManual(page: Page, title: string) {
  await page.goto('/movies')
  if (await page.getByRole('dialog', { name: 'Command Palette' }).isVisible()) await page.keyboard.press('Escape')
  const search = page.locator('.cmd-input')
  if (!(await search.isVisible())) await page.keyboard.press('+')
  await search.fill(title)
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await page.getByRole('button', { name: 'Add manually' }).click()
  const categoryButtons = page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')
  await expect(categoryButtons).toHaveCount(5)
  await expect(categoryButtons.allTextContents()).resolves.toEqual(['✦Anime', '🎬Movies', '📚Books', '📺Series', '🎮Games'])
  for (const name of ['Anime', 'Movies', 'Books', 'Series', 'Games']) {
    await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name, exact: true })).toBeVisible()
  }
  await expect(categoryButtons.filter({ hasText: 'Movies' })).toHaveClass(/selected/)
  const dialog = page.getByRole('dialog', { name: 'Command Palette' })
  await expect(dialog).toBeVisible()
  const modeTabs = dialog.getByRole('tablist', { name: 'Palette mode' })
  await expect(modeTabs.getByRole('tab')).toHaveCount(2)
  await expect(modeTabs.getByRole('tab', { name: 'Search' })).toBeVisible()
  await expect(modeTabs.getByRole('tab', { name: 'Add' })).toBeVisible()
  await expect(dialog.getByRole('tab', { name: 'Manual entry' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Quick add' })).toBeVisible()
  await expect(page.getByText('Add manually', { exact: true })).toHaveCount(0)
  await page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true }).fill(title)
  await expect(page.getByRole('button', { name: 'Add to library' })).toBeEnabled()
}

test('manual quick-add creates a keyless movie, reloads persisted detail, and remains usable when search is unavailable', async ({ page, request }) => {
  const errors: string[] = []
  const providerRequests: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(`${m.text()} (${m.location().url || 'unknown URL'})`) })
  page.on('pageerror', e => errors.push(`pageerror: ${e.message} (${page.url()})`))
  page.on('request', r => { if (/\/api\/libraries\/[^/]+\/items\/[^/?]+\/enrich(?:\?|$)/i.test(r.url())) providerRequests.push(`${r.method()} ${r.url()}`) })
  const title = `Acceptance Manual Movie ${Date.now()}`
  const captures: Array<Record<string, unknown>> = []
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await openManual(page, title)
    providerRequests.length = 0
    const categories = page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')
    await expect(categories).toHaveCount(5)
    await expect(categories.filter({ hasText: 'Movies' })).toHaveClass(/selected/)
    expect(await categories.allTextContents()).toEqual(['✦Anime', '🎬Movies', '📚Books', '📺Series', '🎮Games'])
    if (viewport.width === 390) {
      const rows = await categories.evaluateAll(buttons => buttons.map(button => {
        const rect = button.getBoundingClientRect()
        return { top: Math.round(rect.top), left: rect.left, right: rect.right }
      }))
      expect(new Set(rows.map(row => row.top)).size).toBe(2)
      expect(rows.slice(0, 3).every(row => row.top === rows[0].top)).toBe(true)
      expect(rows.slice(3).every(row => row.top === rows[3].top)).toBe(true)
      expect(rows[3].top).toBeGreaterThan(rows[0].top)
      expect(rows.every(row => row.left >= 0 && row.right <= viewport.width)).toBe(true)
    }
    await expect(page.getByRole('button', { name: 'Add to library' })).toBeVisible()
    if (viewport.width === 1440) captures.push(await capture(page, 'manual-form-desktop', 'manual form open, Add manually from typed movie title'))
    else captures.push(await capture(page, 'manual-form-phone', 'manual form open, Add manually from typed movie title'))
    const dialog = page.getByRole('dialog', { name: 'Command Palette' })
    await expect(dialog).toContainText('add item')
    await expect(dialog).toContainText('Esc close palette')
    if (viewport.width === 390) {
      const form = page.getByRole('dialog').locator('form.add-form')
      await form.getByRole('spinbutton', { name: 'Year (optional)' }).fill('2021')
      await form.getByRole('combobox', { name: 'Status' }).click()
      await page.getByRole('option', { name: 'Completed' }).click()
      const notes = 'A personal note from manual entry.'
      await form.getByRole('textbox', { name: 'Notes (optional)' }).fill(notes)
      const createdResponsePromise = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/demo/items')
      await form.getByRole('textbox', { name: 'Title', exact: true }).press('Enter')
      const createdBody = await (await createdResponsePromise).json() as { item: { id: string } }
      ownedQuickAddFixtureIds.push(createdBody.item.id)
      await expect(page).toHaveURL(/\/movies\/[A-Za-z0-9_-]+$/)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      const id = page.url().split('/').pop()!
      const api = await request.get(`/api/libraries/demo/items/${id}`)
      expect(api.status()).toBe(200)
      expect(await api.json()).toMatchObject({ item: { id, title, category: 'movies', year: 2021, status: 'completed', notes }, externalIds: [] })
      await expect(page.getByText(notes, { exact: true })).toBeVisible()
      await page.reload()
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      const reloadedApi = await request.get(`/api/libraries/demo/items/${id}`)
      expect(reloadedApi.status()).toBe(200)
      expect(await reloadedApi.json()).toMatchObject({ item: { id, title, category: 'movies', year: 2021, status: 'completed', notes }, externalIds: [] })
      await expect(page.getByText(notes, { exact: true })).toBeVisible()
      await expect(page.getByText(`Added ${title}`, { exact: true })).toHaveCount(0)
      captures.push(await capture(page, 'manual-movie-detail-phone', 'created manual movie detail after reload, loaded branding and no blocking toast'))
    }
  }
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByText('Export works now; import and automatic backups are not available yet.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'JSON' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'CSV' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Choose file…' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Manage backups' })).toBeDisabled()
    if (viewport.width === 390) {
      await page.getByRole('button', { name: 'Manage backups' }).scrollIntoViewIfNeeded()
      await expect(page.getByRole('button', { name: 'Manage backups' })).toBeInViewport()
      await expect(page.getByText('Export works now; import and automatic backups are not available yet.')).toBeInViewport()
    }
    const name = viewport.width === 1440 ? 'settings-data-desktop' : 'settings-data-phone'
    captures.push(await capture(page, name, 'Settings Data section with available exports and unavailable import/backups'))
  }
  expect(providerRequests).toEqual([])
  expect(errors).toEqual([])
  await writeFile(path.join(evidenceDir, 'manual-add-checks.json'), `${JSON.stringify({ captures, providerRequests, consoleErrors: errors, pageErrors: [] }, null, 2)}\n`)

  // Prove successful-empty and unavailable outcomes separately, after the real debounce/request.
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/movies')
  if (await page.getByRole('dialog', { name: 'Command Palette' }).isVisible()) await page.keyboard.press('Escape')
  const emptyInput = page.locator('.cmd-input')
  if (!(await emptyInput.isVisible())) await page.keyboard.press('+')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Movies' }).click()
  const emptyTitle = `Empty fixture ${Date.now()}`
  await page.route('**/api/libraries/demo/resolve**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [], outcomes: ['movies', 'books', 'series', 'anime', 'games'].map(category => ({ category, status: 'success' })) }) }))
  const emptyResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return /\/api\/libraries\/demo\/resolve/.test(url.pathname) && url.searchParams.get('q') === emptyTitle && response.status() === 200
  })
  await emptyInput.fill(emptyTitle)
  await emptyResponse
  await expect(page.getByText('No matches found. Try another search or switch to Manual entry.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  captures.push(await capture(page, 'successful-empty-search-manual-fallback-desktop', 'successful resolver response with empty results; manual fallback visible'))

  const unavailableInput = page.locator('.cmd-input')
  const unavailableTitle = `Unavailable fixture ${Date.now()}`
  const unavailableRequest: string[] = []
  const unavailableConsoleErrors: string[] = []
  page.on('request', request => { if (/\/api\/libraries\/demo\/resolve/.test(request.url())) unavailableRequest.push(`${request.method()} ${request.url()}`) })
  page.on('console', message => { if (message.type() === 'error') unavailableConsoleErrors.push(`${message.text()} (${message.location().url || 'unknown URL'})`) })
  await page.route('**/api/libraries/demo/resolve**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'fixture unavailable' }) }))
  const response503 = page.waitForResponse(response => /\/api\/libraries\/demo\/resolve/.test(response.url()) && response.status() === 503)
  await unavailableInput.fill(unavailableTitle)
  const response = await response503
  expect(response.status()).toBe(503)
  expect(unavailableRequest.length).toBeGreaterThan(0)
  await expect(page.getByRole('status').filter({ hasText: 'Search providers are unavailable.' })).toContainText('Search providers are unavailable.')
  await expect(page.getByRole('button', { name: 'Retry search' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  captures.push(await capture(page, 'unavailable-search-manual-fallback-desktop', 'intercepted 503 resolver response and visible unavailable state with manual fallback'))
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveCount(5)
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio').filter({ hasText: 'Movies' })).toHaveClass(/selected/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toHaveCount(0)
  await writeFile(path.join(evidenceDir, 'manual-add-checks.json'), `${JSON.stringify({ captures, providerRequests, consoleErrors: errors, pageErrors: [], unavailable: { requests: unavailableRequest, responseStatus: response.status(), consoleErrors: unavailableConsoleErrors } }, null, 2)}\n`)
})
test('quick-add preserves the selected second provider identity and retries metadata on the same item', async ({ page, request }) => {
  const errors: Array<{ text: string; url: string }> = []
  const enrichRequests: string[] = []
  const createRequests: string[] = []
  const enrichResponses: Array<{ url: string; status: number }> = []
  page.on('request', req => {
    if (req.method() === 'POST' && /\/api\/libraries\/demo\/items(?:\?|$)/.test(req.url())) createRequests.push(req.url())
    if (/\/items\/[^/]+\/enrich(?:\?|$)/.test(req.url())) enrichRequests.push(req.url())
  })
  page.on('response', response => {
    if (/\/items\/[^/]+\/enrich(?:\?|$)/.test(response.url())) enrichResponses.push({ url: response.url(), status: response.status() })
  })
  page.on('console', message => {
    if (message.type() === 'error') errors.push({ text: message.text(), url: message.location().url })
  })
  page.on('pageerror', error => errors.push({ text: `pageerror: ${error.message}`, url: page.url() }))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/movies')
  await page.keyboard.press('+')
  const input = page.locator('.cmd-input')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Books' }).click()
  const requestPromise = page.waitForResponse(response => /\/api\/libraries\/demo\/resolve/.test(response.url()) && response.status() === 200)
  await input.fill('The Acceptance Atlas')
  await requestPromise
  const firstResult = page.getByRole('button', { name: 'The Acceptance Atlas First Edition Books · 2018 · First Acceptance Author', exact: true })
  const secondResult = page.getByRole('button', { name: 'The Acceptance Atlas Books · 2025 · Acceptance Author', exact: true })
  await expect(firstResult).toBeVisible()
  await expect(secondResult).toBeVisible()
  const resultButtons = page.locator('button.result-item')
  await expect(resultButtons).toHaveCount(2)
  expect(await secondResult.evaluate(element => Array.from(element.parentElement!.querySelectorAll('button.result-item')).indexOf(element))).toBe(1)
  const initialEnrichResponse = page.waitForResponse(response => /\/items\/[^/]+\/enrich/.test(response.url()) && response.request().method() === 'POST')
  const createdResponsePromise = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/demo/items')
  await secondResult.click()
  const createdBody = await (await createdResponsePromise).json() as { item: { id: string } }
  ownedQuickAddFixtureIds.push(createdBody.item.id)
  await expect(page).toHaveURL(/\/books\/[A-Za-z0-9_-]+$/)
  const id = page.url().split('/').pop()!
  const enrichResponse = await initialEnrichResponse
  expect(enrichResponse.status()).toBe(500)
  const expectedEnrichUrl = new URL(enrichResponse.url())
  expect(expectedEnrichUrl.pathname).toBe(`/api/libraries/demo/items/${id}/enrich`)
  await expect(page.getByRole('heading', { name: 'The Acceptance Atlas', exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Metadata unavailable' })).toBeVisible()
  const beforeRetry = await request.get(`/api/libraries/demo/items/${id}`)
  expect(beforeRetry.ok()).toBeTruthy()
  expect(await beforeRetry.json()).toMatchObject({
    item: { id, title: 'The Acceptance Atlas', category: 'books', year: 2025, coverImage: 'https://covers.openlibrary.org/b/id/302-M.jpg', notes: '' },
    externalIds: [{ source: 'openlibrary', externalId: '/works/OL_E2E_ACCEPTANCE_SELECTED', canonicalUrl: 'https://openlibrary.org/works/OL_E2E_ACCEPTANCE_SELECTED' }],
  })
  const beforeList = await request.get('/api/libraries/demo/items?category=books').then(r => r.json()).then((data: { items: Array<{ id: string; title: string }> }) => data.items.filter(item => item.title === 'The Acceptance Atlas'))
  expect(beforeList).toEqual([expect.objectContaining({ id, title: 'The Acceptance Atlas' })])
  expect(createRequests).toHaveLength(1)
  const captures: Array<Record<string, unknown>> = []
  captures.push(await capture(page, 'selected-provider-metadata-unavailable-desktop', 'second Open Library result selected; create persisted and first enrichment failed'))
  await page.getByRole('button', { name: 'Retry metadata' }).click()
  const about = page.locator('details.cmd-detail-reference')
  await about.locator(':scope > summary').click()
  const facts = about.locator('details.cmd-detail-subordinate')
  await facts.getByText('Book facts', { exact: true }).click()
  await expect(facts.getByText('Author', { exact: true })).toBeVisible()
  await expect(facts.getByText('Fixture Author', { exact: true })).toBeVisible()
  const afterRetry = await request.get(`/api/libraries/demo/items/${id}`)
  expect(await afterRetry.json()).toMatchObject({
    item: { id, title: 'The Acceptance Atlas', year: 2025, coverImage: 'https://covers.openlibrary.org/b/id/302-M.jpg', notes: '' },
    externalIds: [{ source: 'openlibrary', externalId: '/works/OL_E2E_ACCEPTANCE_SELECTED', canonicalUrl: 'https://openlibrary.org/works/OL_E2E_ACCEPTANCE_SELECTED' }],
    details: { author: 'Fixture Author', totalPages: 320, publisher: 'Fixture Press', publishedYear: 2025 },
  })
  expect(await request.get('/api/libraries/demo/items?category=books').then(r => r.json()).then((data: { items: Array<{ id: string; title: string }> }) => data.items.filter(item => item.title === 'The Acceptance Atlas' && item.id === id))).toHaveLength(1)
  expect(createRequests).toHaveLength(1)
  expect(enrichRequests.length).toBeGreaterThanOrEqual(3)
  expect(enrichResponses.slice(0, -1).every(response => response.url === enrichResponse.url() && response.status === 500)).toBe(true)
  expect(enrichResponses.at(-1)).toEqual({ url: enrichResponse.url(), status: 200 })
  captures.push(await capture(page, 'selected-provider-metadata-retried-desktop', 'retry metadata completed for the same created provider identity and item'))
  const expected500ConsoleErrors = errors.filter(error => error.text === 'Failed to load resource: the server responded with a status of 500 (Internal Server Error)' && error.url === enrichResponse.url())
  expect(errors).toEqual(expected500ConsoleErrors)
  expect(expected500ConsoleErrors).toHaveLength(enrichResponses.filter(response => response.status === 500).length)
  await writeFile(path.join(evidenceDir, 'selected-provider-quick-add-checks.json'), `${JSON.stringify({ itemId: id, createdItemRequests: createRequests, enrichResponses, selected: { source: 'openlibrary', externalId: '/works/OL_E2E_ACCEPTANCE_SELECTED', canonicalUrl: 'https://openlibrary.org/works/OL_E2E_ACCEPTANCE_SELECTED', year: 2025, coverImage: 'https://covers.openlibrary.org/b/id/302-M.jpg' }, metadataRetry: 'passed', captures, consoleErrors: errors }, null, 2)}\n`)
})

test('a lost response after gateway commit retries the same idempotent create', async ({ page, request }) => {
  const title = `Acceptance Lost Response Movie ${Date.now()}`
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(`${m.text()} (${m.location().url || 'unknown URL'})`) })
  page.on('pageerror', e => errors.push(`pageerror: ${e.message} (${page.url()})`))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openManual(page, title)
  const keys: string[] = []
  let committedId: string | undefined
  await page.route('**/api/libraries/demo/items', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    const key = route.request().headers()['idempotency-key']
    keys.push(key ?? '')
    const response = await route.fetch()
    const body = await response.json() as { item: { id: string } }
    committedId = body.item.id
    if (!ownedQuickAddFixtureIds.includes(body.item.id)) ownedQuickAddFixtureIds.push(body.item.id)
    expect(response.status()).toBe(201)
    if (keys.length === 1) return route.abort('failed')
    if (keys.length === 2) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'fixture dropped retry response' }) })
    return route.fulfill({ response })
  })
  await page.getByRole('button', { name: 'Add to library' }).click()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page).toHaveURL(new RegExp(`/movies/${committedId}$`))
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  expect(keys).toHaveLength(3)
  expect(keys[0]).toBeTruthy()
  expect(new Set(keys)).toEqual(new Set([keys[0]]))
  const listResponse = await request.get(`/api/libraries/demo/items?category=movies`)
  expect(listResponse.ok()).toBeTruthy()
  const { items } = await listResponse.json() as { items: Array<{ id: string; title: string }> }
  expect(items.filter(item => item.title === title)).toHaveLength(1)
  expect(items.find(item => item.title === title)).toMatchObject({ id: committedId, title })
  const itemResponse = await request.get(`/api/libraries/demo/items/${committedId}`)
  expect(itemResponse.ok()).toBeTruthy()
  expect(await itemResponse.json()).toMatchObject({ item: { id: committedId, title, notes: '' }, externalIds: [] })
  expect(errors.filter(error => !/net::ERR_FAILED|status of 503.*\/api\/libraries\/demo\/items/.test(error))).toEqual([])
})
