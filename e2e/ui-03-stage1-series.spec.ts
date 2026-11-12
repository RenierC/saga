import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import { Buffer } from 'node:buffer'
import path from 'node:path'

const captureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-v363/e2e-migration-a/stage1')
function portraitPng(width: number, height: number): Buffer {
  const crc32 = (data: Buffer) => {
    let crc = 0xffffffff
    for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0) }
    return (crc ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const tag = Buffer.from(type), length = Buffer.alloc(4), crc = Buffer.alloc(4)
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([tag, data])))
    return Buffer.concat([length, tag, data, crc])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: width }, () => [72, 110, 170]).flat()])
  const pixels = Buffer.alloc(row.length * height)
  for (let y = 0; y < height; y++) row.copy(pixels, y * row.length)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

test('UI-03 stage 1 series B: persistence, source separation, guide, drawer and return path', async ({ page, request }) => {
  const title = 'The Lantern Station'
  const privateNote = `Personal draft remains private ${Date.now()}`
  const metadataDescription = `Reference synopsis updated ${Date.now()}`
  const errors: Array<{ message: string; url: string }> = []
  const consoleMessages: Array<{ type: string; message: string; url: string; line: number; column: number }> = []
  const apiTraffic: string[] = []
  const captures: Array<Record<string, unknown>> = []
  let itemId: string | null = null
  let manualFallbackItemId: string | null = null

  page.on('console', message => {
    const location = message.location()
    consoleMessages.push({ type: message.type(), message: message.text(), url: location.url, line: location.lineNumber, column: location.columnNumber })
    if (message.type() === 'error') errors.push({ message: message.text(), url: location.url })
  })
  page.on('pageerror', error => errors.push({ message: error.message, url: page.url() }))
  page.on('response', response => {
    if (response.url().includes('/api/libraries/')) apiTraffic.push(`${response.request().method()} ${response.url()} ${response.status()}`)
  })

  const portrait = portraitPng(240, 360)
  const create = await request.post('/api/libraries/demo/items', { data: { category: 'series', title, status: 'in_progress', localCover: { mimeType: 'image/png', dataBase64: portrait.toString('base64') } } })
  expect(create.status(), await create.text()).toBe(201)
  itemId = (await create.json()).item.id as string

  try {
    for (const [pathName, data] of [
      ['series-details', { totalSeasons: 2, totalEpisodes: 3, network: 'Fixture Network', showStatus: 'Ended', description: 'Original reference synopsis with enough context for this series.' }],
      ['series-progress', { season: 1, episode: 1 }],
    ] as const) {
      const response = await request.post(`/api/libraries/demo/items/${itemId}/${pathName}`, { data })
      expect(response.status(), await response.text()).toBe(pathName === 'series-details' ? 201 : 200)
    }
    const externalId = await request.post(`/api/libraries/demo/items/${itemId}/external-ids`, {
      data: { source: 'tvmaze', externalId: '90003', canonicalUrl: 'https://www.tvmaze.com/shows/90003/fixture-series' },
    })
    expect(externalId.status(), await externalId.text()).toBe(201)

    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e-library-selected')) {
        localStorage.setItem('saga.library', 'demo')
        sessionStorage.setItem('e2e-library-selected', '1')
      }
    })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/series')
    await expect(page.getByRole('button', { name: new RegExp(title) })).toBeVisible()
    await page.getByRole('button', { name: new RegExp(title) }).click()
    await expect(page).toHaveURL(new RegExp(`/series/${itemId}$`))
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Personal tracking' })).toBeVisible()
    await expect(page.locator('.cmd-status-popover-trigger')).toBeVisible()
    await expect(page.locator('.cmd-detail-reference')).not.toHaveAttribute('open', '')
    await page.getByText('About', { exact: true }).click()
    await expect(page.getByRole('link', { name: 'TVmaze' })).toHaveAttribute('href', 'https://www.tvmaze.com/shows/90003/fixture-series')
    await expect(page.getByText('Saved position S1 · E1 (legacy)')).toBeVisible()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('S1 · Episode 0')
    const loadedCover = page.locator('.cmd-detail-cover img')
    await expect(loadedCover).toBeVisible()
    await expect.poll(() => loadedCover.evaluate(image => ({ width: (image as HTMLImageElement).naturalWidth, height: (image as HTMLImageElement).naturalHeight }))).toEqual({ width: 240, height: 360 })

    await page.getByRole('textbox', { name: 'Personal note' }).fill(privateNote)
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${itemId}`)).json()).item.notes).toBe(privateNote)
    await page.getByRole('button', { name: 'Correct completion count' }).click()
    await expect(page.getByRole('spinbutton', { name: 'Total times' })).toBeVisible()
    captures.push(await capture(page, 'series-b-count-editor-desktop-1440x1000', 'tracked total-times correction editor open'))
    await page.getByRole('spinbutton', { name: 'Total times' }).fill('4')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect((await (await request.get(`/api/libraries/demo/items/${itemId}`)).json()).item.consumptionCount).toBe(0)
    await page.getByRole('button', { name: 'Log completion' }).click()
    await expect(page.getByText('Watched once')).toBeVisible()
    const readback = await request.get(`/api/libraries/demo/items/${itemId}`)
    expect(readback.status(), await readback.text()).toBe(200)
    expect(await readback.json()).toMatchObject({ item: { notes: privateNote, consumptionCount: 1 }, details: { description: 'Original reference synopsis with enough context for this series.', season: 1, episode: 1 } })

    await expect(page.getByText('Notes saved', { exact: true })).toHaveCount(0)
    captures.push(await capture(page, 'series-b-desktop-collapsed-1440x1000', 'loaded series B desktop with episode guide collapsed'))
    const guideToggle = page.getByRole('button', { name: 'Episodes', exact: true })
    await guideToggle.click()
    await expect(page.getByRole('button', { name: 'Episode 2', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Episode 2', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${itemId}`)).json()).details).toMatchObject({ season: 1, episode: 1 })
    await page.getByRole('button', { name: 'Episode 1', exact: true }).click()
    await page.getByRole('button', { name: 'Only E1', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${itemId}`)).json()).details).toMatchObject({ season: 1, episode: 1 })
    captures.push(await capture(page, 'series-b-desktop-1440x1000', 'loaded series B with episode guide expanded'))

    await page.getByRole('button', { name: 'Edit details' }).click()
    const drawer = page.getByRole('dialog', { name: 'Edit details' })
    await expect(drawer).toBeVisible()
    await drawer.getByLabel('Description').fill(metadataDescription)
    captures.push(await capture(page, 'series-b-drawer-desktop-1440x1000', 'metadata drawer open over loaded series B'))
    await drawer.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText(metadataDescription)).toBeVisible()
    await expect.poll(async () => {
      const afterMetadata = await request.get(`/api/libraries/demo/items/${itemId}`)
      if (!afterMetadata.ok()) return { status: afterMetadata.status() }
      return afterMetadata.json()
    }).toMatchObject({ item: { notes: privateNote }, details: { description: metadataDescription } })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(privateNote)
    await page.getByText('About', { exact: true }).click()
    await expect(page.getByText(metadataDescription)).toBeVisible()
    const mobileCapture = await capture(page, 'series-b-mobile-390x844', 'loaded series B after reload at mobile viewport')
    expect(mobileCapture.documentWidth).toBe(390)
    captures.push(mobileCapture)
    const mobileOrder = await page.evaluate(() => {
      const y = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1
      return { identity: y('.cmd-detail-identity'), personal: y('.cmd-detail-personal'), reference: y('.cmd-detail-reference'), activity: y('.cmd-detail-activity') }
    })
    expect(mobileOrder.identity).toBeLessThan(mobileOrder.reference)
    expect(mobileOrder.reference).toBeLessThan(mobileOrder.personal)
    expect(mobileOrder.personal).toBeLessThan(mobileOrder.activity)

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page).toHaveURL(/\/series$/)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/series/${itemId}$`))
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/series$/)
    await page.getByRole('button', { name: 'Open my library' }).click()
    await expect(page).toHaveURL(/\/series$/)
    await expect(page.getByRole('button', { name: new RegExp(title) })).toHaveCount(0)
    const demoAfterSwitch = await request.get(`/api/libraries/demo/items/${itemId}`)
    const personalAfterSwitch = await request.get(`/api/libraries/personal/items/${itemId}`)
    expect(demoAfterSwitch.status()).toBe(200)
    expect(personalAfterSwitch.status()).toBe(404)
    await page.goto('/settings')
    await expect(page.getByRole('button', { name: 'Try demo' })).toBeVisible()
    await page.getByRole('button', { name: 'Try demo' }).click()
    await expect(page).toHaveURL(/\/movies$/)
    await page.goto('/series')
    await expect(page.getByRole('button', { name: new RegExp(title) })).toBeVisible()
    const manualCreate = await request.post('/api/libraries/demo/items', { data: { category: 'series', title: 'The Blue Hour Workshop', status: 'in_progress' } })
    expect(manualCreate.status(), await manualCreate.text()).toBe(201)
    manualFallbackItemId = (await manualCreate.json()).item.id as string
    const manualProgress = await request.post(`/api/libraries/demo/items/${manualFallbackItemId}/series-progress`, { data: { season: 1, episode: 4 } })
    expect(manualProgress.status(), await manualProgress.text()).toBe(200)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/series/${manualFallbackItemId}`)
    await expect(page.getByRole('heading', { name: 'The Blue Hour Workshop', exact: true })).toBeVisible()
    await expect(page.getByText('Saved position S1 · E4 (legacy)')).toBeVisible()
    await page.getByRole('button', { name: 'Episodes', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Mark episodes watched' })).toBeVisible()
    captures.push(await capture(page, 'series-b-manual-fallback-desktop-1440x1000', 'unknown episode total with manual fallback guide open'))
    await page.getByLabel('Episode', { exact: true }).fill('5')
    await page.getByRole('button', { name: 'Through', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${manualFallbackItemId}/tracking`)).json()).frontier).toBe(5)
    expect((await (await request.get(`/api/libraries/demo/items/${manualFallbackItemId}`)).json()).details).toMatchObject({ season: 1, episode: 4 })
    await page.getByRole('button', { name: 'Unmark' }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${manualFallbackItemId}`)).json()).details).toMatchObject({ season: 1, episode: 4 })
    await page.getByRole('button', { name: 'Episodes', exact: true }).click()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('S1 · Episode 4')
    await expect(page.getByText('Saved position S1 · E4 (legacy)')).toBeVisible()
    const manualTrackingResponse = await request.get(`/api/libraries/demo/items/${manualFallbackItemId}/tracking`)
    expect(manualTrackingResponse.status()).toBe(200)
    const manualTracking = await manualTrackingResponse.json()
    expect(manualTracking).toMatchObject({ frontier: 4, watchedCount: 4 })
    expect(manualTracking.marks.map((mark: { episodeNumber: number }) => mark.episodeNumber).sort((a: number, b: number) => a - b)).toEqual([1, 2, 3, 4])
    expect(errors).toEqual([])
    await writeFile(path.join(captureDir, 'ui-03-stage1-series-evidence.json'), `${JSON.stringify({ route: `/series/${itemId}`, source: 'TVmaze fixture 90003', personalNote: privateNote, referenceSynopsis: metadataDescription, captures, mobileOrder, librarySwitchReadback: { demoStatus: demoAfterSwitch.status(), personalStatus: personalAfterSwitch.status(), selectedDemoAfterSwitchBack: await page.evaluate(() => localStorage.getItem('saga.library')) }, apiTraffic, consoleMessages, consoleAndPageErrors: errors }, null, 2)}\n`)
  } finally {
    const cleanupErrors: string[] = []
    for (const id of [itemId, manualFallbackItemId]) {
      if (!id) continue
      try {
        const cleanup = await request.delete(`/api/libraries/demo/items/${id}`)
        if (cleanup.status() !== 200) cleanupErrors.push(`${id}: HTTP ${cleanup.status()} ${await cleanup.text()}`)
      } catch (error) { cleanupErrors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    expect(cleanupErrors).toEqual([])
  }
})

async function capture(page: import('@playwright/test').Page, name: string, state: string) {
  await expect(page.getByText(/loading…|loading\.\.\./i)).toHaveCount(0)
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)))
    await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
  })
  const viewport = page.viewportSize()!
  const geometry = await page.evaluate(() => ({
    route: location.pathname + location.search,
    viewport: { width: innerWidth, height: innerHeight },
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    content: [...document.querySelectorAll('.cmd-detail-identity,.cmd-detail-personal,.cmd-detail-reference,.cmd-detail-activity')].map(el => {
      const rect = el.getBoundingClientRect()
      return { className: el.className, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }),
    visibleDialogs: [...document.querySelectorAll('[role="dialog"]')].filter(el => el.getBoundingClientRect().width > 0).map(el => (el.textContent ?? '').slice(0, 500)),
    images: [...document.images].map(image => ({ src: image.currentSrc, complete: image.complete, naturalWidth: image.naturalWidth })),
  }))
  expect(geometry.documentWidth, `${name} document overflow`).toBe(viewport.width)
  expect(geometry.bodyWidth, `${name} body overflow`).toBe(viewport.width)
  await mkdir(captureDir, { recursive: true })
  const screenshot = path.join(captureDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, state, screenshot, ...geometry }
}
