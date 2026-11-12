import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const captureDir = process.env.SAGA_E2E_CAPTURE_DIR ?? ''

test('item detail loaded category and drawer captures', async ({ page, request }) => {
  test.setTimeout(90_000)
  const owned: string[] = []
  const captures: unknown[] = []
  const errors: unknown[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push({ text: message.text(), ...message.location() }) })
  page.on('pageerror', error => errors.push({ text: error.message, url: page.url() }))
  await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
  if (captureDir) await mkdir(captureDir, { recursive: true })
  const capture = async (name: string) => {
    await expect(page.locator('.cmd-detail-title')).toBeVisible()
    await page.evaluate(async () => { await Promise.all([...document.images].map(image => image.decode().catch(() => undefined))) })
    const geometry = await page.evaluate(() => ({
      viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth, scrollX,
      elements: Object.fromEntries(['.cmd-detail-identity', '.cmd-detail-cover', '.cmd-detail-personal', '.cmd-detail-reference', '.cmd-detail-activity', '.saga-metadata-drawer', '.saga-drawer-body', '.saga-drawer-field', '.saga-drawer-footer'].map(selector => {
        const node = document.querySelector(selector); if (!node) return [selector, null]
        const r = node.getBoundingClientRect(); const s = getComputedStyle(node)
          return [selector, { x: r.x, y: r.y, width: r.width, height: r.height, display: s.display, overflow: s.overflow, maxWidth: s.maxWidth, transform: s.transform }]
      })),
    }))
    const file = path.join(captureDir, `${name}.png`)
    if (captureDir) await page.screenshot({ path: file, animations: 'disabled' })
    captures.push({ name, route: new URL(page.url()).pathname, loaded: await page.locator('.cmd-detail-title').textContent(), file, ...geometry })
    expect(geometry.documentWidth).toBe(geometry.viewport.width)
    expect(geometry.bodyWidth).toBe(geometry.viewport.width)
  }
  try {
    for (const category of ['movies', 'series', 'anime', 'books', 'games']) {
      const created = await request.post('/api/libraries/demo/items', { data: { category, title: `V363 capture ${category}`, status: 'watchlist' } })
      expect(created.status()).toBe(201)
      const id = (await created.json()).item.id as string
      owned.push(id)
      if (category === 'series') {
        const response = await request.post(`/api/libraries/demo/items/${id}/series-details`, { data: { description: 'Fictional capture synopsis.', totalSeasons: 1 } })
        expect(response.status()).toBe(201)
      }
      if (category === 'movies') {
        const response = await request.post(`/api/libraries/demo/items/${id}/movie-details`, { data: { plot: 'Fictional capture synopsis.', director: 'Fixture director' } })
        expect(response.status()).toBe(201)
      }
      for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 700 }, { width: 700, height: 800 }]) {
        await page.setViewportSize(viewport)
        await page.goto(`/${category}/${id}`)
        await expect(page.getByRole('heading', { name: `V363 capture ${category}`, exact: true })).toBeVisible()
        await expect(page.locator('.cmd-detail-reference')).not.toHaveAttribute('open', '')
        await capture(`${category}-${viewport.width}-collapsed`)
        if (viewport.width === 390) {
          await page.locator('.cmd-detail-reference > summary').click()
          await expect(page.locator('.cmd-detail-reference')).toHaveAttribute('open', '')
          await capture(`${category}-390-about-open`)
        }
      }
      if (category === 'movies') {
        for (const width of [1440, 700, 390, 320]) {
          await page.setViewportSize({ width, height: width === 1440 ? 1000 : 800 })
          await page.getByRole('button', { name: 'Edit details' }).click()
          await expect(page.getByRole('dialog')).toBeVisible()
          await capture(`drawer-${width}`)
          await page.getByRole('button', { name: 'Other details' }).click()
          await expect(page.getByLabel('Director')).toBeVisible()
          await capture(`drawer-other-${width}`)
          await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
          await expect(page.getByText(/permanently\?/)).toBeVisible()
          await capture(`remove-confirmation-${width}`)
          await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
          await page.getByRole('button', { name: 'Close edit details' }).click()
        }
      }
      if (category === 'series') {
        await page.setViewportSize({ width: 320, height: 700 })
        await page.getByRole('button', { name: 'Episodes', exact: true }).click()
        await expect(page.getByRole('group', { name: 'Browse seasons' })).toBeVisible()
        await capture('series-tracker-expanded-320')
        await page.getByRole('textbox', { name: 'Personal note' }).fill('A fictional **Markdown** note.')
        await capture('series-note-editing-320')
        await page.getByRole('textbox', { name: 'Personal note' }).blur()
        await expect.poll(async () => {
          const response = await request.get(`/api/libraries/demo/items/${id}`)
          expect(response.status()).toBe(200)
          return (await response.json()).item.notes
        }).toBe('A fictional **Markdown** note.')
      }
    }
  } finally {
    for (const id of owned) {
      const response = await request.delete(`/api/libraries/demo/items/${id}`)
      expect(response.ok(), `cleanup ${id}: ${response.status()}`).toBeTruthy()
    }
    if (captureDir) await writeFile(path.join(captureDir, 'readback.json'), JSON.stringify({ captures, errors }, null, 2))
  }
})

test('history preview, expansion and failed-load retry', async ({ page, request }) => {
  const errors: Array<{ message: string; url: string }> = []
  let failedUrl = ''
  page.on('console', message => { if (message.type() === 'error') errors.push({ message: message.text(), url: message.location().url }) })
  page.on('pageerror', error => errors.push({ message: error.message, url: page.url() }))
  const created = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title: 'V363 history capture', status: 'watchlist' } })
  expect(created.status()).toBe(201)
  const id = (await created.json()).item.id as string
  try {
    for (const update of [{ status: 'in_progress' }, { rating: 3 }, { rating: 5 }, { rating: 7 }, { revisit: true }]) {
      const response = await request.patch(`/api/libraries/demo/items/${id}`, { data: update })
      expect(response.ok()).toBeTruthy()
    }
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 700 })
      await page.goto(`/movies/${id}`)
      await expect(page.getByRole('heading', { name: 'History', exact: true, level: 2 })).toBeVisible()
      const history = page.locator('.cmd-detail-activity')
      await expect(history.getByRole('button', { name: 'View all' })).toBeVisible()
      await history.scrollIntoViewIfNeeded()
      await expect(history.locator('.cmd-activity-event')).toHaveCount(5)
      if (captureDir) {
        await mkdir(captureDir, { recursive: true })
        await page.screenshot({ path: path.join(captureDir, `history-preview-${width}.png`), animations: 'disabled' })
      }
      await history.getByRole('button', { name: 'View all' }).click()
      await expect(history.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
      await expect.poll(() => history.locator('.cmd-activity-event').count()).toBeGreaterThan(5)
      if (captureDir) await page.screenshot({ path: path.join(captureDir, `history-expanded-${width}.png`), animations: 'disabled' })
    }
    await page.route('**/activity-log?*', route => { failedUrl = route.request().url(); return route.fulfill({ status: 503, body: 'fixture activity failure' }) })
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('Could not load activity')
    await page.unroute('**/activity-log?*')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'History', exact: true, level: 2 })).toBeVisible()
  } finally {
    const response = await request.delete(`/api/libraries/demo/items/${id}`)
    expect(response.ok()).toBeTruthy()
    if (captureDir) await writeFile(path.join(captureDir, 'history-readback.json'), JSON.stringify({ failedUrl, expectedFailure: 503, errors }, null, 2))
  }
})
