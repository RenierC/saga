import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

test.use({ hasTouch: true })
const dir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-annotations/captures-01')

test('annotated item detail: selected TVmaze route and contextual states', async ({ page, request }) => {
  test.setTimeout(120_000)
  await mkdir(dir, { recursive: true })
  let id = ''
  let secondId = ''
  const errors: unknown[] = [], captures: unknown[] = [], cleanup: unknown[] = []
  const enrichRequests: string[] = []
  page.on('request', outgoing => { if (outgoing.method() === 'POST' && /\/items\/[^/]+\/enrich$/.test(new URL(outgoing.url()).pathname)) enrichRequests.push(outgoing.url()) })
  page.on('pageerror', error => errors.push({ type: 'pageerror', text: error.message, url: page.url() }))
  page.on('console', message => { if (message.type() === 'error') errors.push({ type: 'console', text: message.text(), location: message.location() }) })
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })
  const raster = async (width: number, height: number) => Buffer.from(await page.evaluate(({ width, height }) => {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#28556b'; ctx.fillRect(0, 0, width, height); ctx.fillStyle = '#e8bc80'; ctx.fillRect(width * .1, height * .08, width * .8, height * .35)
    return canvas.toDataURL('image/png').split(',')[1]
  }, { width, height }), 'base64')
  const portrait = await raster(400, 700), landscape = await raster(700, 400)
  await page.route('https://images.invalid/annotation-portrait.png', route => route.fulfill({ body: portrait, contentType: 'image/png' }))
  await page.route('https://images.invalid/annotation-landscape.png', route => route.fulfill({ body: landscape, contentType: 'image/png' }))
  const capture = async (name: string) => {
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))) })
    const data = await page.evaluate(() => {
      const selectors = ['.cmd-detail-cover', '.cmd-detail-cover img', '.cmd-detail-cover-enlarge-cue', '.cmd-detail-title', '.cmd-detail-meta', '.cmd-detail-rating', '.cmd-detail-rating [role=button]', '.cmd-detail-rating [role=button] svg', '.cmd-status-popover-trigger span', '.cmd-tracker-position', '.cmd-tracker-increment', '.cmd-tracker-confirm', '.cmd-tracker-confirm-start', '.cmd-tracker-episode.is-current', '.cmd-tracker-episode.is-expanded', '.cmd-tracker-row-actions', '.cmd-detail-completion-undo', '.cmd-detail-activity-scroll', '.cmd-activity-event', '.cmd-detail-activity-scroll .ml-auto']
      const box = (el: Element) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, padding: s.padding, background: s.backgroundColor, fit: s.objectFit, opacity: s.opacity, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, clientWidth: el.clientWidth } }
      const img = document.querySelector<HTMLImageElement>('.cmd-detail-cover img')
      return { url: location.href, viewport: { width: innerWidth, height: innerHeight }, scrollWidth: document.documentElement.scrollWidth, images: img && { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, complete: img.complete }, elements: Object.fromEntries(selectors.map(s => [s, document.querySelector(s) ? box(document.querySelector(s)!) : null])) }
    })
    expect(data.scrollWidth).toBe(data.viewport.width)
    await page.screenshot({ path: path.join(dir, `annotations-${name}.png`), animations: 'disabled' })
    captures.push({ name, ...data })
    return data
  }
  try {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/series')
    await page.keyboard.press('+')
    await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Series' }).click()
    await page.locator('.cmd-input').fill('Annotation Series')
    const selected = page.getByRole('button', { name: /Annotation Series/ })
    await expect(selected).toBeVisible()
    const create = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/demo/items' && response.ok())
    await selected.click()
    id = (await (await create).json()).item.id
    await expect(page).toHaveURL(new RegExp(`/series/${id}$`))
    await expect(page.getByRole('button', { name: 'Retry metadata' })).toBeVisible()
    expect(enrichRequests).toHaveLength(1)
    await page.getByRole('button', { name: 'Retry metadata' }).click()
    await page.locator('.cmd-detail-reference > summary').click()
    await expect(page.locator('.cmd-detail-reference')).toContainText('A fictional signal crosses a quiet sea.')
    const stored = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
    expect(stored).toMatchObject({ item: { notes: '' }, details: { description: 'A fictional signal crosses a quiet sea.' }, externalIds: [{ source: 'tvmaze', externalId: '90123' }] })
    await page.locator('.cmd-detail-cover').hover()
    const portraitData = await capture('header-1440')
    expect(portraitData.images).toMatchObject({ naturalWidth: 400, naturalHeight: 700 })
    expect(portraitData.elements['.cmd-detail-cover img']?.fit).toBe('cover')
    expect(portraitData.elements['.cmd-detail-cover-enlarge-cue']?.opacity).toBe('1')
    await page.locator('.cmd-detail-cover').click()
    await expect(page.getByRole('dialog', { name: 'Annotation Series' })).toBeVisible()
    await page.keyboard.press('Escape')
    expect((await request.patch(`/api/libraries/demo/items/${id}`, { data: { coverImage: 'https://images.invalid/annotation-landscape.png' } })).status()).toBe(200)
    await page.reload()
    await expect(page.locator('.cmd-detail-cover img')).toHaveClass('is-landscape')
    const landscapeData = await capture('landscape-1440')
    expect(landscapeData.images).toMatchObject({ naturalWidth: 700, naturalHeight: 400 })
    expect(landscapeData.elements['.cmd-detail-cover img']?.fit).toBe('contain')
    expect((await request.patch(`/api/libraries/demo/items/${id}`, { data: { coverImage: 'https://images.invalid/annotation-portrait.png' } })).status()).toBe(200)
    await page.reload()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0')
    await expect(page.locator('.cmd-tracker-readout .cmd-tracker-secondary')).toHaveCount(0)
    for (const action of [{ type: 'mark_through', season: 1, episode: 4 }, { type: 'mark_only', season: 1, episode: 8 }]) {
      const state = await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()
      expect((await request.post(`/api/libraries/demo/items/${id}/tracking`, { data: { ...action, actionId: crypto.randomUUID(), expectedRevision: state.revision } })).status()).toBe(200)
    }
    await page.reload()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Signal 4')
    const sparse = await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()
    expect(sparse).toMatchObject({ frontier: 4, watchedCount: 5 })
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 320, height: 700 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.getByRole('button', { name: 'Episodes', exact: true }).click()
      const episodeFive = page.getByRole('button', { name: 'Episode 5', exact: true })
      if (await episodeFive.getAttribute('aria-expanded') !== 'true') await episodeFive.click()
      await expect(page.locator('.cmd-tracker-episode.is-current')).toHaveAttribute('data-episode', '4')
      await page.locator('.cmd-tracker-episode.is-expanded').scrollIntoViewIfNeeded()
      const episodeFour = page.getByRole('button', { name: 'Episode 4, watched', exact: true })
      await episodeFour.hover({ timeout: 5000 })
      await expect(episodeFour).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await episodeFive.hover({ timeout: 5000 })
      await expect(episodeFive).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await capture(`guide-${viewport.width}`)
      await page.getByRole('button', { name: 'Episodes', exact: true }).click()
      await page.getByRole('button', { name: 'New viewing' }).click()
      await page.locator('.cmd-tracker-confirm').scrollIntoViewIfNeeded()
      await capture(`confirm-${viewport.width}`)
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.locator('.cmd-detail-cover').scrollIntoViewIfNeeded()
      if (viewport.width !== 1440) { await page.locator('.cmd-detail-reference > summary').click(); await capture(`header-${viewport.width}`); await page.locator('.cmd-detail-reference > summary').click() }
    }
    await page.getByRole('button', { name: 'Episodes', exact: true }).tap()
    const episodeFive = page.getByRole('button', { name: 'Episode 5', exact: true })
    if (await episodeFive.getAttribute('aria-expanded') !== 'true') await episodeFive.tap()
    await page.getByRole('button', { name: 'Only E5' }).tap()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()).frontier).toBe(5)
    await page.getByRole('button', { name: 'Undo last action' }).tap()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}/tracking`)).json()).frontier).toBe(4)
    await page.getByRole('button', { name: 'Episodes', exact: true }).tap()
    await page.getByRole('button', { name: 'New viewing' }).tap()
    await page.getByRole('button', { name: 'Start', exact: true }).tap()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0')
    await page.getByRole('button', { name: 'Undo new viewing' }).tap()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 4')
    await page.getByRole('button', { name: 'Log completion' }).click()
    await expect(page.getByRole('button', { name: 'Undo completion' })).toBeVisible()
    await page.getByRole('button', { name: 'Undo completion' }).focus()
    await page.getByRole('button', { name: 'Log completion' }).focus()
    await expect(page.getByRole('button', { name: 'Undo completion' })).toBeVisible()
    await page.locator('.cmd-detail-history').scrollIntoViewIfNeeded()
    await capture('undo-390')
    await page.locator('.cmd-detail-title').click()
    await expect(page.getByRole('button', { name: 'Undo completion' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Log completion' }).click()
    await page.getByRole('button', { name: 'Undo completion' }).click()
    await expect(page.getByText('Watched once')).toBeVisible()
    for (let i = 0; i < 10; i++) { await page.getByRole('button', { name: 'Log completion' }).click(); await expect(page.getByRole('button', { name: 'Undo completion' })).toBeVisible() }
    await page.locator('.cmd-detail-activity').getByRole('button', { name: 'View all' }).click()
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 320, height: 700 }]) {
      await page.setViewportSize(viewport); await page.locator('.cmd-detail-activity').scrollIntoViewIfNeeded()
      const history = await capture(`history-${viewport.width}`)
      expect(history.elements['.cmd-detail-activity-scroll']!.scrollHeight).toBeGreaterThan(history.elements['.cmd-detail-activity-scroll']!.clientHeight)
    }
    await page.getByRole('button', { name: 'Log completion' }).click()
    await expect(page.getByRole('button', { name: 'Undo completion' })).toBeVisible()
    const other = await request.post('/api/libraries/demo/items', { data: { category: 'series', title: 'Annotation owner switch', status: 'watchlist' } })
    expect(other.status()).toBe(201)
    secondId = (await other.json()).item.id
    await page.goto(`/series/${secondId}`)
    await expect(page.getByRole('heading', { name: 'Annotation owner switch' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo completion' })).toHaveCount(0)
    await page.goto(`/series/${id}`)
    await expect(page.getByRole('button', { name: 'Undo completion' })).toHaveCount(0)
    expect(enrichRequests.length).toBeGreaterThanOrEqual(2)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ type: 'console', text: expect.stringContaining('500') })
  } finally {
    for (const owned of [id, secondId].filter(Boolean)) {
      try { const response = await request.delete(`/api/libraries/demo/items/${owned}`); cleanup.push({ id: owned, status: response.status(), body: await response.text() }) }
      catch (error) { cleanup.push({ id: owned, error: String(error) }) }
    }
    await writeFile(path.join(dir, 'annotations-readback.json'), JSON.stringify({ captures, errors, enrichRequests, cleanup }, null, 2))
    expect(cleanup.every((entry: any) => entry.status === 200), JSON.stringify(cleanup)).toBe(true)
  }
})
