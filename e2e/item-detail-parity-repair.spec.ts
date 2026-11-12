import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

test.use({ hasTouch: true })

test('legacy count logs serialize and correction works by keyboard and touch', async ({ page, request }) => {
  const dir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
  await mkdir(dir, { recursive: true })
  let id = ''
  let trackedId = ''
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  const writes: number[] = []
  const errors: Array<{ text: string; url: string }> = []
  let cleanup: { status?: number; body?: string; error?: string } = {}
  let trackedCleanup: { status?: number; body?: string; error?: string } = {}
  let held = false
  let failuresRemaining = 0
  const result: Record<string, unknown> = {}
  page.on('pageerror', error => errors.push({ text: error.message, url: page.url() }))
  page.on('console', message => { if (message.type() === 'error') errors.push({ text: message.text(), url: message.location().url }) })
  try {
    const created = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title: 'Fictional count repair', status: 'in_progress' } })
    expect(created.status(), await created.text()).toBe(201)
    id = (await created.json()).item.id
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto(`/movies/${id}`)
    await expect(page.getByRole('heading', { name: 'Fictional count repair' })).toBeVisible()
    await page.route(`**/api/libraries/demo/items/${id}`, async route => {
      if (route.request().method() !== 'PATCH') return route.continue()
      const body = route.request().postDataJSON()
      if (!('consumptionCount' in body)) return route.continue()
      writes.push(body.consumptionCount)
      if (!held) { held = true; await gate }
      if (failuresRemaining > 0 && body.consumptionCount === 7) { failuresRemaining--; return route.fulfill({ status: 503, body: 'injected count failure' }) }
      await route.continue()
    })
    const log = page.getByRole('button', { name: '+ Log watch' })
    await log.tap(); await log.tap(); await log.tap()
    await expect.poll(() => writes.length).toBe(1)
    expect(writes).toEqual([1])
    release()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.consumptionCount).toBe(3)
    expect(writes).toEqual([1, 2, 3])
    await expect(page.getByRole('button', { name: 'Correct completion count' })).toContainText('Watched 3 times')

    const correction = page.getByRole('button', { name: 'Correct completion count' })
    await correction.focus()
    await expect(correction).toBeFocused()
    await page.keyboard.press('Enter')
    const input = page.getByRole('spinbutton', { name: 'Total times' })
    await input.fill('-1')
    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    await expect(page.getByRole('alert')).toContainText('whole number')
    await input.fill('7')
    failuresRemaining = 2
    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    await expect(page.getByRole('alert')).toContainText('Could not save total')
    await expect(input).toHaveValue('7')
    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.consumptionCount).toBe(7)
    await expect(correction).toContainText('Watched 7 times')
    await correction.tap()
    await expect(input).toHaveValue('7')
    await page.getByRole('button', { name: 'Cancel', exact: true }).tap()
    result.route = page.url()
    result.writes = writes
    result.final = (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.consumptionCount
    result.touchPoints = await page.evaluate(() => navigator.maxTouchPoints)
    expect(result.touchPoints).toBeGreaterThan(0)
    const createdTracked = await request.post('/api/libraries/demo/items', { data: { category: 'series', title: 'Fictional tracked correction', status: 'in_progress' } })
    expect(createdTracked.status()).toBe(201)
    trackedId = (await createdTracked.json()).item.id
    const started = await request.post(`/api/libraries/demo/items/${trackedId}/tracking`, { data: { type: 'start_tracking', actionId: crypto.randomUUID(), expectedRevision: 0 } })
    expect(started.status(), await started.text()).toBe(200)
    await page.goto(`/series/${trackedId}`)
    const trackedCorrection = page.getByRole('button', { name: 'Correct completion count' })
    await expect(trackedCorrection).toContainText('No completions logged')
    await expect(trackedCorrection.locator('svg')).toBeVisible()
    await trackedCorrection.tap()
    await expect(page.getByRole('spinbutton', { name: 'Total times' })).toHaveValue('0')
    await page.getByRole('button', { name: 'Cancel', exact: true }).tap()
    result.trackedId = trackedId
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
    if (id) {
      try { const response = await request.delete(`/api/libraries/demo/items/${id}`); cleanup = { status: response.status(), body: await response.text() } }
      catch (error) { cleanup = { error: String(error) } }
    }
    if (trackedId) {
      try { const response = await request.delete(`/api/libraries/demo/items/${trackedId}`); trackedCleanup = { status: response.status(), body: await response.text() } }
      catch (error) { trackedCleanup = { error: String(error) } }
    }
    await writeFile(path.join(dir, 'count-repair-readback.json'), JSON.stringify({ ...result, expectedFailure: 503, errors, cleanup, trackedCleanup, id }, null, 2))
    if (id) expect(cleanup.status, JSON.stringify(cleanup)).toBe(200)
    if (trackedId) expect(trackedCleanup.status, JSON.stringify(trackedCleanup)).toBe(200)
  }
})
