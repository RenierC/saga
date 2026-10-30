import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
const createdIds = new Set<string>()

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
  })
  await page.route('https://images.invalid/**', route => route.fulfill({ path: 'src/api/fixtures/local-cover.png', contentType: 'image/png' }))
})

test.afterEach(async ({ request }) => {
  for (const id of createdIds) {
    const response = await request.delete(`/api/libraries/demo/items/${id}`)
    expect(response.ok(), `cleanup item ${id}`).toBe(true)
  }
  createdIds.clear()
})

test('loaded Search list scrolls with trusted wheel and native thumb drag', async ({ page, request }) => {
  const title = `Native Scrollbar Fixture ${Date.now()}`
  const bundledCovers = [
    '/demo-covers/glass-orbit.svg', '/demo-covers/moss-radio.svg',
    '/demo-covers/tide-clock.svg', '/demo-covers/paper-kingdom.svg',
    '/demo-covers/lantern-archive.svg', '/demo-covers/small-weather.svg',
    '/demo-covers/blue-hour.svg', '/demo-covers/quiet-platform.svg',
    '/demo-covers/copper-garden.svg', '/demo-covers/night-ferry.svg',
  ]
  for (let index = 0; index < 20; index += 1) {
    const response = await request.post('/api/libraries/demo/items', {
      data: {
        category: 'movies',
        title: `${title} ${String(index).padStart(2, '0')}`,
        coverImage: bundledCovers[index % bundledCovers.length],
      },
    })
    expect(response.status()).toBe(201)
    createdIds.add((await response.json() as { item: { id: string } }).item.id)
  }

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/movies')
  await page.getByRole('button', { name: 'Search your library' }).click()
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible()
  const rows = page.locator('button.result-item')
  await page.getByPlaceholder('Search your library…').fill(title)
  await expect(rows).toHaveCount(20)
  const ownedTitles = await rows.locator('.result-title').allTextContents()
  expect(ownedTitles).toHaveLength(20)
  expect(ownedTitles.every(value => value.startsWith(title))).toBe(true)
  const body = page.locator('.cmd-body')
  const artwork = []
  for (let index = 0; index < 20; index += 1) {
    const row = rows.nth(index)
    await row.scrollIntoViewIfNeeded()
    const image = row.locator('.result-img img')
    await image.evaluate(element => (element as HTMLImageElement).decode())
    artwork.push(await image.evaluate(element => ({
      title: element.closest('.result-item')?.querySelector('.result-title')?.textContent?.trim(),
      src: (element as HTMLImageElement).getAttribute('src'),
      naturalWidth: (element as HTMLImageElement).naturalWidth,
      naturalHeight: (element as HTMLImageElement).naturalHeight,
    })))
  }
  expect(artwork).toHaveLength(20)
  expect(artwork.every(image => image.naturalWidth > 0 && image.naturalHeight > 0 && bundledCovers.includes(image.src ?? ''))).toBe(true)
  const bodyBox = await body.boundingBox()
  expect(bodyBox).not.toBeNull()
  await page.mouse.move(bodyBox!.x + bodyBox!.width / 2, bodyBox!.y + bodyBox!.height / 2)
  await page.mouse.wheel(0, -12000)
  await expect.poll(() => body.evaluate(element => element.scrollTop)).toBe(0)
  await mkdir(evidenceDir, { recursive: true })
  await page.screenshot({ path: path.join(evidenceDir, 'native-scrollbar-art-loaded-before-input.png'), animations: 'disabled' })
  const before = await body.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return { top: rect.top, right: rect.right, width: rect.width, clientWidth: element.clientWidth, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop, cssWidth: getComputedStyle(element, '::-webkit-scrollbar').width, scrollbarWidth: getComputedStyle(element).scrollbarWidth, gutter: rect.width - element.clientWidth }
  })
  expect(before.cssWidth).toBe('14px')
  expect(before.scrollbarWidth).toBe('auto')
  expect(before.gutter).toBe(14)
  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight)

  const wheelProbe = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.cmd-body')!
    const events: Array<{ defaultPrevented: boolean; target: string; deltaY: number }> = []
    element.addEventListener('wheel', event => events.push({ defaultPrevented: event.defaultPrevented, target: (event.target as Element).className?.toString() ?? '', deltaY: event.deltaY }), { capture: true, once: true })
    ;(window as any).__nativeWheel = events
    const rect = element.getBoundingClientRect()
    return { top: rect.top, left: rect.left, right: rect.right, height: element.clientHeight }
  })
  await page.mouse.move(wheelProbe.right - 24, wheelProbe.top + Math.min(80, wheelProbe.height / 2))
  await page.mouse.wheel(0, 380)
  await expect.poll(() => body.evaluate(element => element.scrollTop), { message: 'trusted wheel over overflowing cmd-body changes native scrollTop' }).toBeGreaterThan(0)
  const afterWheel = await body.evaluate(element => element.scrollTop)
  const wheelEvents = await page.evaluate(() => (window as any).__nativeWheel)
  expect(wheelEvents).toHaveLength(1)
  expect(wheelEvents[0].defaultPrevented).toBe(false)

  const thumb = await body.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const maxScroll = element.scrollHeight - element.clientHeight
    const thumbHeight = Math.max(20, element.clientHeight * element.clientHeight / element.scrollHeight)
    const thumbTop = rect.top + (element.scrollTop / maxScroll) * (element.clientHeight - thumbHeight)
    const x = rect.right - 7
    const y = thumbTop + thumbHeight / 2
    return { x, y, thumbHeight, trackHeight: element.clientHeight, maxScroll, scrollTop: element.scrollTop, hit: document.elementFromPoint(x, y)?.className?.toString() ?? null }
  })
  await page.mouse.move(thumb.x, thumb.y)
  const hover = await body.evaluate(element => ({ thumb: getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor, top: element.scrollTop }))
  await page.mouse.down()
  await page.mouse.move(thumb.x, Math.min(thumb.y + 100, before.top + before.clientHeight - 3), { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => body.evaluate(element => element.scrollTop), { message: 'trusted native scrollbar thumb drag changes native scrollTop' }).toBeGreaterThan(afterWheel)
  const afterDrag = await body.evaluate(element => element.scrollTop)
  await page.screenshot({ path: path.join(evidenceDir, 'native-scrollbar-after-trusted-drag.png'), animations: 'disabled' })
  await writeFile(path.join(evidenceDir, 'native-scrollbar-trusted-input.json'), `${JSON.stringify({ before, wheelProbe, wheelEvents, afterWheel, thumb, hover, afterDrag, artwork }, null, 2)}\n`)
})
