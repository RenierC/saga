import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { env } from 'node:process'
import path from 'node:path'

const evidenceDir = path.resolve(env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')

let createdAnimeId: string | undefined
test.afterEach(async ({ request }) => {
  if (createdAnimeId) {
    expect((await request.delete(`/api/libraries/demo/items/${createdAnimeId}`)).ok()).toBe(true)
    createdAnimeId = undefined
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
  await page.route('https://images.invalid/**', route => route.fulfill({ path: 'src/api/fixtures/local-cover.png', contentType: 'image/png' }))
})

test('Kitsu anime tracer selects the later exact identity and tracks locally using stored episode total', async ({ page, request }) => {
  const enrichRequests: string[] = []
  page.on('request', requestEvent => {
    if (/\/api\/libraries\/demo\/items\/[^/]+\/enrich(?:\?|$)/.test(requestEvent.url())) enrichRequests.push(requestEvent.url())
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  const guardProbe = await request.get('/api/libraries/demo/tvmaze/search?q=guard-probe')
  expect(guardProbe.status()).toBe(502)
  expect(await guardProbe.json()).toMatchObject({ error: 'TVMaze search failed' })
  await page.goto('/anime')
  await page.keyboard.press('+')
  const search = page.locator('.cmd-input')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Anime' }).click()
  await search.fill('Kitsu Anime Tracer')

  const first = page.getByRole('button', { name: /Kitsu Anime Tracer First/ })
  const selected = page.getByRole('button', { name: /Kitsu Anime Tracer Selected/ })
  await expect(first).toBeVisible()
  await expect(selected).toBeVisible()
  const createResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/demo/items' && response.ok())
  await selected.click()
  const id = ((await (await createResponse).json()) as { item: { id: string } }).item.id
  createdAnimeId = id
  await expect(page).toHaveURL(new RegExp(`/anime/${id}$`))
  await expect(page.getByRole('heading', { name: 'Kitsu Anime Tracer Selected', exact: true })).toBeVisible()
  const reference = page.locator('details').filter({ has: page.locator('summary').getByText('About', { exact: true }) })
  await reference.locator('summary').first().click()
  await expect(page.getByText('Fictional Kitsu fixture synopsis.', { exact: true })).toBeVisible()
  await expect(reference).toContainText('Fictional Kitsu fixture synopsis.')
  await expect(page.getByText('Metadata unavailable', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
  const record = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
  expect(record).toMatchObject({
    item: { title: 'Kitsu Anime Tracer Selected', year: 2021 },
    details: { totalEpisodes: 12, animeType: 'TV', airingStatus: 'finished', animeMetadataChecked: true },
    externalIds: [{ source: 'kitsu', externalId: '90002', canonicalUrl: 'https://kitsu.io/anime/90002' }],
  })
  await mkdir(evidenceDir, { recursive: true })
  await expect(page.getByText('Added Kitsu Anime Tracer Selected', { exact: true })).toHaveCount(0)
  const captures: Array<{ screenshot: string; viewport: { width: number; height: number }; route: string; metadataCheck: boolean; episodeProgress: string }> = []
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    if (viewport.width === 390) await reference.scrollIntoViewIfNeeded()
    await expect(reference).toContainText('Fictional Kitsu fixture synopsis.')
    await expect(page.getByText('Kitsu', { exact: true })).toBeVisible()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0 of 12')
    const screenshot = path.join(evidenceDir, `kitsu-anime-summary-${viewport.width}.png`)
    await page.screenshot({ path: screenshot, animations: 'disabled' })
    captures.push({ screenshot, viewport, route: new URL(page.url()).pathname, metadataCheck: record.details.animeMetadataChecked, episodeProgress: 'Episode 0 of 12' })
  }

  const networkRequests: string[] = []
  page.on('request', requestEvent => {
    const url = requestEvent.url()
    if (/anilist|kitsu\.io|graphql\.anilist/i.test(url)) networkRequests.push(url)
  })
  expect(await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()).toMatchObject({ tracked: false, marks: [] })
  await page.getByRole('button', { name: 'Mark episode 1 watched' }).click()
  await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 1 of 12')
  await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).details.episode).toBe(1)
  await page.getByRole('button', { name: 'Mark episode 2 watched' }).click()
  await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 2 of 12')
  await page.reload()
  await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 2 of 12')
  await expect(page.getByText('Metadata unavailable', { exact: true })).toHaveCount(0)
  expect(enrichRequests).toHaveLength(1)
  expect(networkRequests).toEqual([])
  const tracked = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
  expect(tracked.details).toMatchObject({ totalEpisodes: 12, episode: 2 })
  expect(tracked.item).toMatchObject({ title: 'Kitsu Anime Tracer Selected' })
  const state = await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()
  expect(state).toMatchObject({ tracked: true, frontier: 2, watchedCount: 2 })
  expect(state.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2])
  const complete = await request.post(`/api/libraries/demo/items/${id}/tracking`, { data: { type: 'mark_through', season: 1, episode: 12, actionId: crypto.randomUUID(), expectedRevision: state.revision } })
  expect(complete.status(), await complete.text()).toBe(200)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Mark episode 13 watched' })).toBeDisabled()
  await writeFile(path.join(evidenceDir, 'kitsu-anime-summary-checks.json'), `${JSON.stringify({ itemId: id, captures, notesDistinct: true, guardProbe: { status: guardProbe.status(), error: 'TVMaze search failed' }, enrichRequests, trackedDetails: tracked.details }, null, 2)}\n`)
})
