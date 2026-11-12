import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = () => path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/episodic-foundation/captures', `attempt-${test.info().repeatEachIndex + 1}`)

let ownedItemId: string | null = null
test.afterEach(async ({ request }) => {
  if (!ownedItemId) return
  const id = ownedItemId
  ownedItemId = null
  const cleanup = await request.delete(`/api/libraries/demo/items/${id}`)
  const body = await cleanup.text()
  await mkdir(evidenceDir(), { recursive: true })
  await writeFile(path.join(evidenceDir(), `cleanup-${test.info().title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`), JSON.stringify({ id, status: cleanup.status(), body }, null, 2))
  expect(cleanup.status(), body).toBe(200)
})

test('episodic foundation series slice preserves sparse actions and responsive readback', async ({ page, request }) => {
  test.setTimeout(120_000) // This journey covers sparse edits, two seasons, undo, retry and responsive states.
  const title = `Episodic Foundation ${Date.now()}`
  const errors: string[] = []
  const actions: Array<Record<string, unknown>> = []
  const captures: Array<Record<string, unknown>> = []
  let itemId: string | null = null
  let failedOnce = false
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('request', outgoing => {
    if (outgoing.method() === 'POST' && outgoing.url().includes(`/items/${itemId}/tracking`)) {
      try { actions.push({ type: 'request', body: outgoing.postDataJSON() }) } catch { /* malformed transport captured by API response */ }
    }
  })

  const created = await request.post('/api/libraries/demo/items', { data: { category: 'series', title, status: 'in_progress' } })
  expect(created.status(), await created.text()).toBe(201)
  itemId = (await created.json()).item.id as string
  ownedItemId = itemId
  const trackingClick = async (button: Locator, expectedStatus = 200) => {
    const responsePromise = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/libraries/demo/items/${itemId}/tracking`)
    await button.click()
    const response = await responsePromise
    expect(response.status(), await response.text()).toBe(expectedStatus)
  }
  try {
    const details = await request.post(`/api/libraries/demo/items/${itemId}/series-details`, { data: { totalSeasons: 2, network: 'Fixture Network', showStatus: 'Ended', description: 'Fictional episodic test fixture.' } })
    expect(details.status(), await details.text()).toBe(201)
    const legacy = await request.post(`/api/libraries/demo/items/${itemId}/series-progress`, { data: { season: 4, episode: 6 } })
    expect(legacy.status(), await legacy.text()).toBe(200)
    const external = await request.post(`/api/libraries/demo/items/${itemId}/external-ids`, { data: { source: 'tvmaze', externalId: '90003', canonicalUrl: 'https://www.tvmaze.com/shows/90003/fixture-series' } })
    expect(external.status(), await external.text()).toBe(201)

    // Supply a partial guide containing the sparse episode targets exercised below.
    await page.route('**/tvmaze/shows/90003/episodes', route => route.fulfill({ json: { episodes: [1, 2, 3, 4, 8].map(number => ({ id: 93000 + number, season: 1, number, name: `Fixture episode ${number}`, airdate: null })).concat([{ id: 94001, season: 2, number: 1, name: 'Fixture season two', airdate: null }]) } }))
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e-library-selected')) {
        localStorage.setItem('saga.library', 'demo')
        sessionStorage.setItem('e2e-library-selected', '1')
      }
    })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/series/${itemId}`)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByText('Saved position S4 · E6 (legacy)')).toBeVisible()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0 of 10')
    await expect(page.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuemax', '10')
    captures.push(await capture(page, 'series-not-tracking-desktop-1440x1000', 'saved scalar displayed as legacy evidence before opt-in'))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      captures.push(await capture(page, `series-ready-${width}`, 'ready multi-season tracker before first action', undefined, '.cmd-tracker'))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : width === 390 ? 844 : 700 })
      const trigger = page.locator('.cmd-status-popover-trigger')
      const axis = await trigger.evaluate(element => ({ status: element.getBoundingClientRect().x, title: document.querySelector('.cmd-detail-title')!.getBoundingClientRect().x }))
      expect(Math.abs(axis.status - axis.title)).toBeLessThan(1)
      await trigger.click()
      await expect(page.getByRole('button', { name: 'Paused', exact: true })).toBeVisible()
      captures.push(await capture(page, `series-status-menu-${width}`, 'status choices open'))
      await page.keyboard.press('Escape')
    }
    await page.setViewportSize({ width: 1440, height: 1000 })

    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0')
    let state = await readTracking(request, itemId)
    expect(state).toMatchObject({ tracked: false, watchedCount: 0, frontier: 0, legacyPosition: { season: 4, episode: 6 }, marks: [] })
    let failFirst = true
    const firstRoute = `**/api/libraries/demo/items/${itemId}/tracking`
    const firstFailure = async (route: import('@playwright/test').Route) => {
      if (failFirst && route.request().method() === 'POST') {
        failFirst = false
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'first action retry fixture' }) })
      } else await route.continue()
    }
    await page.route(firstRoute, firstFailure)
    await trackingClick(page.getByRole('button', { name: 'Mark episode 1 watched' }), 503)
    expect((await readTracking(request, itemId)).tracked).toBe(false)
    const firstActionId = (actions[actions.length - 1]?.body as any)?.actionId
    await trackingClick(page.getByRole('button', { name: `Retry ${firstActionId}` }))
    expect(actions.filter(entry => (entry.body as any)?.actionId === firstActionId)).toHaveLength(2)
    await page.unroute(firstRoute, firstFailure)
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 1')
    state = await readTracking(request, itemId)
    expect(state.marks.map((mark: any) => [mark.seasonKey, mark.episodeNumber])).toEqual([['s:1', 1]])
    await page.reload()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 1')
    actions.push({ type: 'reload-readback', revision: state.revision, marks: state.marks })
    await page.getByRole('button', { name: 'Episodes', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Browse seasons' })).toBeVisible()
    await page.getByRole('button', { name: 'Episode 3', exact: true }).click()
    await trackingClick(page.getByRole('button', { name: 'Only E3', exact: true }))
    state = await readTracking(request, itemId)
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 3])
    await page.getByRole('button', { name: 'Episode 8', exact: true }).click()
    await trackingClick(page.getByRole('button', { name: 'Only E8', exact: true }))
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ watchedCount: 3, frontier: 1 })
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 3, 8])
    await page.getByRole('button', { name: 'Episode 4', exact: true }).click()
    await trackingClick(page.getByRole('button', { name: 'Through E4', exact: true }))
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ watchedCount: 5, frontier: 4 })
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    await page.getByRole('button', { name: 'Episode 2, watched', exact: true }).click()
    await trackingClick(page.getByRole('button', { name: 'Unmark E2' }))
    state = await readTracking(request, itemId)
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 3, 4, 8])
    await trackingClick(page.getByRole('button', { name: 'Undo last action', exact: true }))
    state = await readTracking(request, itemId)
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    await trackingClick(page.getByRole('button', { name: 'Unmark E2' }))
    state = await readTracking(request, itemId)
    expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 3, 4, 8])
    captures.push(await capture(page, 'series-sparse-gap-choices-desktop-1440x1000', 'expanded guide with Only and Through gap choices and watched marks'))

    const beforeBrowse = state.revision
    await page.getByRole('button', { name: 'S2', exact: true }).click()
    await expect(page.getByText('Browsing S2; activate it to change watched episodes.')).toBeVisible()
    await expect(page.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuemax', '10')
    captures.push(await capture(page, 'series-browse-s2-desktop', 'browsing season two while season one remains active'))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 700 })
      captures.push(await capture(page, `series-browse-s2-${width}`, 'browsing season two while season one remains active', undefined, '.cmd-tracker'))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.getByRole('button', { name: 'Episode 1', exact: true }).click()
    state = await readTracking(request, itemId)
    expect(state.revision).toBe(beforeBrowse)
    expect(state.activeRun.activeSeasonKey).toBe('s:1')
    await trackingClick(page.getByRole('button', { name: 'Activate S2' }))
    await expect(page.getByRole('button', { name: 'Undo last action', exact: true })).toHaveCount(0)
    await expect(page.locator('.cmd-tracker-readout')).toContainText('S2 · Episode 0')
    await expect(page.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuemax', '8')
    captures.push(await capture(page, 'series-active-s2-desktop', 'season two activated with its own total'))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 700 })
      captures.push(await capture(page, `series-active-s2-${width}`, 'season two activated with its own total', undefined, '.cmd-tracker'))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ activeRun: { activeSeasonKey: 's:2' }, watchedCount: 0, frontier: 0 })
    await trackingClick(page.getByRole('button', { name: 'Mark episode 1 watched' }))
    state = await readTracking(request, itemId)
    expect(state.marks.some((mark: any) => mark.seasonKey === 's:2' && mark.episodeNumber === 1)).toBe(true)
    await page.getByRole('button', { name: 'S1', exact: true }).click()
    await page.getByRole('button', { name: 'Episode 1, watched', exact: true }).click()
    const inactiveUnmark = page.getByRole('button', { name: 'Unmark E1' })
    await expect(inactiveUnmark).toBeDisabled()
    const inactiveRevision = state.revision
    await inactiveUnmark.evaluate(element => (element as HTMLButtonElement).click())
    state = await readTracking(request, itemId)
    expect(state.revision).toBe(inactiveRevision)
    await trackingClick(page.getByRole('button', { name: 'Activate S1' }))
    await expect(page.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuemax', '10')
    captures.push(await capture(page, 'series-return-s1-desktop', 'returned to season one with its marks'))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 700 })
      captures.push(await capture(page, `series-return-s1-${width}`, 'returned to season one with its marks', undefined, '.cmd-tracker'))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await trackingClick(page.getByRole('button', { name: 'Unmark E1' }))
    state = await readTracking(request, itemId)
    expect(state.marks.some((mark: any) => mark.seasonKey === 's:1' && mark.episodeNumber === 1)).toBe(false)
    await trackingClick(page.getByRole('button', { name: 'Undo last action', exact: true }))
    await page.getByRole('button', { name: 'S2', exact: true }).click()
    await trackingClick(page.getByRole('button', { name: 'Activate S2' }))
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ activeRun: { activeSeasonKey: 's:2' }, watchedCount: 1, frontier: 1 })

    await page.getByRole('button', { name: 'New viewing', exact: true }).click()
    const desktopConfirmation = page.locator('.cmd-tracker-actions').filter({ hasText: 'Start fresh?' })
    await expect(desktopConfirmation).toBeVisible()
    await desktopConfirmation.scrollIntoViewIfNeeded()
    expect(await assertOnscreen(page, desktopConfirmation)).toBe(true)
    captures.push(await capture(page, 'series-new-viewing-confirmation-desktop-1440x1000', 'unfinished viewing requires explicit confirmation', desktopConfirmation))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 700 })
      await desktopConfirmation.scrollIntoViewIfNeeded()
      captures.push(await capture(page, `series-start-confirm-${width}`, 'new viewing confirmation', desktopConfirmation))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await trackingClick(page.getByRole('button', { name: 'Start' }))
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0')
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ activeRun: { sequence: 2, activeSeasonKey: 's:1' }, watchedCount: 0, frontier: 0 })
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : width === 390 ? 844 : 700 })
      const footer = page.locator('.cmd-tracker-actions')
      await footer.scrollIntoViewIfNeeded()
      await expect(footer.getByRole('button', { name: 'Undo new viewing' })).toBeVisible()
      expect(await assertOnscreen(page, footer)).toBe(true)
      captures.push(await capture(page, `series-post-start-undo-${width}`, 'new viewing started; undo available', footer))
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await trackingClick(page.getByRole('button', { name: 'Undo new viewing', exact: true }))
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ activeRun: { sequence: 1, activeSeasonKey: 's:2' }, watchedCount: 1, frontier: 1 })

    await trackingClick(page.getByRole('button', { name: 'Log completion', exact: true }))
    await expect(page.getByLabel('Total times').getByText('Watched once')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo last action', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo completion', exact: true })).toHaveCount(1)
    await trackingClick(page.getByRole('button', { name: 'Log completion', exact: true }))
    await expect(page.getByLabel('Total times').getByText('Watched twice')).toBeVisible()
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ completionCount: 2, explicitCompletionCount: 2 })
    await trackingClick(page.getByRole('button', { name: 'Undo completion', exact: true }))
    await expect(page.getByLabel('Total times').getByText('Watched once')).toBeVisible()
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ completionCount: 1, explicitCompletionCount: 1 })
    await trackingClick(page.getByRole('button', { name: 'Undo completion', exact: true }))
    await expect(page.getByLabel('Total times').getByText('No completions logged')).toBeVisible()
    state = await readTracking(request, itemId)
    expect(state).toMatchObject({ completionCount: 0, explicitCompletionCount: 0 })

    await page.route(`**/api/libraries/demo/items/${itemId}/tracking`, async route => {
      if (!failedOnce && route.request().method() === 'POST') {
        failedOnce = true
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'deterministic retry fixture' }) })
        return
      }
      await route.continue()
    })
    await trackingClick(page.getByRole('button', { name: 'Mark episode 2 watched' }), 503)
    await expect(page.getByRole('alert')).toContainText('HTTP 503')
    const failedActionId = (actions[actions.length - 1]?.body as any)?.actionId
    await trackingClick(page.getByRole('button', { name: /^Retry / }))
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 2')
    const retryIds = actions.filter(entry => (entry.body as any)?.actionId === failedActionId).map(entry => (entry.body as any)?.actionId)
    expect(failedActionId).toBeTruthy()
    expect(retryIds).toEqual([failedActionId, failedActionId])
    await page.unrouteAll()
    state = await readTracking(request, itemId)
    expect(state.marks.some((mark: any) => mark.seasonKey === 's:2' && mark.episodeNumber === 2)).toBe(true)

    await page.setViewportSize({ width: 390, height: 844 })
    captures.push(await capture(page, 'series-tracking-mobile-390x844', 'loaded persisted tracker at mobile width'))
    await page.getByRole('button', { name: 'New viewing', exact: true }).click()
    const mobileConfirmation = page.locator('.cmd-tracker-actions').filter({ hasText: 'Start fresh?' })
    await mobileConfirmation.scrollIntoViewIfNeeded()
    expect(await assertOnscreen(page, mobileConfirmation)).toBe(true)
    captures.push(await capture(page, 'series-new-viewing-confirmation-mobile-390x844', 'unfinished viewing confirmation at mobile width', mobileConfirmation))
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.setViewportSize({ width: 320, height: 740 })
    captures.push(await capture(page, 'series-tracking-mobile-320x740', 'loaded persisted tracker at narrow mobile width', undefined, '.cmd-tracker'))
    expect(errors).toEqual(Array(2).fill('Failed to load resource: the server responded with a status of 503 (Service Unavailable)'))
    const detailReadback = await (await request.get(`/api/libraries/demo/items/${itemId}`)).json() as any
    actions.push({ type: 'final-readback', revision: state.revision, tracking: state, detailProgress: { season: detailReadback.details.season, episode: detailReadback.details.episode }, itemCount: detailReadback.item.consumptionCount })
    await writeFile(path.join(evidenceDir(), 'episodic-series-action-results.json'), `${JSON.stringify({ itemId, fixture: 'Fictional series with partial TVMaze episode guide', captures, actions, expectedConsoleErrors: errors, interpretation: 'Two intentional 503 responses exercise first-action and later-action retry with the same action IDs.' }, null, 2)}\n`)
  } finally {
    await page.unrouteAll().catch(() => undefined)
  }
})

test('ready anime persists its first action', async ({ page, request }) => {
  const title = `Ready anime ${Date.now()}`
  const created = await request.post('/api/libraries/demo/items', { data: { category: 'anime', title } })
  expect(created.status(), await created.text()).toBe(201)
  const id = (await created.json()).item.id as string
  ownedItemId = id
  const details = await request.post(`/api/libraries/demo/items/${id}/anime-details`, { data: { animeType: 'TV', totalEpisodes: 12 } })
  expect(details.status(), await details.text()).toBe(201)
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })
  await page.goto(`/anime/${id}`)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0 of 12')
  expect((await readTracking(request, id)).tracked).toBe(false)
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : width === 390 ? 844 : 700 })
    await expect(page.getByLabel('Total times')).toContainText('No completions logged')
    await page.getByLabel('Total times').scrollIntoViewIfNeeded()
    await capture(page, `anime-ready-zero-${width}`, 'ready anime and completion baseline before first action', page.getByLabel('Total times'))
  }
  const legacy = await request.post(`/api/libraries/demo/test-fixtures/${id}/unknown-count`)
  expect(legacy.status(), await legacy.text()).toBe(200)
  await page.reload()
  await expect(page.getByLabel('Total times')).toContainText('Unknown total')
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : width === 390 ? 844 : 700 })
    await page.getByLabel('Total times').scrollIntoViewIfNeeded()
    await capture(page, `anime-ready-unknown-${width}`, 'legacy unknown completion baseline', page.getByLabel('Total times'))
  }
  await page.getByRole('button', { name: 'Mark episode 1 watched' }).click()
  await expect.poll(async () => (await readTracking(request, id)).frontier).toBe(1)
  await page.reload()
  await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 1 of 12')
  await expect(page.getByLabel('Total times')).toContainText('Unknown total')
})

async function readTracking(request: import('@playwright/test').APIRequestContext, itemId: string) {
  const response = await request.get(`/api/libraries/demo/items/${itemId}/tracking`)
  expect(response.status(), await response.text()).toBe(200)
  return response.json() as Promise<any>
}

async function capture(page: Page, name: string, state: string, visibleGroup?: Locator, elementSelector?: string) {
  await expect(page.getByText(/loading…|loading\.\.\./i)).toHaveCount(0)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)))
    await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
  })
  const viewport = page.viewportSize()!
  const geometry = await page.evaluate(() => ({
    route: location.pathname,
    viewport: { width: innerWidth, height: innerHeight },
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    tracker: (() => {
      const element = document.querySelector('.cmd-tracker')
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    })(),
    dialogs: [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(element => element.getBoundingClientRect().width > 0).map(element => (element.textContent ?? '').slice(0, 250)),
  }))
  expect(geometry.documentWidth, `${name} document overflow`).toBe(viewport.width)
  expect(geometry.bodyWidth, `${name} body overflow`).toBe(viewport.width)
  const requiredGroup = visibleGroup ? await visibleGroup.boundingBox() : undefined
  if (visibleGroup) expect(await assertOnscreen(page, visibleGroup), `${name} required group is onscreen`).toBe(true)
  const screenshot = process.env.SAGA_E2E_CAPTURE_DIR ? path.join(evidenceDir(), `${name}.png`) : null
  if (screenshot) await mkdir(evidenceDir(), { recursive: true })
  if (elementSelector) {
    const element = page.locator(elementSelector)
    await element.scrollIntoViewIfNeeded()
    const rect = await element.boundingBox()
    expect(rect).not.toBeNull()
    geometry.tracker = { x: rect!.x, y: rect!.y, width: rect!.width, height: rect!.height }
    if (screenshot) await element.screenshot({ path: screenshot, animations: 'disabled' })
  } else if (screenshot) await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, state, screenshot: screenshot ? path.basename(screenshot) : null, requiredGroup, ...geometry }
}

async function assertOnscreen(page: Page, element: Locator) {
  const rect = await element.boundingBox()
  const viewport = page.viewportSize()!
  return Boolean(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= viewport.width && rect.y + rect.height <= viewport.height)
}
