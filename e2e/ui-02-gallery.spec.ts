import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')

test('UI-02 gallery card layout and artwork-independent metadata on desktop/mobile', async ({ page, request }) => {
  const title = `UI02 fixture ${Date.now()} long title demonstrating two-line truncation and shared metadata alignment`
  let itemId: string | undefined
  const fixtureIds: string[] = []
  const errors: string[] = []
  const geometryByViewport: unknown[] = []
  page.on('console', msg => {
    if (msg.type() !== 'error') return
    const isExpectedBrokenCover = msg.text().includes('net::ERR_FAILED') && msg.location().url === 'https://covers.invalid/ui02-broken.png'
    if (!isExpectedBrokenCover) errors.push(`${msg.text()} @ ${msg.location().url}`)
  })
  page.on('pageerror', error => errors.push(error.message))
  try {
    const created = await request.post('/api/libraries/demo/items', { data: { category: 'anime', title, status: 'in_progress', rating: 8, year: 2024, coverImage: 'https://covers.invalid/ui02-broken.png' } })
    expect(created.status()).toBe(201)
    itemId = (await created.json()).item.id
    await request.post(`/api/libraries/demo/items/${itemId}/anime-details`, { data: { totalEpisodes: 12 } })
    await request.post(`/api/libraries/demo/items/${itemId}/anime-progress`, { data: { episode: 7 } })
    for (let index = 0; index < 9; index++) {
      const fixture = await request.post('/api/libraries/demo/items', { data: { category: 'anime', title: index === 0 ? 'UI02 short' : index === 1 ? 'UI02 Night Ferry Atlas After the Storm' : `UI02 gallery card ${index} ${'overflow '.repeat(index === 8 ? 12 : 1)}`, status: index % 2 ? 'watchlist' : 'completed', ...(index !== 2 ? { rating: 6 + (index % 5) } : {}), year: index % 3 ? 2000 + index : null } })
      expect(fixture.status(), await fixture.text()).toBe(201)
      const fixtureId = (await fixture.json()).item.id
      fixtureIds.push(fixtureId)
      if (index === 2) {
        const unrated = await request.patch(`/api/libraries/demo/items/${fixtureId}`, { data: { rating: null } })
        expect(unrated.status(), await unrated.text()).toBe(200)
      }
    }
    for (const category of ['movies', 'series', 'books', 'games']) {
      const fixture = await request.post('/api/libraries/demo/items', { data: { category, title: `UI02 ${category} fixture ${Date.now()}`, status: 'watchlist' } })
      expect(fixture.status()).toBe(201)
      fixtureIds.push((await fixture.json()).item.id)
    }
    await page.route('https://covers.invalid/**', route => route.abort())
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 740 }, { width: 700, height: 900 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/anime')
      const gallery = page.getByRole('region', { name: 'Gallery results' })
      await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
      const card = page.getByRole('button', { name: new RegExp(title.slice(0, 20)) })
      await expect(card).toBeVisible()
      await expect(card.locator('.cmd-gallery-status')).toContainText('in progress')
      await expect(card.locator('.cmd-gallery-rating')).toBeVisible()
      await expect(card.locator('.cmd-card-meta')).toContainText('Ep 7/12')
      await expect(card.locator('.cmd-card-fallback')).toBeVisible()
      await expect(page.getByText(/loading/i)).toHaveCount(0)
      const geometry = await page.evaluate(() => ({ width: innerWidth, devicePixelRatio, doc: document.documentElement.scrollWidth, cards: [...document.querySelectorAll('.cmd-card')].map(element => { const card = element.getBoundingClientRect(), title = element.querySelector('.cmd-card-title') as HTMLElement, titleRect = title.getBoundingClientRect(), metaElement = element.querySelector('.cmd-card-meta') as HTMLElement, meta = metaElement.getBoundingClientRect(); return { text: title.textContent, height: card.height, bottomGap: card.bottom - meta.bottom, titleHeight: titleRect.height, lineHeight: Number.parseFloat(getComputedStyle(title).lineHeight), titleScrollHeight: title.scrollHeight, titleClientHeight: title.clientHeight, titleBottom: titleRect.bottom, metaTop: meta.top, metaHeight: meta.height, metaLeft: meta.left, metaRight: meta.right, cardLeft: card.left, cardRight: card.right, clamp: getComputedStyle(title).webkitLineClamp } }), metaText: document.querySelector('.cmd-card-meta')!.textContent }))
      geometryByViewport.push({ viewport, geometry })
      expect(geometry.doc).toBe(viewport.width)
      expect(new Set(geometry.cards.map(card => Math.round(card.height * geometry.devicePixelRatio))).size).toBe(1)
      expect(Math.max(...geometry.cards.map(card => card.bottomGap)) - Math.min(...geometry.cards.map(card => card.bottomGap))).toBeLessThan(1)
      for (const card of geometry.cards) {
        expect(card.clamp).toBe('2')
        expect(card.titleBottom).toBeLessThanOrEqual(card.metaTop)
        expect(card.metaTop - card.titleBottom).toBeLessThan(5)
        expect(card.metaHeight).toBeGreaterThan(0)
        expect(card.metaRight).toBeLessThanOrEqual(card.cardRight)
        expect(card.metaLeft).toBeGreaterThanOrEqual(card.cardLeft)
      }
      if (viewport.width === 390) {
        const short = geometry.cards.find(card => card.text === 'UI02 short')!
        const wrapped = geometry.cards.find(card => card.text === 'UI02 Night Ferry Atlas After the Storm')!
        const overflow = geometry.cards.find(card => card.text?.startsWith('UI02 gallery card 8'))!
        expect(short.titleScrollHeight).toBeLessThanOrEqual(short.titleClientHeight)
        expect(wrapped.titleClientHeight / wrapped.lineHeight).toBeGreaterThan(1.8)
        expect(wrapped.titleScrollHeight).toBeLessThanOrEqual(wrapped.titleClientHeight + 1)
        expect(overflow.titleScrollHeight).toBeGreaterThan(overflow.titleClientHeight)
      }
      await mkdir(evidenceDir, { recursive: true })
      await page.screenshot({ path: path.join(evidenceDir, `ui-02-gallery-${viewport.width}.png`), animations: 'disabled' })
      await writeFile(path.join(evidenceDir, `ui-02-gallery-${viewport.width}.geometry.json`), JSON.stringify({ route: page.url(), viewport, geometry }, null, 2))
    }
    await writeFile(path.join(evidenceDir, 'ui-02-gallery-geometry-all.json'), JSON.stringify(geometryByViewport, null, 2))
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/anime')
    const keyboardOrigin = page.getByRole('region', { name: 'Gallery results' }).getByRole('button', { name: new RegExp(title.slice(0, 20)) })
    await keyboardOrigin.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Back to gallery' }).click()
    await expect(keyboardOrigin).toBeFocused()
    await keyboardOrigin.focus()
    await page.keyboard.press('Space')
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    const cleanupFailures: string[] = []
    for (const id of fixtureIds) {
      try {
        const deleted = await request.delete(`/api/libraries/demo/items/${id}`)
        if (deleted.status() !== 200) cleanupFailures.push(`${id}: ${deleted.status()} ${await deleted.text()}`)
      } catch (error) {
        cleanupFailures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (itemId) {
      try {
        const deleted = await request.delete(`/api/libraries/demo/items/${itemId}`)
        if (deleted.status() !== 200) cleanupFailures.push(`${itemId}: ${deleted.status()} ${await deleted.text()}`)
      } catch (error) {
        cleanupFailures.push(`${itemId}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    expect(cleanupFailures, 'failed to delete every UI-02 gallery fixture').toEqual([])
  }
})

test('UI-02 restores scrolled gallery position and origin focus via history and in-app back', async ({ page, request }) => {
  const token = `UI02 return ${Date.now()}`
  const itemIds: string[] = []
  const errors: string[] = []
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`${msg.text()} @ ${msg.location().url}`) })
  page.on('pageerror', error => errors.push(error.message))
  try {
    for (let index = 0; index < 18; index++) {
      const response = await request.post('/api/libraries/demo/items', { data: { category: 'anime', title: `${token} ${String(index).padStart(2, '0')}`, status: 'watchlist' } })
      expect(response.status()).toBe(201)
      itemIds.push((await response.json()).item.id)
    }
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/anime?sort=title')
    const origin = page.getByRole('region', { name: 'Gallery results' }).getByRole('button', { name: new RegExp(`${token} 17`) })
    await expect(origin).toBeVisible()
    const scrollport = page.locator('[data-gallery-scrollport]')
    const initialMetrics = await scrollport.evaluate(element => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrollTop: element.scrollTop, windowY: window.scrollY, rootScrollTop: document.scrollingElement?.scrollTop ?? 0 }))
    await scrollport.evaluate(element => { element.scrollTop = element.scrollHeight })
    const before = await scrollport.evaluate(element => element.scrollTop)
    expect(before, `gallery is not actually scrollable: ${JSON.stringify(initialMetrics)}`).toBeGreaterThan(0)
    await origin.click()
    await expect(page).toHaveURL(new URL(`/anime/${itemIds[17]}?sort=title`, page.url()).href)
    await page.goBack()
    await expect(page).toHaveURL(/\/anime\?sort=title$/)
    await expect(origin).toBeFocused()
    await expect.poll(() => scrollport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    expect(await scrollport.evaluate(element => element.scrollTop)).toBeCloseTo(before, -1)

    const beforeSecondClick = await scrollport.evaluate(element => ({ top: element.scrollTop, height: element.scrollHeight, clientHeight: element.clientHeight }))
    await origin.evaluate(element => element.addEventListener('click', () => {
      const scrollport = element.closest<HTMLElement>('[data-gallery-scrollport]')!
      const card = element.getBoundingClientRect(), port = scrollport.getBoundingClientRect()
      ;(window as any).__galleryClickMetrics = { top: scrollport.scrollTop, height: scrollport.scrollHeight, clientHeight: scrollport.clientHeight, cardTop: card.top, cardBottom: card.bottom, portTop: port.top, portBottom: port.bottom }
    }, { capture: true, once: true }))
    await origin.click()
    await expect(page).toHaveURL(new URL(`/anime/${itemIds[17]}?sort=title`, page.url()).href)
    const secondClick = await page.evaluate(() => (window as any).__galleryClickMetrics as { top: number })
    expect(secondClick).toBeTruthy()
    await page.getByRole('button', { name: /^Back(?: to gallery)?$/ }).click()
    await expect(page).toHaveURL(/\/anime\?sort=title$/)
    await expect(origin).toBeFocused()
    const restoredSecond = await scrollport.evaluate(element => element.scrollTop)
    await test.info().attach('gallery-return-scroll-geometry', { body: JSON.stringify({ initialBefore: before, beforeSecondClick, secondClick, restoredSecond }, null, 2), contentType: 'application/json' })
    expect(restoredSecond).toBeCloseTo(secondClick.top, -1)
    expect(errors).toEqual([])
  } finally {
    const cleanupFailures: string[] = []
    for (const id of itemIds) {
      try {
        const deleted = await request.delete(`/api/libraries/demo/items/${id}`)
        if (deleted.status() !== 200) cleanupFailures.push(`${id}: ${deleted.status()} ${await deleted.text()}`)
      } catch (error) {
        cleanupFailures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    expect(cleanupFailures, 'failed to delete every UI-02 gallery return fixture').toEqual([])
  }
})
