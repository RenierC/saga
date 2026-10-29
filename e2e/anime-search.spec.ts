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
  await page.keyboard.press('Control+n')
  const search = page.getByPlaceholder('Search providers by title…')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Anime' }).click()
  await search.fill('Kitsu Anime Tracer')

  const first = page.getByRole('button', { name: /Kitsu Anime Tracer First/ })
  const selected = page.getByRole('button', { name: /Kitsu Anime Tracer Selected/ })
  await expect(first).toBeVisible()
  await expect(selected).toBeVisible()
  await selected.click()
  await expect(page).toHaveURL(/\/anime\/[A-Za-z0-9_-]+$/)

  const id = page.url().split('/').pop()!
  createdAnimeId = id
  await expect(page.getByRole('heading', { name: 'Kitsu Anime Tracer Selected', exact: true })).toBeVisible()
  await expect(page.getByText('Fictional Kitsu fixture synopsis.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Anime summary' })).toContainText('Fictional Kitsu fixture synopsis.')
  await expect(page.getByText('Metadata unavailable', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add notes for Kitsu Anime Tracer Selected' })).not.toContainText('Fictional Kitsu fixture synopsis.')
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
    if (viewport.width === 390) await page.getByRole('region', { name: 'Anime summary' }).scrollIntoViewIfNeeded()
    await expect(page.getByRole('region', { name: 'Anime summary' })).toContainText('Fictional Kitsu fixture synopsis.')
    await expect(page.getByText('Kitsu', { exact: true })).toBeVisible()
    await expect(page.getByText('1 / 12')).toBeVisible()
    const screenshot = path.join(evidenceDir, `kitsu-anime-summary-${viewport.width}.png`)
    await page.screenshot({ path: screenshot, animations: 'disabled' })
    captures.push({ screenshot, viewport, route: new URL(page.url()).pathname, metadataCheck: record.details.animeMetadataChecked, episodeProgress: '1 / 12' })
  }

  const networkRequests: string[] = []
  page.on('request', requestEvent => {
    const url = requestEvent.url()
    if (/anilist|kitsu\.io|graphql\.anilist/i.test(url)) networkRequests.push(url)
  })
  await expect(page.getByText('1 / 12')).toBeVisible()
  await page.getByRole('button', { name: 'Increase episode' }).click()
  await expect(page.locator('.cmd-progress-summary-main strong').filter({ hasText: '2 / 12' })).toBeVisible()
  await page.reload()
  await expect(page.locator('.cmd-progress-summary-main strong').filter({ hasText: '2 / 12' })).toBeVisible()
  await expect(page.getByText('Metadata unavailable', { exact: true })).toHaveCount(0)
  expect(enrichRequests).toHaveLength(1)
  expect(networkRequests).toEqual([])
  const tracked = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
  expect(tracked.details).toMatchObject({ totalEpisodes: 12, episode: 2 })
  expect(tracked.item).toMatchObject({ title: 'Kitsu Anime Tracer Selected' })
  await writeFile(path.join(evidenceDir, 'kitsu-anime-summary-checks.json'), `${JSON.stringify({ itemId: id, captures, notesDistinct: true, guardProbe: { status: guardProbe.status(), error: 'TVMaze search failed' }, enrichRequests, trackedDetails: tracked.details }, null, 2)}\n`)
})
