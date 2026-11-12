import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const dir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-v363/content-proof/manual')
const title = 'The Cartographer of Quiet Tides and the Lantern Beyond the Northern Sea'

test('loaded content states with fictional artwork and partial selected-source guide', async ({ page, request }) => {
  test.setTimeout(120_000)
  await mkdir(dir, { recursive: true })
  const captures: unknown[] = [], errors: unknown[] = [], cleanup: unknown[] = []
  const owned: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push({ type: 'console', text: m.text(), ...m.location() }) })
  page.on('pageerror', e => errors.push({ type: 'pageerror', text: e.message, url: page.url() }))
  page.on('requestfailed', r => errors.push({ type: 'requestfailed', url: r.url(), failure: r.failure()?.errorText }))
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })
  const checked = async (response: import('@playwright/test').APIResponse, status: number) => { expect(response.status(), await response.text()).toBe(status); return response }
  const capture = async (name: string, expectedTitle = title) => {
    await expect(page.locator('.cmd-detail-title')).toHaveText(expectedTitle)
    await expect(page.getByText(/loading (progress|activity)/i)).toHaveCount(0)
    const result = await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(image => image.decode()))
      await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const selectors = ['.cmd-detail-identity', '.cmd-detail-cover', '.cmd-detail-title', '.cmd-detail-hero-controls', '.cmd-detail-reference', '.cmd-detail-about-content', '.cmd-detail-personal', '.cmd-tracker', '.cmd-tracker-episodes', '.cmd-tracker-episode[ data-episode="2" ]', '.cmd-tracker-row-actions', '.cmd-detail-activity', '.saga-metadata-drawer']
      const rect = (el: Element) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom, fontSize: s.fontSize, lineHeight: s.lineHeight, overflowY: s.overflowY, scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } }
      return { route: location.pathname, viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, scrollX, elements: Object.fromEntries(selectors.map(s => [s, document.querySelector(s) ? rect(document.querySelector(s)!) : null])), images: [...document.images].map(i => ({ src: i.currentSrc, naturalWidth: i.naturalWidth, naturalHeight: i.naturalHeight, complete: i.complete })) }
    })
    expect(result.documentWidth).toBe(result.viewport.width)
    expect(result.bodyWidth).toBe(result.viewport.width)
    expect(result.scrollX).toBe(0)
    expect(Math.abs(result.elements['.cmd-detail-cover']!.x - result.elements['.cmd-detail-personal']!.x)).toBeLessThan(1)
    expect(Math.abs(result.elements['.cmd-detail-cover']!.x - result.elements['.cmd-detail-reference']!.x)).toBeLessThan(1)
    const image = result.images.find(i => i.src.includes('/cover'))
    if (expectedTitle === title) {
      expect(image?.naturalWidth).toBeGreaterThan(100)
      expect(image!.naturalHeight).toBeGreaterThan(image!.naturalWidth)
    }
    const screenshot = path.join(dir, `${name}.png`)
    await page.screenshot({ path: screenshot, animations: 'disabled' })
    captures.push({ name, title: expectedTitle, screenshot, ...result })
  }
  try {
    const created = await checked(await request.post('/api/libraries/demo/items', { data: { category: 'series', title, status: 'watchlist' } }), 201)
    const id = (await created.json()).item.id as string
    owned.push(id)
    await checked(await request.post(`/api/libraries/demo/items/${id}/series-details`, { data: { description: 'In a fictional archipelago, a patient cartographer follows lantern signals across a changing sea. Her maps reveal forgotten passages and bring scattered communities together.', totalSeasons: 2, network: 'Fictional Lantern Network', showStatus: 'Ended' } }), 201)
    await checked(await request.post(`/api/libraries/demo/items/${id}/external-ids`, { data: { source: 'tvmaze', externalId: '90004', canonicalUrl: 'https://www.tvmaze.com/shows/90004/fixture-series' } }), 201)
    await checked(await request.patch(`/api/libraries/demo/items/${id}`, { data: { status: 'in_progress' } }), 200)
    await checked(await request.patch(`/api/libraries/demo/items/${id}`, { data: { rating: 7 } }), 200)
    let revision = 0
    for (const command of [{ type: 'start_tracking' }, { type: 'mark_through', season: 1, episode: 4 }, { type: 'mark_only', season: 1, episode: 8 }]) {
      const response = await checked(await request.post(`/api/libraries/demo/items/${id}/tracking`, { data: { ...command, actionId: crypto.randomUUID(), expectedRevision: revision } }), 200)
      await response.json()
      revision += 1
    }
    const stateResponse = await checked(await request.get(`/api/libraries/demo/items/${id}/tracking`), 200)
    const state = await stateResponse.json() as any
    expect(state).toMatchObject({ watchedCount: 5, frontier: 4 })
    expect(state.marks.map((m: any) => m.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/series/${id}`)
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    // Original fictional artwork generated as real PNG pixels; saved through the app's cover picker.
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 600
      const x = c.getContext('2d')!; const g = x.createLinearGradient(0, 0, 0, 600); g.addColorStop(0, '#132a45'); g.addColorStop(1, '#597d88'); x.fillStyle = g; x.fillRect(0, 0, 400, 600)
      x.fillStyle = '#e7bd77'; x.beginPath(); x.arc(200, 205, 64, 0, Math.PI * 2); x.fill()
      x.fillStyle = '#173440'; x.beginPath(); x.moveTo(0, 430); x.lineTo(140, 305); x.lineTo(270, 445); x.lineTo(350, 360); x.lineTo(400, 405); x.lineTo(400, 600); x.lineTo(0, 600); x.fill()
      x.fillStyle = '#f4e6c3'; x.font = 'bold 29px serif'; x.textAlign = 'center'; x.fillText('QUIET TIDES', 200, 510); x.font = '18px serif'; x.fillText('FICTIONAL FIXTURE', 200, 545)
      return c.toDataURL('image/png').split(',')[1]
    })
    await page.getByRole('button', { name: 'Edit details' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
    const picker = page.getByRole('dialog', { name: 'Change cover' })
    const chooser = page.waitForEvent('filechooser')
    await picker.getByRole('button', { name: 'Browse image' }).click()
    await (await chooser).setFiles({ name: 'fictional-cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await expect(picker.getByRole('button', { name: 'Save' })).toBeEnabled()
    await picker.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('.cmd-detail-cover img')).toBeVisible()
    await expect(page.getByText('Cover updated', { exact: true })).toHaveCount(0, { timeout: 15000 })
    await expect(page.getByRole('group', { name: 'Personal rating' })).toHaveCount(1)
    await expect(page.locator('.cmd-status-popover-trigger')).toHaveCount(1)
    await expect(page.getByRole('group', { name: 'Personal rating' })).toContainText('7')
    await expect(page.locator('.cmd-status-popover-trigger')).toContainText(/active/i)
    for (const width of (process.env.SAGA_HERO_ONLY ? [1440, 320] : [1440, 390, 320])) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : width === 390 ? 844 : 700 })
      await page.evaluate(() => window.scrollTo(0, 0))
      await capture(`hero-${width}`)
      if (process.env.SAGA_HERO_ONLY) continue
      await page.locator('.cmd-detail-reference > summary').click()
      await expect(page.locator('.cmd-detail-reference')).toContainText('fictional archipelago')
      await expect(page.locator('.cmd-detail-provider')).toBeVisible()
      await page.locator('.cmd-detail-subordinate > summary').click()
      await expect(page.locator('.cmd-detail-subordinate')).toContainText('Fictional Lantern Network')
      await page.locator('.cmd-detail-reference').scrollIntoViewIfNeeded()
      await capture(`about-${width}`)
      await page.locator('.cmd-detail-reference > summary').click()
    }
    if (process.env.SAGA_HERO_ONLY) return
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 700 })
      await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 4')
      await expect(page.locator('.cmd-tracker-readout')).not.toContainText('5 watched')
      await expect(page.locator('.cmd-tracker-readout')).not.toContainText(/ of \d+/)
      await expect(page.getByText('Fixture episode two', { exact: true })).toHaveCount(0)
      await page.getByRole('button', { name: 'Episodes', exact: true }).click()
      await expect(page.getByText('Fixture episode two', { exact: true })).toBeVisible()
      const episode = page.getByRole('button', { name: 'Episode 2, watched' })
      if (await episode.getAttribute('aria-expanded') !== 'true') await episode.click()
      const row = page.locator('.cmd-tracker-episode[data-episode="2"]')
      await expect(row.getByRole('button', { name: 'Unmark E2' })).toBeVisible()
      await row.scrollIntoViewIfNeeded()
      await expect(row.getByRole('button', { name: 'Unmark E2' })).toBeInViewport()
      await capture(`guide-selected-${width}`)
      await row.getByRole('button', { name: 'Unmark E2' }).click()
      await expect(row.getByRole('button', { name: 'Only E2' })).toBeInViewport()
      await expect(row.getByRole('button', { name: 'Through E2' })).toBeInViewport()
      await expect(row.getByRole('button', { name: 'Undo last action' })).toBeInViewport()
      await row.locator('.cmd-tracker-row-actions').evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      const actionGeometry = await row.locator('.cmd-tracker-row-actions').evaluate(element => { const r = element.getBoundingClientRect(); const list = element.closest('.cmd-tracker-episodes')!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, listTop: list.top, listBottom: list.bottom, height: innerHeight } })
      expect(actionGeometry.top).toBeGreaterThanOrEqual(Math.max(0, actionGeometry.listTop))
      expect(actionGeometry.bottom).toBeLessThanOrEqual(Math.min(actionGeometry.height, actionGeometry.listBottom) + 1)
      await capture(`guide-unwatched-${width}`)
      await row.getByRole('button', { name: 'Undo last action' }).click()
      await expect(page.locator('.cmd-tracker-readout')).not.toContainText('5 watched')
      await page.getByRole('button', { name: 'Episodes', exact: true }).click()
      const activity = page.locator('.cmd-detail-activity')
      await expect(activity.getByRole('button', { name: 'View all' })).toBeVisible()
      await expect(activity.locator('.cmd-activity-event')).toHaveCount(5)
      await expect(activity).toContainText(/Progress|Rated|Cover changed/)
      await activity.scrollIntoViewIfNeeded()
      await capture(`history-preview-${width}`)
      await activity.getByRole('button', { name: 'View all' }).click()
      await expect(activity.getByRole('button', { name: 'Show less' })).toBeVisible()
      await capture(`history-expanded-${width}`)
      await activity.getByRole('button', { name: 'Show less' }).click()
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.getByRole('button', { name: 'Edit details' }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: /change artwork/i })).toBeVisible()
    await capture('drawer-artwork-1440')
    await page.getByRole('button', { name: 'Close edit details' }).click()
    const normal = await checked(await request.post('/api/libraries/demo/items', { data: { category: 'series', title: 'Quiet Tides', status: 'watchlist' } }), 201)
    const normalId = (await normal.json()).item.id as string
    owned.push(normalId)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/series/${normalId}`)
    await capture('normal-title-390', 'Quiet Tides')
    expect(errors).toEqual([])
  } finally {
    for (const id of owned) {
      try { const response = await request.delete(`/api/libraries/demo/items/${id}`); cleanup.push({ id, status: response.status(), body: await response.text() }) } catch (e) { cleanup.push({ id, error: String(e) }) }
    }
    await writeFile(path.join(dir, 'readback.json'), JSON.stringify({ fixture: 'Original fictional canvas raster, uploaded through Change cover; selected TVmaze fixture 90004 has a partial episode feed and null season orders.', captures, errors, cleanup }, null, 2))
    expect(cleanup).toHaveLength(owned.length)
    expect(cleanup.every((entry: any) => entry.status === 200), JSON.stringify(cleanup)).toBe(true)
  }
})
