import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import { Buffer } from 'node:buffer'
import path from 'node:path'

const captureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-v363/e2e-migration-a/stage2')
const errors: Array<{ type: string; message: string; url: string; line: number; column: number }> = []
const expectedBrowserErrors: Array<{ type: string; message: string; url: string; line: number; column: number }> = []

function fixtureCover() {
  const crc32 = (data: Buffer) => { let crc = 0xffffffff; for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0) } return (crc ^ 0xffffffff) >>> 0 }
  const chunk = (type: string, data: Buffer) => { const tag = Buffer.from(type), length = Buffer.alloc(4), crc = Buffer.alloc(4); length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([tag, data]))); return Buffer.concat([length, tag, data, crc]) }
  const width = 240, height = 360, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: width }, () => [76, 103, 151]).flat()]), raw = Buffer.alloc(row.length * height)
  for (let y = 0; y < height; y++) row.copy(raw, y * row.length)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

async function create(request: any, category: string, title: string) {
  const response = await request.post('/api/libraries/demo/items', { data: { category, title, status: 'watchlist', localCover: { mimeType: 'image/png', dataBase64: fixtureCover().toString('base64') } } })
  expect(response.status(), await response.text()).toBe(201)
  return (await response.json()).item.id as string
}

async function capture(page: Page, name: string, route: string, viewport: { width: number; height: number }, state: string) {
  if (await page.getByRole('dialog').count()) await expect(page.getByRole('dialog').getByRole('heading')).toBeVisible()
  else await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(async () => { await Promise.all([...document.images].map(image => image.decode().catch(() => undefined))) })
  const geometry = await page.evaluate(() => {
    const rect = (selector: string) => { const element = document.querySelector(selector); if (!element) return null; const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
    return {
      viewport: { width: innerWidth, height: innerHeight }, scrollX, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth,
      identity: rect('.cmd-detail-identity'), personal: rect('.cmd-detail-personal'), reference: rect('.cmd-detail-reference'), activity: rect('.cmd-detail-activity'),
      tracking: rect('.cmd-detail-tracking'), note: rect('.detail-notes textarea'), footer: rect('.cmd-detail-history'),
      rows: [...document.querySelectorAll('.cmd-detail-tracking > *, .cmd-game-tracking-row')].map(el => { const r = el.getBoundingClientRect(); return { selector: el.className || el.tagName.toLowerCase(), y: r.y, x: r.x, width: r.width, height: r.height } }),
      loadedCover: [...document.images].some(image => image.complete && image.naturalWidth > 0),
    }
  })
  expect(geometry.documentWidth, `${name}: horizontal document overflow`).toBe(viewport.width)
  expect(geometry.bodyWidth, `${name}: horizontal body overflow`).toBe(viewport.width)
  expect(geometry.scrollX, `${name}: horizontal page scroll`).toBe(0)
  expect(geometry.loadedCover).toBe(true)
  await mkdir(captureDir, { recursive: true })
  const screenshot = path.join(captureDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, route, viewport, state, screenshot, ...geometry }
}

async function assertSharedOrder(page: Page, category: string, positionExpected = category !== 'movies') {
  const order = await page.evaluate(() => {
    const y = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1
    return { hero: y('.cmd-detail-identity'), reference: y('.cmd-detail-reference'), personal: y('.cmd-detail-personal'), count: y('.cmd-detail-history'), note: y('.detail-notes'), revisit: y('.cmd-detail-revisit'), activity: y('.cmd-detail-activity') }
  })
  expect(order.hero).toBeGreaterThanOrEqual(0)
  expect(order.reference).toBeGreaterThan(order.hero)
  expect(order.personal).toBeGreaterThan(order.reference)
  expect(order.count).toBeGreaterThanOrEqual(order.personal)
  expect(order.note).toBeGreaterThan(order.count)
  expect(order.revisit).toBeGreaterThan(order.note)
  expect(order.activity).toBeGreaterThan(order.revisit)
  if (positionExpected) await expect(page.locator('.cmd-detail-tracking')).toBeVisible()
  return order
}

test('UI-03 stage 2: complete category adapters, persistence and shared B geometry', async ({ page, request }) => {
  test.setTimeout(90_000)
  const fixtures: Array<{ category: string; id: string; title: string; route: string }> = []
  const captures: Array<Record<string, unknown>> = []
  let expectedFailureActive = false
  page.on('console', message => { if (message.type() === 'error') { const loc = message.location(); const record = { type: message.type(), message: message.text(), url: loc.url, line: loc.lineNumber, column: loc.columnNumber }; (expectedFailureActive ? expectedBrowserErrors : errors).push(record) } })
  page.on('pageerror', error => errors.push({ type: 'pageerror', message: error.message, url: page.url(), line: 0, column: 0 }))
  await page.addInitScript(() => { if (!sessionStorage.getItem('ui03-stage2-demo')) { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('ui03-stage2-demo', '1') } })

  const definitions = [
    { category: 'movies', title: 'Stage Two Movie', route: 'movies' },
    { category: 'series', title: 'Stage Two Series', route: 'series' },
    { category: 'anime', title: 'Stage Two Anime Film', route: 'anime', animeType: 'Movie' },
    { category: 'anime', title: 'Stage Two Anime TV', route: 'anime', animeType: 'TV' },
    { category: 'anime', title: 'Stage Two Anime Unknown', route: 'anime', animeType: '' },
    { category: 'books', title: 'Stage Two Book', route: 'books' },
    { category: 'books', title: 'Stage Two Book Unknown Total', route: 'books' },
    { category: 'games', title: 'Stage Two Game', route: 'games' },
  ]
  try {
    for (const definition of definitions) {
      const id = await create(request, definition.category, definition.title)
      fixtures.push({ category: definition.category, id, title: definition.title, route: definition.route })
      if (definition.category === 'movies') await request.post(`/api/libraries/demo/items/${id}/movie-details`, { data: { runtime: 106, director: 'Fixture Director', plot: 'Reference synopsis stays separate from personal notes.' } })
      if (definition.category === 'series') {
        await request.post(`/api/libraries/demo/items/${id}/series-details`, { data: { totalSeasons: 1, totalEpisodes: 10, network: 'Fixture Network', description: 'Series reference synopsis.' } })
        await request.post(`/api/libraries/demo/items/${id}/series-progress`, { data: { season: 1, episode: 5 } })
      }
      if (definition.category === 'anime') {
        if (definition.animeType) await request.post(`/api/libraries/demo/items/${id}/anime-details`, { data: { animeType: definition.animeType, totalEpisodes: definition.animeType === 'Movie' ? 1 : 12, studio: 'Fixture Studio', description: 'Fictional anime reference summary, separate from notes.' } })
        else await request.post(`/api/libraries/demo/items/${id}/anime-details`, { data: { totalEpisodes: 12, description: 'Fictional anime reference summary, separate from notes.' } })
        await request.post(`/api/libraries/demo/items/${id}/anime-progress`, { data: { episode: 5 } })
      }
      if (definition.category === 'books') {
        if (definition.title.includes('Unknown')) {
          await request.post(`/api/libraries/demo/items/${id}/book-details`, { data: { author: 'Fixture Author', isbn: '9780593135204', description: 'Fictional book reference description, separate from notes.' } })
          await request.post(`/api/libraries/demo/items/${id}/book-progress`, { data: { currentPage: 0 } })
        } else {
          await request.post(`/api/libraries/demo/items/${id}/book-details`, { data: { author: 'Fixture Author', totalPages: 320, isbn: '9780593135204', description: 'Fictional book reference description, separate from notes.' } })
          await request.post(`/api/libraries/demo/items/${id}/book-progress`, { data: { currentPage: 148, totalPages: 320, currentChapter: 4, totalChapters: 10 } })
        }
      }
      if (definition.category === 'games') {
        await request.post(`/api/libraries/demo/items/${id}/game-details`, { data: { platform: 'Windows, macOS, Linux', description: 'Provider availability and store summary.' } })
        await request.patch(`/api/libraries/demo/items/${id}/game-tracking`, { data: { playtime: 0, playedOn: 'Steam Deck' } })
      }
    }

    await page.setViewportSize({ width: 1440, height: 1000 })
    for (const fixture of fixtures) {
      await page.setViewportSize({ width: 1440, height: 1000 })
      const route = `/${fixture.route}/${fixture.id}`
      await page.goto(route)
      await expect(page.getByRole('heading', { name: fixture.title, exact: true })).toBeVisible()
      await expect(page.getByRole('region', { name: 'Personal tracking' })).toBeVisible()
      await expect(page.locator('.cmd-detail-reference')).not.toHaveAttribute('open', '')
      await expect(page.locator('.cmd-detail-hero-controls .cmd-status-popover-trigger')).toBeVisible()
      await expect(page.getByLabel('Personal rating')).toBeVisible()
      await expect(page.locator('.cmd-detail-revisit select')).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Personal note' })).toBeVisible()
      await expect(page.getByLabel('Total times')).toBeVisible()
      if (fixture.category === 'movies') await expect(page.getByText('Would watch again?')).toBeVisible()
      if (fixture.category === 'books' && !fixture.title.includes('Unknown')) await expect(page.getByRole('button', { name: 'Edit current page, 148 of 320' })).toBeVisible()
      if (fixture.category === 'books' && fixture.title.includes('Unknown')) await expect(page.getByRole('button', { name: 'Edit current page, 0' })).toBeVisible()
      if (fixture.category === 'series') await expect(page.getByText('Saved position S1 · E5 (legacy)')).toBeVisible()
      if (fixture.category === 'games') {
        await page.getByText('About', { exact: true }).click()
        await expect(page.getByText('0 h')).toBeVisible()
        await expect(page.getByText('Steam Deck')).toBeVisible()
        const reference = page.locator('.cmd-detail-reference')
        await reference.getByText('Game facts').click()
        await expect(reference.getByText('Windows, macOS, Linux')).toBeVisible()
        await expect(reference.getByText(/Total playtime|Played on|Steam Deck/)).toHaveCount(0)
      }
      if (fixture.category === 'books' || fixture.category === 'anime') {
        await page.getByText('About', { exact: true }).click()
        const reference = page.locator('.cmd-detail-reference')
        await expect(reference.getByText(/Fictional (book reference description|anime reference summary), separate from notes\./)).toBeVisible()
        await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
      }
      if (fixture.category === 'anime' && fixture.title.includes('Film')) {
        await expect(page.locator('.cmd-anime-progress-compact')).toHaveCount(0)
        await expect(page.getByText('Episodes', { exact: true })).toHaveCount(0)
      }
      if (fixture.category === 'anime' && !fixture.title.includes('Film')) {
        await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0 of 12')
        await expect(page.getByText('Saved position · E5 (legacy)')).toBeVisible()
        expect(await (await request.get(`/api/libraries/demo/items/${fixture.id}/tracking`)).json()).toMatchObject({ tracked: false, frontier: 0, marks: [], legacyPosition: { episode: 5 } })
      }
      const hasPosition = fixture.category !== 'movies' && !(fixture.category === 'anime' && fixture.title.includes('Film'))
      const desktopOrder = await assertSharedOrder(page, fixture.category, hasPosition)
      captures.push({ ...await capture(page, `${fixture.category}-${fixture.title.toLowerCase().replaceAll(' ', '-')}-desktop`, route, { width: 1440, height: 1000 }, 'loaded category detail with reference expanded where checked'), sharedOrder: desktopOrder })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.reload()
      await expect(page.getByRole('heading', { name: fixture.title, exact: true })).toBeVisible()
      const mobileOrder = await assertSharedOrder(page, fixture.category, hasPosition)
      captures.push({ ...await capture(page, `${fixture.category}-${fixture.title.toLowerCase().replaceAll(' ', '-')}-mobile`, route, { width: 390, height: 844 }, 'loaded after reload at mobile width'), sharedOrder: mobileOrder })
    }

    const movie = fixtures.find(f => f.category === 'movies')!
    await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(`/movies/${movie.id}`)
    await page.getByRole('textbox', { name: 'Personal note' }).fill('Private movie note for the stage 2 proof.')
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${movie.id}`)).json()).item.notes).toBe('Private movie note for the stage 2 proof.')
    await page.getByRole('button', { name: 'Set rating to 5 or 6' }).press('Enter')
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${movie.id}`)).json()).item.rating).toBe(6)
    await page.getByRole('button', { name: '+ Log watch' }).click()
    await page.locator('.cmd-status-popover-trigger').click()
    await page.getByRole('button', { name: 'Active', exact: true }).click()
    await page.locator('.cmd-detail-revisit select').selectOption('yes')
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${movie.id}`)).json()).item).toMatchObject({ consumptionCount: 1, status: 'in_progress', revisit: 1 })
    const noteAndShared = await request.get(`/api/libraries/demo/items/${movie.id}`)
    expect(await noteAndShared.json()).toMatchObject({ item: { notes: 'Private movie note for the stage 2 proof.', consumptionCount: 1, status: 'in_progress', revisit: 1, rating: 6 } })
    const movieReference = page.locator('.cmd-detail-reference')
    await page.getByText('About', { exact: true }).click()
    await movieReference.getByText('Facts & cast').click()
    await expect(movieReference.getByText('1h 46m')).toBeVisible()
    await page.getByRole('button', { name: 'Edit details' }).click()
    const movieDrawer = page.getByRole('dialog')
    await movieDrawer.getByRole('button', { name: 'Other details' }).click()
    await expect(movieDrawer.getByLabel('Runtime (min)')).toHaveValue('106')
    await expect(movieDrawer.getByLabel('Director')).toHaveValue('Fixture Director')
    captures.push(await capture(page, 'movies-metadata-drawer-open-desktop', `/movies/${movie.id}`, { width: 1440, height: 1000 }, 'metadata facts editable apart from personal tracking'))
    await movieDrawer.getByLabel('Director').fill('Edited Fixture Director')
    await movieDrawer.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('Private movie note for the stage 2 proof.')
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${movie.id}`)).json()).details).toMatchObject({ director: 'Edited Fixture Director', runtime: 106 })

    const book = fixtures.find(f => f.category === 'books')!
    await page.goto(`/books/${book.id}`)
    let bookProgressWrites = 0
    page.on('request', req => { if (req.url().includes(`/items/${book.id}/book-progress`)) bookProgressWrites++ })
    await page.getByRole('button', { name: /Edit current page/ }).click()
    await page.getByRole('textbox', { name: 'Current page' }).press('Enter')
    expect(bookProgressWrites).toBe(0)
    await page.getByRole('button', { name: /Edit current page/ }).click()
    await page.getByRole('textbox', { name: 'Current page' }).fill('149')
    await page.getByRole('textbox', { name: 'Current page' }).press('Escape')
    expect(bookProgressWrites).toBe(0)
    await page.getByRole('button', { name: /Edit current page/ }).click()
    await expect(page.getByRole('textbox', { name: 'Current page' })).toBeFocused()
    captures.push(await capture(page, 'books-page-editor-open-desktop', `/books/${book.id}`, { width: 1440, height: 1000 }, 'page editor focused and loaded'))
    await page.getByRole('textbox', { name: 'Current page' }).fill('149')
    await page.locator('.cmd-detail-revisit select').focus()
    await page.locator('.cmd-detail-revisit select').selectOption('yes')
    await expect.poll(() => bookProgressWrites).toBe(1)
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${book.id}`)).json()).details).toMatchObject({ currentPage: 149, totalPages: 320, currentChapter: 4, totalChapters: 10 })
    await page.getByRole('button', { name: /Edit current page/ }).click()
    await page.getByRole('textbox', { name: 'Current page' }).fill('321')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('320 or less')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expectedFailureActive = true
    await page.route(`**/api/libraries/demo/items/${book.id}/book-progress`, route => route.fulfill({ status: 500, body: '{"error":"fixture failure"}' }))
    await page.getByRole('button', { name: /Edit current page/ }).click()
    await page.getByRole('textbox', { name: 'Current page' }).fill('150')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Could not save page')
    await page.unroute(`**/api/libraries/demo/items/${book.id}/book-progress`)
    expectedFailureActive = false
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Edit details' }).click()
    const bookDrawer = page.getByRole('dialog')
    await bookDrawer.getByRole('button', { name: 'Other details' }).click()
    await expect(bookDrawer.getByLabel('ISBN')).toHaveValue('9780593135204')
    await expect(bookDrawer.getByLabel(/current page/i)).toHaveCount(0)
    captures.push(await capture(page, 'books-metadata-drawer-open-desktop', `/books/${book.id}`, { width: 1440, height: 1000 }, 'book reference metadata and ISBN drawer'))
    await bookDrawer.getByLabel('Author').fill('Edited Fixture Author')
    await bookDrawer.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${book.id}`)).json()).details).toMatchObject({ author: 'Edited Fixture Author', description: 'Fictional book reference description, separate from notes.', currentPage: 149, currentChapter: 4, totalChapters: 10 })

    const unknownBook = fixtures.find(f => f.category === 'books' && f.title.includes('Unknown'))!
    await page.goto(`/books/${unknownBook.id}`)
    await page.getByRole('button', { name: 'Edit current page, 0' }).click()
    await page.getByRole('textbox', { name: 'Current page' }).fill('28')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${unknownBook.id}`)).json()).details).toMatchObject({ currentPage: 28, totalPages: null })

    const game = fixtures.find(f => f.category === 'games')!
    await page.goto(`/games/${game.id}`)
    await page.getByRole('button', { name: /0 h/ }).click()
    const hoursInput = page.getByRole('spinbutton', { name: 'Total playtime in hours' })
    await hoursInput.fill('42.5')
    captures.push(await capture(page, 'games-hours-editor-open-desktop', `/games/${game.id}`, { width: 1440, height: 1000 }, 'fractional playtime editor open'))
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playtime: 42.5, playedOn: 'Steam Deck', platform: 'Windows, macOS, Linux' })
    await page.getByRole('button', { name: /42.5 h/ }).click()
    await page.getByRole('spinbutton', { name: 'Total playtime in hours' }).fill('')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playtime: null })
    await page.getByRole('button', { name: /Add hours/ }).click()
    await page.getByRole('spinbutton', { name: 'Total playtime in hours' }).fill('0')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playtime: 0 })
    await page.getByRole('button', { name: 'Edit details' }).click()
    const gameDrawer = page.getByRole('dialog')
    await gameDrawer.getByRole('button', { name: 'Other details' }).click()
    await expect(gameDrawer.getByLabel('Platform availability')).toBeVisible()
    await expect(gameDrawer.getByLabel(/playtime|played on/i)).toHaveCount(0)
    captures.push(await capture(page, 'games-metadata-drawer-open-desktop', `/games/${game.id}`, { width: 1440, height: 1000 }, 'metadata drawer without personal hours or hardware'))
    await gameDrawer.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: /Steam Deck/ }).click()
    await expect(page.getByRole('listbox', { name: 'Played on options' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Search played on' }).press('Escape')
    await expect(page.getByRole('button', { name: /Steam Deck/ })).toBeFocused()
    await expect(page.getByRole('listbox', { name: 'Played on options' })).toHaveCount(0)
    await page.getByRole('button', { name: /Steam Deck/ }).click()
    captures.push(await capture(page, 'games-played-on-picker-open-desktop', `/games/${game.id}`, { width: 1440, height: 1000 }, 'hardware preset picker open'))
    await page.getByRole('option', { name: 'Game Boy Color', exact: true }).click()
    await expect(page.getByRole('button', { name: /Game Boy Color/ })).toBeFocused()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playedOn: 'Game Boy Color' })
    await page.getByRole('button', { name: /Game Boy Color/ }).click()
    await page.getByRole('button', { name: 'Not set', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playedOn: null })
    await page.getByRole('button', { name: 'Not set' }).click()
    await page.getByRole('option', { name: 'Steam Deck', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: /Steam Deck/ }).click()
    await page.getByPlaceholder('Search or choose…').fill('Custom …')
    await page.getByRole('button', { name: 'Custom…' }).click()
    await page.getByRole('textbox', { name: 'Custom played on' }).fill('Portable fixture')
    captures.push(await capture(page, 'games-custom-picker-open-mobile', `/games/${game.id}`, { width: 390, height: 844 }, 'mobile custom hardware editor open'))
    await page.getByRole('button', { name: 'Save', exact: true }).last().click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${game.id}`)).json()).details).toMatchObject({ playedOn: 'Portable fixture' })

    const animeTv = fixtures.find(f => f.title === 'Stage Two Anime TV')!
    await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(`/anime/${animeTv.id}`)
    await page.getByRole('button', { name: 'Edit details' }).click()
    const drawer = page.getByRole('dialog')
    await drawer.getByRole('button', { name: 'Other details' }).click()
    captures.push(await capture(page, 'anime-type-metadata-drawer-open-desktop', `/anime/${animeTv.id}`, { width: 1440, height: 1000 }, 'anime format correction control visible'))
    await drawer.getByLabel('Type').fill('Movie')
    await drawer.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.locator('.cmd-anime-progress-compact')).toHaveCount(0)
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${animeTv.id}`)).json()).details).toMatchObject({ animeType: 'Movie', episode: 5, description: 'Fictional anime reference summary, separate from notes.' })
    await page.getByRole('button', { name: 'Edit details' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Other details' }).click()
    await page.getByRole('dialog').getByLabel('Type').fill('OVA')
    await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click()
    await expect(page.locator('.cmd-tracker-readout')).toContainText('Episode 0 of 12')
    await expect(page.getByText('Saved position · E5 (legacy)')).toBeVisible()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${animeTv.id}`)).json()).details).toMatchObject({ animeType: 'OVA', episode: 5, description: 'Fictional anime reference summary, separate from notes.' })

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/movies/${movie.id}`)
    await page.getByRole('button', { name: 'Back to gallery' }).click()
    await expect(page).toHaveURL(/\/movies$/)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/movies/${movie.id}$`))
    await expect(page.getByRole('heading', { name: 'Stage Two Movie', exact: true })).toBeVisible()

    expect(errors).toEqual([])
    await writeFile(path.join(captureDir, 'ui-03-stage2-categories-evidence.json'), `${JSON.stringify({ captureDir, fixtures: fixtures.map(({ category, id, title, route }) => ({ category, id, title, route: `/${route}/${id}` })), captures, sharedMovieReadback: await noteAndShared.json(), consoleErrors: errors, expectedInjectedFailureConsoleErrors: expectedBrowserErrors }, null, 2)}\n`)
  } finally {
    const cleanupFailures: string[] = []
    for (const fixture of fixtures) {
      try {
        const response = await request.delete(`/api/libraries/demo/items/${fixture.id}`)
        if (response.status() !== 200) cleanupFailures.push(`${fixture.id}: ${response.status()} ${await response.text()}`)
      } catch (error) { cleanupFailures.push(`${fixture.id}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    expect(cleanupFailures, 'failed to delete every UI-03 stage-2 fixture').toEqual([])
  }
})
