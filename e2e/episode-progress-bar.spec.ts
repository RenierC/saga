import { expect, test, type APIResponse, type Locator } from '@playwright/test'
import { mkdir, open } from 'node:fs/promises'
import path from 'node:path'

const captureDir = process.env.SAGA_E2E_CAPTURE_DIR ? path.resolve(process.env.SAGA_E2E_CAPTURE_DIR) : null

test('episode progress reflects persisted marks and a trusted total', async ({ page, request }) => {
  test.setTimeout(90_000)
  const owned: string[] = []
  const measurements: Array<Record<string, unknown>> = []
  const errors: Array<{ type: string; url: string; message: string }> = []
  page.on('pageerror', error => errors.push({ type: 'pageerror', url: page.url(), message: error.message }))
  page.on('console', message => {
    if (message.type() === 'error') errors.push({ type: 'console', url: message.location().url || page.url(), message: message.text() })
  })
  page.on('requestfailed', req => errors.push({ type: 'requestfailed', url: req.url(), message: req.failure()?.errorText ?? '' }))

  const checked = async (response: APIResponse, status: number) => {
    expect(response.status(), `${response.url()}: ${await response.text()}`).toBe(status)
    return response
  }
  const create = async (title: string, totalSeasons: number, providerId = '90003') => {
    const created = await checked(await request.post('/api/libraries/demo/items', { data: { category: 'series', title, year: 2024, status: 'in_progress', coverImage: '/demo-covers/lantern-archive.svg' } }), 201)
    const id = (await created.json()).item.id as string
    owned.push(id)
    await checked(await request.patch(`/api/libraries/demo/items/${id}`, { data: { consumptionCount: 2 } }), 200)
    await checked(await request.post(`/api/libraries/demo/items/${id}/series-details`, { data: { totalSeasons, totalEpisodes: 10, network: 'Fixture Network', showStatus: 'Ended', description: 'A fictional signal crosses a quiet sea.' } }), 201)
    await checked(await request.post(`/api/libraries/demo/items/${id}/external-ids`, { data: { source: 'tvmaze', externalId: providerId, canonicalUrl: `https://www.tvmaze.com/shows/${providerId}/fixture-series` } }), 201)
    return id
  }
  const state = async (id: string) => (await checked(await request.get(`/api/libraries/demo/items/${id}/tracking`), 200)).json()
  const command = async (id: string, revision: number, data: Record<string, unknown>) => checked(await request.post(`/api/libraries/demo/items/${id}/tracking`, { data: { ...data, actionId: crypto.randomUUID(), expectedRevision: revision } }), 200)
  const trackingClick = async (id: string, button: Locator) => {
    const response = page.waitForResponse(result => result.request().method() === 'POST' && new URL(result.url()).pathname === `/api/libraries/demo/items/${id}/tracking`)
    await button.click()
    const result = await response
    expect(result.status(), `${result.url()}: ${await result.text()}`).toBe(200)
  }
  const saveCapture = async (name: string, tracker = false) => {
    if (!captureDir) return
    const filename = path.join(captureDir, name)
    const reservation = await open(filename, 'wx')
    await reservation.close()
    if (tracker) await page.locator('.cmd-tracker').screenshot({ path: filename, animations: 'disabled' })
    else await page.screenshot({ path: filename, fullPage: true, animations: 'disabled' })
  }

  try {
    if (captureDir) await mkdir(captureDir, { recursive: true })
    await page.addInitScript(() => {
      localStorage.setItem('saga.library', 'demo')
      sessionStorage.setItem('e2e-library-selected', '1')
    })
    // A partial guide supplies titles; it is not a source of total episode counts.
    await page.route('**/tvmaze/shows/9000{3,4}/episodes', route => route.fulfill({ json: { episodes: [1, 2, 3, 4, 5, 8].map(number => ({ id: 93000 + number, season: 1, number, name: number === 4 ? 'Signals in the Rain' : `Fixture episode ${number}`, airdate: null })) } }))
    const id = await create(`Progress bar fixture ${Date.now()}`, 1)
    await command(id, 0, { type: 'start_tracking' })
    await command(id, 1, { type: 'mark_through', season: 1, episode: 4 })
    expect(await state(id)).toMatchObject({ frontier: 4, watchedCount: 4 })

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/series/${id}`)
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Signals in the Rain')
    const bar = page.getByRole('progressbar', { name: 'Episodes watched' })
    await expect(bar).toHaveAttribute('aria-valuenow', '4')
    await expect(bar).toHaveAttribute('aria-valuemax', '10')
    await expect(bar).toHaveAttribute('aria-valuetext', '4 of 10 episodes watched')
    await expect(page.locator('.cmd-tracker-progress-percent')).toHaveText('40%')

    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 700 })
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all([...document.images].map(async image => { await image.decode(); if (!image.naturalWidth) throw new Error(`Image failed to load: ${image.currentSrc}`) }))
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      })
      await expect.poll(async () => bar.evaluate(rail => {
        const fill = rail.querySelector('.cmd-tracker-progress-fill')!
        return fill.getBoundingClientRect().width / rail.getBoundingClientRect().width
      })).toBeCloseTo(0.4, 2)
      const geometry = await page.locator('.cmd-tracker-progress').evaluate(row => {
        const rail = row.querySelector<HTMLElement>('.cmd-tracker-progress-rail')!
        const fill = row.querySelector<HTMLElement>('.cmd-tracker-progress-fill')!
        const label = row.querySelector<HTMLElement>('.cmd-tracker-progress-percent')!
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--star-color)'
        row.append(probe)
        const gold = getComputedStyle(probe).backgroundColor
        probe.remove()
        const r = row.getBoundingClientRect(), t = rail.getBoundingClientRect(), f = fill.getBoundingClientRect(), l = label.getBoundingClientRect()
        return { rowLeft: r.left, rowRight: r.right, railLeft: t.left, railRight: t.right, railWidth: t.width, railHeight: t.height, fillWidth: f.width, labelLeft: l.left, labelRight: l.right, labelWidth: l.width, fontSize: getComputedStyle(label).fontSize, fillColor: getComputedStyle(fill).backgroundColor, gold, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, viewportWidth: innerWidth }
      })
      expect(geometry.railHeight).toBe(5)
      expect(geometry.railWidth).toBeGreaterThan(0)
      expect(geometry.fillWidth / geometry.railWidth).toBeCloseTo(.4, 2)
      expect(geometry.labelLeft - geometry.railRight).toBeCloseTo(10, 1)
      expect(geometry.railLeft).toBeCloseTo(geometry.rowLeft, 1)
      expect(geometry.labelRight).toBeCloseTo(geometry.rowRight, 1)
      expect(geometry.labelWidth).toBeGreaterThanOrEqual(34)
      expect(geometry.fontSize).toBe('11px')
      expect(geometry.fillColor).toBe(geometry.gold)
      expect(geometry.documentWidth).toBe(geometry.viewportWidth)
      expect(geometry.bodyWidth).toBe(geometry.viewportWidth)
      measurements.push({ width, ...geometry })
      await saveCapture(`progress-bar-page-${width}.png`)
      await saveCapture(`progress-bar-tracker-${width}.png`, true)
    }

    await trackingClick(id, page.getByRole('button', { name: 'Mark episode 5 watched' }))
    expect(await state(id)).toMatchObject({ frontier: 5, watchedCount: 5 })
    await page.reload()
    await expect(bar).toHaveAttribute('aria-valuenow', '5')
    await expect(page.locator('.cmd-tracker-progress-percent')).toHaveText('50%')
    await page.getByRole('button', { name: 'Episodes', exact: true }).click()
    await page.getByRole('button', { name: 'Episode 8', exact: true }).click()
    await trackingClick(id, page.getByRole('button', { name: 'Only E8' }))
    expect(await state(id)).toMatchObject({ frontier: 5, watchedCount: 6 })
    await expect(bar).toHaveAttribute('aria-valuenow', '6')
    await page.getByRole('button', { name: 'Episode 2, watched', exact: true }).click()
    await trackingClick(id, page.getByRole('button', { name: 'Unmark E2' }))
    expect(await state(id)).toMatchObject({ frontier: 1, watchedCount: 5 })
    await expect(bar).toHaveAttribute('aria-valuenow', '5')
    await expect(page.locator('.cmd-tracker-progress-percent')).toHaveText('50%')
    await page.getByRole('button', { name: 'New viewing' }).click()
    await trackingClick(id, page.getByRole('button', { name: 'Start', exact: true }))
    expect(await state(id)).toMatchObject({ frontier: 0, watchedCount: 0 })
    await expect(bar).toHaveAttribute('aria-valuenow', '0')
    const detail = await (await checked(await request.get(`/api/libraries/demo/items/${id}`), 200)).json()
    expect(detail.item).toMatchObject({ status: 'in_progress', consumptionCount: 2 })

    const unknown = await create(`Partial guide fixture ${Date.now()}`, 2, '90004')
    await command(unknown, 0, { type: 'start_tracking' })
    await command(unknown, 1, { type: 'mark_through', season: 1, episode: 4 })
    await page.goto(`/series/${unknown}`)
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Signals in the Rain')
    await expect(page.getByRole('progressbar', { name: 'Episodes watched' })).toHaveCount(0)
    await expect(page.locator('.cmd-tracker-progress-percent')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    const cleanup: Array<{ id: string; status?: number; body?: string; error?: string }> = []
    for (const id of owned) {
      try {
        const response = await request.delete(`/api/libraries/demo/items/${id}`)
        cleanup.push({ id, status: response.status(), body: await response.text() })
      } catch (error) { cleanup.push({ id, error: String(error) }) }
    }
    await test.info().attach('progress-bar-diagnostics', { body: JSON.stringify({ measurements, errors, cleanup }, null, 2), contentType: 'application/json' })
    expect(cleanup).toHaveLength(owned.length)
    expect(cleanup.every(entry => entry.status === 200), JSON.stringify(cleanup)).toBe(true)
  }
})
