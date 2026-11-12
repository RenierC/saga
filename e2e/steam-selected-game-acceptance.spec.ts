import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import { deflateSync } from 'node:zlib'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/steam-selected-game-acceptance')
const ownedPersonalFixtureIds: string[] = []
test.afterEach(async ({ request }) => {
  const failures: string[] = []
  for (const id of ownedPersonalFixtureIds.splice(0)) {
    try {
      const response = await request.delete(`/api/libraries/personal/items/${id}`)
      if (response.status() !== 200) failures.push(`${id}: ${response.status()} ${await response.text()}`)
    } catch (error) { failures.push(`${id}: ${String(error)}`) }
  }
  expect(failures, 'failed to delete every Steam acceptance fixture').toEqual([])
})

function rasterPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const crc32 = (data: Buffer) => {
    let value = 0xffffffff
    for (const byte of data) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0) }
    return (value ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const name = Buffer.from(type)
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])))
    return Buffer.concat([length, name, data, checksum])
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()])
  const pixels = Buffer.alloc(row.length * height)
  for (let y = 0; y < height; y++) row.copy(pixels, y * row.length)
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}
const portraitPng = rasterPng(600, 900, [60, 100, 160])
const headerPng = rasterPng(460, 215, [120, 80, 40])
function isFixtureImage(url: URL): boolean {
  if (url.hostname === 'shared.akamai.steamstatic.com') return /^\/store_item_assets\/steam\/apps\/(?:1145360|620)\/(?:header\.jpg|library_600x900\.jpg)$/.test(url.pathname)
  return url.hostname === 'covers.openlibrary.org' && /^\/b\/id\/(?:101|202)-M\.jpg$/.test(url.pathname)
}

test('selects later Steam candidate, creates once, enriches selected identity, and reloads', async ({ page, request }) => {
  await mkdir(evidenceDir, { recursive: true })
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'personal')
    sessionStorage.setItem('e2e-library-selected', '1')
  })
  const errors: string[] = []
  const resolveRequests: string[] = []
  const externalRequests: string[] = []
  const createRequests: string[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url || 'unknown URL'})`) })
  page.on('pageerror', error => errors.push(`pageerror: ${error.message} (${page.url()})`))
  page.on('request', outgoing => {
    const url = new URL(outgoing.url())
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) externalRequests.push(outgoing.url())
    if (/\/api\/libraries\/personal\/resolve/.test(outgoing.url())) resolveRequests.push(outgoing.url())
    if (outgoing.method() === 'POST' && /\/api\/libraries\/personal\/items(?:\?|$)/.test(outgoing.url())) createRequests.push(outgoing.url())
  })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.continue()
    if (route.request().resourceType() === 'image' && isFixtureImage(url)) return route.fulfill({ status: 200, contentType: 'image/png', body: /library_600x900|\/b\/id\//.test(url.pathname) ? portraitPng : headerPng })
    return route.abort()
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/games')
  await page.keyboard.press('+')
  const search = page.locator('.cmd-input')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Games' }).click()
  const response = page.waitForResponse(r => /\/api\/libraries\/personal\/resolve/.test(r.url()) && new URL(r.url()).searchParams.get('q') === 'Hades' && r.status() === 200)
  await search.fill('Hades')
  const resolved = await response
  const resolvedBody = await resolved.json() as { results: Array<{ source: string; externalId: string; title: string }> }
  expect(resolvedBody.results).toContainEqual(expect.objectContaining({ source: 'steam', externalId: '1145360', title: 'Hades' }))
  const candidate = page.getByText('Hades', { exact: true })
  await expect(candidate).toBeVisible()
  const createResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/personal/items' && response.ok())
  await candidate.click()
  const id = ((await (await createResponse).json()) as { item: { id: string } }).item.id
  ownedPersonalFixtureIds.push(id)
  await expect(page).toHaveURL(new RegExp(`/games/${id}$`))
  await expect(page.getByRole('heading', { name: 'Hades', exact: true })).toBeVisible()
  await expect.poll(async () => {
    const item = await request.get(`/api/libraries/personal/items/${id}`)
    if (!item.ok()) return null
    const body = await item.json() as { externalIds?: Array<{ source: string; externalId: string; canonicalUrl: string }> }
    return body.externalIds?.find(external => external.source === 'steam') ?? null
  }).toMatchObject({ source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' })
  const itemResponse = await request.get(`/api/libraries/personal/items/${id}`)
  const item = await itemResponse.json() as { item: { id: string; title: string; notes: string; coverImage: string | null }; details?: { platform?: string | null; description?: string | null } }
  expect(item.item).toMatchObject({ id, title: 'Hades', notes: '' })
  expect(item.details?.description).toBe('Defy the god of the dead as you hack and slash out of the Underworld.')
  await page.getByText('About', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Game summary' })).toContainText(item.details?.description ?? '')
  const notesSurface = page.getByRole('textbox', { name: 'Personal note' })
  await expect(notesSurface).toHaveValue('')
  await expect(notesSurface).toHaveAttribute('placeholder', 'Leave your thoughts here…')
  const gameCover = page.getByRole('button', { name: 'View full-size cover for Hades' }).locator('img')
  await expect(gameCover).toHaveCSS('object-fit', 'cover')
  await expect.poll(() => gameCover.evaluate(image => { const img = image as HTMLImageElement; return { complete: img.complete, width: img.naturalWidth, height: img.naturalHeight } })).toEqual({ complete: true, width: 600, height: 900 })
  const imageLayout = await gameCover.evaluate(image => {
    const img = image as HTMLImageElement
    const rect = img.getBoundingClientRect()
    return { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit, frame: { width: rect.width, height: rect.height, ratio: Number((rect.width / rect.height).toFixed(3)) } }
  })
  expect(imageLayout.frame.ratio).toBeCloseTo(2 / 3, 1)
  await expect(page.getByRole('link', { name: 'Steam' })).toHaveAttribute('href', 'https://store.steampowered.com/app/1145360')
  await expect.poll(() => request.get(`/api/libraries/personal/items/${id}`).then(async r => ((await r.json()) as { details?: { platform?: string | null } }).details?.platform ?? null)).toBe('windows, mac')
  expect(createRequests).toHaveLength(1)
  expect(resolveRequests).toHaveLength(1)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hades', exact: true })).toBeVisible()
  await page.getByText('About', { exact: true }).click()
  const reloadedSummary = page.getByRole('region', { name: 'Game summary' })
  await expect(reloadedSummary.getByRole('heading', { name: 'Summary' })).toBeVisible()
  await expect(reloadedSummary).toContainText('Defy the god of the dead as you hack and slash out of the Underworld.')
  await expect(reloadedSummary).not.toContainText('Leave your thoughts here…')
  await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
  expect(await request.get(`/api/libraries/personal/items/${id}`).then(r => r.status())).toBe(200)
  const facts = page.locator('details').filter({ has: page.locator('summary').getByText('Game facts', { exact: true }) }).last()
  await facts.locator('summary').click()
  await expect(facts.getByText('windows, mac', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Steam' })).toHaveAttribute('href', 'https://store.steampowered.com/app/1145360')
  await page.screenshot({ path: path.join(evidenceDir, 'steam-hades-detail-desktop-1440x1000.png'), fullPage: true })
  expect(externalRequests.every(url => isFixtureImage(new URL(url)))).toBe(true)
  expect(errors).toEqual([])
  console.log(`owner-feedback portrait metrics ${JSON.stringify(imageLayout)}`)
})

test('Steam header fallback keeps the full landscape raster visible with contain fit', async ({ page, request }) => {
  await mkdir(evidenceDir, { recursive: true })
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'personal'); sessionStorage.setItem('e2e-library-selected', '1') })
  const errors: string[] = []
  const externalRequests: string[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url || 'unknown URL'})`) })
  page.on('pageerror', error => errors.push(`pageerror: ${error.message} (${page.url()})`))
  page.on('request', outgoing => { if (!['127.0.0.1', 'localhost'].includes(new URL(outgoing.url()).hostname)) externalRequests.push(outgoing.url()) })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.continue()
    if (route.request().resourceType() === 'image' && isFixtureImage(url)) return route.fulfill({ status: 200, contentType: 'image/png', body: /library_600x900|\/b\/id\//.test(url.pathname) ? portraitPng : headerPng })
    return route.abort()
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/games')
  await page.keyboard.press('+')
  const input = page.locator('.cmd-input')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Games' }).click()
  const responsePromise = page.waitForResponse(response => /\/api\/libraries\/personal\/resolve/.test(response.url()) && new URL(response.url()).searchParams.get('q') === 'Portal' && response.status() === 200)
  await input.fill('Portal')
  await responsePromise
  const createResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/libraries/personal/items' && response.ok())
  await page.getByText('Portal', { exact: true }).click()
  const id = ((await (await createResponse).json()) as { item: { id: string } }).item.id
  ownedPersonalFixtureIds.push(id)
  await expect(page).toHaveURL(new RegExp(`/games/${id}$`))
  await expect(page.getByRole('heading', { name: 'Portal', exact: true })).toBeVisible()
  await expect.poll(async () => {
    const response = await request.get(`/api/libraries/personal/items/${id}`)
    if (!response.ok()) return null
    const body = await response.json() as { item: { coverImage: string | null }; details?: { description?: string | null; steamPortraitChecked?: boolean } }
    return { coverImage: body.item.coverImage, description: body.details?.description, checked: body.details?.steamPortraitChecked }
  }).toEqual({ coverImage: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/header.jpg', description: 'Aperture Science invites you to solve puzzles with a portal device.', checked: true })
  const headerImage = page.getByRole('button', { name: 'View full-size cover for Portal' }).locator('img')
  await expect(headerImage).toHaveCSS('object-fit', 'contain')
  await expect.poll(() => headerImage.evaluate(image => { const img = image as HTMLImageElement; return { complete: img.complete, width: img.naturalWidth, height: img.naturalHeight } })).toEqual({ complete: true, width: 460, height: 215 })
  const layout = await headerImage.evaluate(image => {
    const img = image as HTMLImageElement
    const rect = img.getBoundingClientRect()
    return { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit, frame: { width: rect.width, height: rect.height, ratio: Number((rect.width / rect.height).toFixed(3)) } }
  })
  expect(layout.frame.ratio).toBeCloseTo(2 / 3, 1)
  await page.getByText('About', { exact: true }).click()
  const summary = page.getByRole('region', { name: 'Game summary' })
  await expect(summary).toContainText('Aperture Science invites you to solve puzzles with a portal device.')
  await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
  await page.screenshot({ path: path.join(evidenceDir, 'steam-portal-landscape-header-fallback-1440x1000.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('heading', { name: 'Portal', exact: true })).toBeVisible()
  await expect(headerImage).toHaveCSS('object-fit', 'contain')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({ path: path.join(evidenceDir, 'steam-portal-landscape-header-fallback-390x844.png'), fullPage: true })
  expect(externalRequests.every(url => isFixtureImage(new URL(url)))).toBe(true)
  expect(errors).toEqual([])
  console.log(`owner-feedback landscape fallback metrics ${JSON.stringify(layout)}`)
})

test('legacy platform-only Steam item repairs summary and portrait without changing notes or curated metadata', async ({ page, request }) => {
  await mkdir(evidenceDir, { recursive: true })
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'personal'); sessionStorage.setItem('e2e-library-selected', '1') })
  const errors: string[] = []
  const externalRequests: string[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url || 'unknown URL'})`) })
  page.on('pageerror', error => errors.push(`pageerror: ${error.message} (${page.url()})`))
  page.on('request', outgoing => { if (!['127.0.0.1', 'localhost'].includes(new URL(outgoing.url()).hostname)) externalRequests.push(outgoing.url()) })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.continue()
    if (route.request().resourceType() === 'image' && isFixtureImage(url)) return route.fulfill({ status: 200, contentType: 'image/png', body: /library_600x900|\/b\/id\//.test(url.pathname) ? portraitPng : headerPng })
    return route.abort()
  })
  const header = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg?t=1758127023'
  const create = async (title: string, coverImage: string, notes: string) => {
    const response = await request.post('/api/libraries/personal/items', { data: { category: 'games', title, notes, coverImage, providerIdentity: { source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' } } })
    expect(response.status()).toBe(201)
    const body = await response.json() as { item: { id: string } }
    ownedPersonalFixtureIds.push(body.item.id)
    return body.item.id
  }
  const legacyId = await create(`Legacy Hades ${Date.now()}`, header, 'Keep my legacy notes')
  const platformOnly = await request.post(`/api/libraries/personal/items/${legacyId}/game-details`, { data: { platform: 'windows, mac' } })
  expect(platformOnly.status()).toBe(201)
  const curatedCover = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg?curated=1'
  const curatedId = await create(`Curated Hades ${Date.now()}`, curatedCover, 'Keep curated notes')
  const curatedDetails = await request.post(`/api/libraries/personal/items/${curatedId}/game-details`, { data: { platform: 'windows, mac', description: 'Curated Hades summary' } })
  expect(curatedDetails.status()).toBe(201)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/games/${legacyId}`)
  await expect(page.getByRole('heading', { name: /Legacy Hades/ })).toBeVisible()
  await expect.poll(async () => {
    const response = await request.get(`/api/libraries/personal/items/${legacyId}`)
    const body = await response.json() as { item: { coverImage: string | null; notes: string }; details?: { description?: string | null; platform?: string | null; descriptionChecked?: boolean } }
    return { coverImage: body.item.coverImage, notes: body.item.notes, description: body.details?.description, platform: body.details?.platform, checked: body.details?.descriptionChecked }
  }).toEqual({ coverImage: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/library_600x900.jpg', notes: 'Keep my legacy notes', description: 'Defy the god of the dead as you hack and slash out of the Underworld.', platform: 'windows, mac', checked: true })
  await page.getByText('About', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Game summary' })).toContainText('Defy the god of the dead as you hack and slash out of the Underworld.')
  await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('Keep my legacy notes')
  const portrait = page.getByRole('button', { name: /View full-size cover for Legacy Hades/ }).locator('img')
  await expect(portrait).toHaveCSS('object-fit', 'cover')
  await expect.poll(() => portrait.evaluate(image => { const img = image as HTMLImageElement; return { complete: img.complete, width: img.naturalWidth, height: img.naturalHeight } })).toEqual({ complete: true, width: 600, height: 900 })
  const portraitRatio = await portrait.evaluate(image => { const r = image.getBoundingClientRect(); return r.width / r.height })
  expect(portraitRatio).toBeCloseTo(2 / 3, 1)
  await page.screenshot({ path: path.join(evidenceDir, 'legacy-platform-only-game-repaired-1440x1000.png'), fullPage: true })
  const completeLegacyId = await create(`Complete legacy Hades ${Date.now()}`, 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg', 'Keep complete legacy notes')
  const completeDetails = await request.post(`/api/libraries/personal/items/${completeLegacyId}/game-details`, { data: { platform: 'windows, mac', description: 'Already complete legacy summary' } })
  expect(completeDetails.status()).toBe(201)
  await page.goto(`/games/${completeLegacyId}`)
  await expect(page.getByRole('heading', { name: /Complete legacy Hades/ })).toBeVisible()
  await expect.poll(async () => {
    const response = await request.get(`/api/libraries/personal/items/${completeLegacyId}`)
    const body = await response.json() as { item: { coverImage: string | null; notes: string }; details?: { description?: string | null; steamPortraitChecked?: boolean } }
    return { coverImage: body.item.coverImage, notes: body.item.notes, description: body.details?.description, portraitChecked: body.details?.steamPortraitChecked }
  }).toEqual({ coverImage: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/library_600x900.jpg', notes: 'Keep complete legacy notes', description: 'Already complete legacy summary', portraitChecked: true })
  const curated = await request.get(`/api/libraries/personal/items/${curatedId}`)
  expect(await curated.json()).toMatchObject({ item: { coverImage: curatedCover, notes: 'Keep curated notes' }, details: { description: 'Curated Hades summary', platform: 'windows, mac' } })
  expect(externalRequests.every(url => isFixtureImage(new URL(url)))).toBe(true)
  expect(errors).toEqual([])
})
