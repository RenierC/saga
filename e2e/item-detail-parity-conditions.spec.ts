import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

test.use({ hasTouch: true })

const title = 'The Cartographer of Quiet Tides and the Lantern Beyond the Northern Sea'
const dir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-parity/conditions-01')

test('known anime total and real touch interactions preserve sparse tracking', async ({ page, request }) => {
  test.setTimeout(90_000)
  await mkdir(dir, { recursive: true })
  const owned: string[] = []
  const cleanup: Array<{ id: string; status?: number; body?: string; error?: string }> = []
  const errors: Array<{ type: string; text: string; url: string }> = []
  const captures: unknown[] = []
  const readback: Record<string, unknown> = { fixture: 'Manual anime with independently supplied total; TVmaze 90003 deterministic series guide for row touch.' }
  page.on('console', message => { if (message.type() === 'error') errors.push({ type: 'console', text: message.text(), url: message.location().url }) })
  page.on('pageerror', error => errors.push({ type: 'pageerror', text: error.message, url: page.url() }))
  page.on('requestfailed', req => errors.push({ type: 'requestfailed', text: req.failure()?.errorText ?? '', url: req.url() }))
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
    const touches: string[] = []
    Object.assign(window, { __parityTouches: touches })
    document.addEventListener('touchstart', event => {
      const target = event.target as Element
      touches.push(target.closest('button')?.getAttribute('aria-label') || target.closest('button')?.textContent?.trim() || target.tagName)
    }, true)
  })
  const checked = async (response: import('@playwright/test').APIResponse, status: number) => {
    expect(response.status(), await response.text()).toBe(status)
    return response
  }
  const state = async (id: string) => (await checked(await request.get(`/api/libraries/demo/items/${id}/tracking`), 200)).json()
  const command = async (id: string, revision: number, data: Record<string, unknown>) => checked(await request.post(`/api/libraries/demo/items/${id}/tracking`, { data: { ...data, actionId: crypto.randomUUID(), expectedRevision: revision } }), 200)
  const create = async (data: Record<string, unknown>) => {
    const response = await checked(await request.post('/api/libraries/demo/items', { data }), 201)
    const id = (await response.json()).item.id as string
    owned.push(id)
    return id
  }
  const capture = async (name: string) => {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 4 of 10')
    await expect(page.locator('.cmd-tracker-progress')).toContainText('50%')
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(image => image.decode()))
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    })
    const geometry = await page.evaluate(() => {
      const selectors = ['.cmd-detail-cover', '.cmd-detail-title', '.cmd-detail-meta', '.cmd-tracker', '.cmd-tracker-increment', '.cmd-tracker-progress', '.cmd-tracker-progress-rail', '.cmd-tracker-progress-fill', '.cmd-detail-personal']
      const elements = Object.fromEntries(selectors.map(selector => {
        const el = document.querySelector(selector)
        if (!el) return [selector, null]
        const r = el.getBoundingClientRect(), s = getComputedStyle(el)
        return [selector, { x: r.x, y: r.y, width: r.width, height: r.height, fontSize: s.fontSize, lineHeight: s.lineHeight }]
      }))
      return { route: location.pathname, viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, maxTouchPoints: navigator.maxTouchPoints, elements, images: [...document.images].map(image => ({ src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight, complete: image.complete })) }
    })
    expect(geometry.documentWidth).toBe(geometry.viewport.width)
    expect(geometry.bodyWidth).toBe(geometry.viewport.width)
    expect(geometry.maxTouchPoints).toBeGreaterThan(0)
    const bar = geometry.elements['.cmd-tracker-progress-rail']!
    const fill = geometry.elements['.cmd-tracker-progress-fill']!
    expect(fill.width / bar.width).toBeCloseTo(.5, 2)
    const increment = geometry.elements['.cmd-tracker-increment']!
    expect(increment.width).toBeGreaterThanOrEqual(32)
    expect(increment.height).toBeGreaterThanOrEqual(32)
    const screenshot = path.join(dir, `${name}.png`)
    await page.screenshot({ path: screenshot, animations: 'disabled' })
    captures.push({ name, screenshot, ...geometry })
  }
  try {
    const anime = await create({ category: 'anime', title, year: 2024, status: 'in_progress', rating: 7, coverImage: '/demo-covers/lantern-archive.svg' })
    const detailsResponse = await checked(await request.post(`/api/libraries/demo/items/${anime}/anime-details`, { data: { animeType: 'TV', totalEpisodes: 10, description: 'Fictional manual fixture.' } }), 201)
    expect((await detailsResponse.json()).details.totalEpisodes).toBe(10)
    const detail = await (await checked(await request.get(`/api/libraries/demo/items/${anime}`), 200)).json()
    expect(detail).toMatchObject({ item: { title, year: 2024, category: 'anime' }, details: { totalEpisodes: 10 } })
    await command(anime, 0, { type: 'start_tracking' })
    await command(anime, 1, { type: 'mark_through', season: 1, episode: 4 })
    await command(anime, 2, { type: 'mark_only', season: 1, episode: 8 })
    const sparse = await state(anime)
    expect(sparse).toMatchObject({ frontier: 4, watchedCount: 5 })
    expect(sparse.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    readback.anime = { detail, sparse }

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/anime/${anime}`)
    await expect(page.locator('.cmd-detail-meta')).toHaveText('2024 · Anime')
    await expect(page.locator('.cmd-tracker-readout')).not.toContainText('5 watched')
    await capture('known-total-1440')
    await page.setViewportSize({ width: 320, height: 700 })
    await capture('known-total-320')

    await page.getByRole('button', { name: 'Mark episode 5 watched' }).tap()
    await expect.poll(async () => (await state(anime)).watchedCount).toBe(6)
    const incremented = await state(anime)
    expect(incremented).toMatchObject({ frontier: 5, watchedCount: 6 })
    expect(incremented.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 5, 8])
    await expect(page.locator('.cmd-tracker-progress')).toContainText('60%')
    await page.getByRole('button', { name: 'Episodes', exact: true }).tap()
    await expect(page.getByRole('group', { name: 'Mark episodes watched' })).toBeVisible()
    await page.getByRole('button', { name: 'Episodes', exact: true }).tap()
    for (const locator of [page.getByRole('button', { name: 'Log completion', exact: true }), page.getByRole('textbox', { name: 'Personal note' }), page.getByRole('combobox', { name: 'Would watch again?' })]) {
      await locator.scrollIntoViewIfNeeded()
      await expect(locator).toBeInViewport()
    }
    readback.incremented = incremented
    readback.animeTouches = await page.evaluate(() => (window as unknown as { __parityTouches: string[] }).__parityTouches)
    expect(readback.animeTouches).toEqual(expect.arrayContaining(['Mark episode 5 watched', 'Episodes']))

    const series = await create({ category: 'series', title: 'Fictional touch guide', status: 'in_progress', coverImage: '/demo-covers/lantern-archive.svg' })
    await checked(await request.post(`/api/libraries/demo/items/${series}/external-ids`, { data: { source: 'tvmaze', externalId: '90003', canonicalUrl: 'https://www.tvmaze.com/shows/90003/fixture-series' } }), 201)
    await command(series, 0, { type: 'start_tracking' })
    await page.goto(`/series/${series}`)
    await page.getByRole('button', { name: 'Episodes', exact: true }).tap()
    await page.getByRole('button', { name: 'Episode 2', exact: true }).tap()
    await page.getByRole('button', { name: 'Only E2', exact: true }).tap()
    await expect.poll(async () => (await state(series)).watchedCount).toBe(1)
    const rowState = await state(series)
    expect(rowState).toMatchObject({ frontier: 0, watchedCount: 1 })
    expect(rowState.marks.map((mark: any) => mark.episodeNumber)).toEqual([2])
    const rowTouches = await page.evaluate(() => (window as unknown as { __parityTouches: string[] }).__parityTouches)
    expect(rowTouches).toEqual(expect.arrayContaining(['Episodes', 'Episode 2', 'Only E2']))
    readback.series = { id: series, source: 'tvmaze:90003 deterministic fixture', state: rowState, touches: rowTouches }
    expect(errors).toEqual([])
  } finally {
    for (const id of owned) {
      try {
        const response = await request.delete(`/api/libraries/demo/items/${id}`)
        cleanup.push({ id, status: response.status(), body: await response.text() })
      } catch (error) { cleanup.push({ id, error: String(error) }) }
    }
    await writeFile(path.join(dir, 'conditions-readback.json'), JSON.stringify({ ...readback, captures, errors, cleanup }, null, 2))
    expect(cleanup).toHaveLength(owned.length)
    expect(cleanup.every(entry => entry.status === 200), JSON.stringify(cleanup)).toBe(true)
  }
})
