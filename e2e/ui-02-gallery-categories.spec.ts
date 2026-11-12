import { expect, test } from '@playwright/test'
import { deflateSync } from 'node:zlib'
import { Buffer } from 'node:buffer'

const itemsApi = '/api/libraries/demo/items'
function png(width: number, height: number, color: [number, number, number]): Buffer {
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
  const row = Buffer.from([0, ...Array.from({ length: width }, () => color).flat()])
  const pixels = Buffer.alloc(row.length * height)
  for (let y = 0; y < height; y++) row.copy(pixels, y * row.length)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

const portrait = png(240, 360, [72, 110, 170])
const landscape = png(480, 220, [140, 80, 50])

test('UI-02 gallery renders canonical progress for all five categories without per-card detail reads', async ({ page, request }, testInfo) => {
  test.setTimeout(90_000)
  const prefix = `UI02 category ${Date.now()}`
  const ids: string[] = []
  const detailGets: string[] = []
  const errors: string[] = []
  page.on('request', outgoing => {
    const url = new URL(outgoing.url())
    if (outgoing.method() === 'GET' && /\/items\/[A-Za-z0-9_-]+$/.test(url.pathname)) detailGets.push(outgoing.url())
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location().url}`) })
  const create = async (category: string, title: string, extra: Record<string, unknown> = {}) => {
    const response = await request.post(itemsApi, { data: { category, title: `${prefix} ${title}`, status: 'watchlist', ...extra } })
    expect(response.status(), await response.text()).toBe(201)
    const id = (await response.json()).item.id as string
    ids.push(id)
    return id
  }
  const post = async (path: string, data: Record<string, unknown>) => {
    const response = await request.post(path, { data })
    expect([200, 201], await response.text()).toContain(response.status())
  }
  try {
    const knownAnime = await create('anime', 'known anime')
    await post(`${itemsApi}/${knownAnime}/anime-details`, { totalEpisodes: 12 })
    await post(`${itemsApi}/${knownAnime}/anime-progress`, { episode: 7 })
    const unknownAnime = await create('anime', 'unknown anime')
    await post(`${itemsApi}/${unknownAnime}/anime-progress`, { episode: 4 })
    const zeroTotalAnime = await create('anime', 'zero total rejected')
    const zeroTotalResponse = await request.post(`${itemsApi}/${zeroTotalAnime}/anime-details`, { data: { totalEpisodes: 0 } })
    expect(zeroTotalResponse.status(), await zeroTotalResponse.text()).toBe(400)
    await post(`${itemsApi}/${zeroTotalAnime}/anime-progress`, { episode: 3 })
    await create('anime', 'absent anime')

    const series = await create('series', 'series progress')
    await post(`${itemsApi}/${series}/series-details`, { totalSeasons: 2, totalEpisodes: 16 })
    await post(`${itemsApi}/${series}/series-progress`, { season: 2, episode: 4 })

    const book = await create('books', 'book pages', { coverImage: 'https://covers.invalid/ui02-portrait.png' })
    await post(`${itemsApi}/${book}/book-progress`, { currentPage: 123, totalPages: 410, currentChapter: 5, totalChapters: 20 })
    const chapterBook = await create('books', 'chapter only')
    await post(`${itemsApi}/${chapterBook}/book-progress`, { currentPage: 0, totalPages: 410, currentChapter: 12 })

    const movie = await create('movies', 'no movie progress')
    const game = await create('games', 'landscape game', { coverImage: 'https://covers.invalid/ui02-landscape.png' })

    await page.route('https://covers.invalid/ui02-portrait.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: portrait }))
    await page.route('https://covers.invalid/ui02-landscape.png', route => route.fulfill({ status: 200, contentType: 'image/png', body: landscape }))
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.setViewportSize({ width: 1440, height: 1000 })

    const visit = async (category: string) => {
      await page.goto(`/${category}`)
      const gallery = page.getByRole('region', { name: 'Gallery results' })
      await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
      await expect(gallery.getByRole('button', { name: new RegExp(prefix) }).first()).toBeVisible()
      return gallery
    }
    let gallery = await visit('anime')
    const card = (title: string) => gallery.getByRole('button', { name: new RegExp(`${prefix} ${title}`) })
    await expect(card('known anime').locator('.cmd-card-meta')).toContainText('Ep 7/12')
    await expect(card('unknown anime').locator('.cmd-card-meta')).toContainText('Ep 4')
    await expect(card('zero total rejected').locator('.cmd-card-meta')).toContainText('Ep 3')
    await expect(card('absent anime').locator('.cmd-card-meta')).toHaveText(/^\s*$/)
    expect(detailGets).toEqual([])
    await card('known anime').click()
    await expect(page.getByRole('heading', { name: `${prefix} known anime`, exact: true })).toBeVisible()
    await expect(page.getByText('Saved position · E7 (legacy)')).toBeVisible()
    expect(await (await request.get(`${itemsApi}/${knownAnime}/tracking`)).json()).toMatchObject({ tracked: false, frontier: 0, marks: [], legacyPosition: { episode: 7 } })
    const uiProgressResponse = page.waitForResponse(response => response.request().method() === 'POST' && response.url().includes(`/items/${knownAnime}/tracking`))
    await page.getByRole('button', { name: 'Mark episode 1 watched' }).click()
    expect((await uiProgressResponse).status()).toBe(200)
    expect(await (await request.get(`${itemsApi}/${knownAnime}/tracking`)).json()).toMatchObject({ frontier: 1, watchedCount: 1, marks: [{ seasonKey: 'anime:main', episodeNumber: 1 }], legacyPosition: { episode: 7 } })
    expect((await (await request.get(`${itemsApi}/${knownAnime}`)).json()).details.episode).toBe(7)
    await page.getByRole('button', { name: 'Mark episode 2 watched' }).click()
    await expect.poll(async () => {
      const response = await request.get(`${itemsApi}?category=anime`)
      expect(response.status()).toBe(200)
      const body = await response.json() as { items: Array<{ id: string; galleryProgress?: { currentEpisode: number; totalEpisodes: number | null } }> }
      return body.items.find(item => item.id === knownAnime)?.galleryProgress ?? null
    }).toEqual(expect.objectContaining({ currentEpisode: 2, totalEpisodes: 12 }))
    await page.getByRole('button', { name: /Back to gallery/ }).click()
    gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(card('known anime').locator('.cmd-card-meta')).toContainText('Ep 2/12')

    gallery = await visit('series')
    await expect(gallery.getByRole('button', { name: new RegExp(`${prefix} series progress`) }).locator('.cmd-card-meta')).toContainText('S2 · E4')

    gallery = await visit('books')
    await expect(gallery.getByRole('button', { name: new RegExp(`${prefix} book pages`) }).locator('.cmd-card-meta')).toContainText('p. 123/410')
    await expect(gallery.getByRole('button', { name: new RegExp(`${prefix} chapter only`) }).locator('.cmd-card-meta')).toContainText('Ch. 12')
    const portraitCard = gallery.getByRole('button', { name: new RegExp(`${prefix} book pages`) })
    const portraitImage = portraitCard.locator('img')
    await expect(portraitImage).toHaveCSS('object-fit', 'cover')
    await expect.poll(() => portraitImage.evaluate((el: HTMLImageElement) => [el.complete, el.naturalWidth, el.naturalHeight])).toEqual([true, 240, 360])

    gallery = await visit('movies')
    const movieCard = gallery.getByRole('button', { name: new RegExp(`${prefix} no movie progress`) })
    await expect(movieCard.locator('.cmd-card-meta')).toHaveText(/^\s*$/)
    gallery = await visit('games')
    const gameCard = gallery.getByRole('button', { name: new RegExp(`${prefix} landscape game`) })
    await expect(gameCard.locator('.cmd-card-meta')).toHaveText(/^\s*$/)
    const gameImage = gameCard.locator('img')
    await expect(gameImage).toHaveCSS('object-fit', 'contain')
    await expect.poll(() => gameImage.evaluate((el: HTMLImageElement) => [el.complete, el.naturalWidth, el.naturalHeight])).toEqual([true, 480, 220])

    expect(new Set(detailGets)).toEqual(new Set([`http://127.0.0.1:${process.env.SAGA_E2E_WEB_PORT ?? '33004'}/api/libraries/demo/items/${knownAnime}`]))
    expect(errors).toEqual([])
  } finally {
    testInfo.setTimeout(testInfo.timeout + 30_000)
    const cleanupFailures: string[] = []
    for (const id of ids) {
      try {
        const response = await request.delete(`${itemsApi}/${id}`)
        if (response.status() !== 200) cleanupFailures.push(`${id}: ${response.status()} ${await response.text()}`)
      } catch (error) { cleanupFailures.push(`${id}: ${String(error)}`) }
    }
    expect(cleanupFailures, 'failed to delete every UI-02 category fixture').toEqual([])
  }
})
