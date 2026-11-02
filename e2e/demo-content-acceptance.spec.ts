import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
const demoCatalog = [
  ['anime', 'The Glass Orbit'], ['anime', 'Moss Radio Club'],
  ['movies', 'A Clock for the Tide'], ['movies', 'The Paper Kingdom'],
  ['books', 'The Lantern Archive'], ['books', 'A Field Guide to Small Weather'],
  ['series', 'The Blue Hour Workshop'], ['series', 'Last Stop, Quiet Platform'],
  ['games', 'Copper Garden'], ['games', 'Night Ferry Atlas'],
] as const

async function capture(page: Page, name: string, state: string) {
  await expect(page.getByText(/loading…|loading\.\.\./i)).toHaveCount(0)
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)))
    await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
  })
  const viewport = page.viewportSize()!
  const layout = await page.evaluate(() => ({
    route: location.pathname + location.search,
    viewport: { width: innerWidth, height: innerHeight },
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    images: [...document.images].map(image => ({ src: image.currentSrc, complete: image.complete, naturalWidth: image.naturalWidth })),
    visibleText: document.body.innerText.slice(0, 2500),
    dialog: [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(el => {
      const rect = el.getBoundingClientRect(), style = getComputedStyle(el)
      return rect.width > 0 && rect.height > 0 && style.visibility === 'visible' && Number(style.opacity) > 0
    }).map(el => (el.textContent ?? '').trim().slice(0, 500)),
  }))
  expect(layout.documentWidth, `${name} horizontal overflow`).toBe(viewport.width)
  expect(layout.bodyWidth, `${name} body overflow`).toBe(viewport.width)
  await mkdir(evidenceDir, { recursive: true })
  const screenshot = path.join(evidenceDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, state, screenshot, ...layout }
}

test('demo catalog, local art, editable tracking, personal isolation, and reset restoration', async ({ page, request }) => {
  const errors: string[] = []

  const externalCoverRequests: string[] = []
  const enrichRequests: string[] = []
  const episodeSearchRequests: string[] = []
  const apiReads: string[] = []
  const captures: Array<Record<string, unknown>> = []
  page.on('console', message => {
    if (message.type() !== 'error') return
    const entry = `${message.text()} (${message.location().url || 'unknown URL'})`
    errors.push(entry)
  })
  page.on('pageerror', error => errors.push(`pageerror: ${error.message} (${page.url()})`))
  page.on('request', outgoing => {
    const url = new URL(outgoing.url())
    if (/\/demo-covers\//.test(url.pathname) && url.origin !== new URL(page.context().pages()[0].url() || 'http://127.0.0.1').origin) externalCoverRequests.push(outgoing.url())
    if (/\/api\/libraries\/demo\/items\/[^/?]+\/enrich(?:\?|$)/i.test(url.pathname)) enrichRequests.push(`${outgoing.method()} ${outgoing.url()}`)
    if (/\/api\/libraries\/demo\/tvmaze\/search-episodes(?:\?|$)/i.test(url.pathname)) episodeSearchRequests.push(`${outgoing.method()} ${outgoing.url()}`)
  })
  page.on('response', response => { if (response.url().includes('/api/libraries/')) apiReads.push(`${response.request().method()} ${response.url()} ${response.status()}`) })
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-library-selected')) {
      localStorage.setItem('saga.library', 'demo')
      sessionStorage.setItem('e2e-library-selected', '1')
    }
  })

  await page.goto('/movies')
  await expect(page.getByLabel('Demo library').first()).toBeVisible()
  const listResponse = await request.get('/api/libraries/demo/items')
  expect(listResponse.ok()).toBeTruthy()
  const { items: initialItems } = await listResponse.json() as { items: Array<{ id: string; title: string; category: string; coverImage?: string | null; status: string; notes: string }> }
  expect(initialItems).toHaveLength(10)
  expect(initialItems.map(item => [item.category, item.title]).sort()).toEqual([...demoCatalog].map(row => [...row]).sort())
  expect(new Set(initialItems.map(item => item.category))).toEqual(new Set(['anime', 'movies', 'books', 'series', 'games']))
  expect(initialItems.every(item => item.category !== 'food')).toBe(true)
  expect(initialItems.every(item => item.coverImage?.startsWith('/demo-covers/'))).toBe(true)
  await expect(page.getByRole('button', { name: /The Paper Kingdom/ })).toBeVisible()
  await expect(page.getByText(/loading/i)).toHaveCount(0)
  const coverEvidence: Array<{ src: string; complete: boolean; naturalWidth: number; origin: string }> = []
  const categoryRoutes = ['anime', 'movies', 'books', 'series', 'games']
  for (const category of categoryRoutes) {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/${category}`)
    await expect(page.locator('.cmd-gallery-views').getByRole('button', { name: 'All', exact: true }).getByText('2 items', { exact: true })).toBeVisible()
    for (const [, title] of demoCatalog.filter(([itemCategory]) => itemCategory === category)) {
      await expect(page.locator('.cmd-card-title', { hasText: title })).toBeVisible()
    }
    await page.evaluate(async () => Promise.all([...document.images].map(image => image.decode().catch(() => undefined))))
    const { loaded, origin } = await page.evaluate(() => ({ origin: location.origin, loaded: [...document.images].map(image => ({ src: image.currentSrc, complete: image.complete, naturalWidth: image.naturalWidth, origin: new URL(image.currentSrc).origin })) }))
    expect(loaded).toHaveLength(2)
    expect(loaded.every(image => image.complete && image.naturalWidth > 0 && image.origin === origin && new URL(image.src).pathname.startsWith('/demo-covers/'))).toBe(true)
    coverEvidence.push(...loaded)
    await expect(page.getByText(/loading/i)).toHaveCount(0)
    captures.push(await capture(page, `demo-gallery-${category}-desktop`, `settled ${category} demo gallery; both bundled original covers loaded`))
  }
  expect(coverEvidence).toHaveLength(10)
  expect(new Set(coverEvidence.map(image => image.src)).size).toBe(10)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/anime')
  await page.getByRole('button', { name: /The Glass Orbit/ }).click()
  await expect(page.getByRole('heading', { name: 'The Glass Orbit', exact: true })).toBeVisible()
  const completedEpisode = page.getByRole('button', { name: /Episode/ })
  await expect(completedEpisode).not.toContainText('0 / 12')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/movies')
  await expect(page.getByRole('button', { name: /The Paper Kingdom/ })).toBeVisible()
  captures.push(await capture(page, 'demo-gallery-movies-390x844', 'settled populated demo movie gallery on phone'))
  expect(externalCoverRequests).toEqual([])
  expect(enrichRequests).toEqual([])

  const anime = initialItems.find(item => item.title === 'Moss Radio Club')!
  const book = initialItems.find(item => item.title === 'The Lantern Archive')!
  const editedNote = `Acceptance note ${Date.now()}: saved through the detail editor.`
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/anime')
  await page.getByRole('button', { name: /Moss Radio Club/ }).click()
  await expect(page).toHaveURL(new RegExp(`/anime/${anime.id}$`))
  await expect(page.getByRole('heading', { name: 'Moss Radio Club', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit my notes for Moss Radio Club' }).click()
  await page.getByPlaceholder('Your thoughts...').fill(editedNote)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: `Edit my notes for Moss Radio Club` })).toContainText(editedNote)
  await page.getByRole('button', { name: 'Increase episode' }).click()
  await expect(page.getByRole('button', { name: /Episode/ })).toContainText('5 / 10')
  await expect.poll(async () => (await request.get(`/api/libraries/demo/items/${anime.id}`)).json()).toMatchObject({ item: { notes: editedNote }, details: { episode: 5 } })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Moss Radio Club', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit my notes for Moss Radio Club' })).toContainText(editedNote)
  await expect(page.getByRole('button', { name: /Episode/ })).toContainText('5 / 10')
  await page.getByText('Personal note', { exact: true }).scrollIntoViewIfNeeded()
  captures.push(await capture(page, 'demo-anime-detail-phone', 'anime note and episode progress visibly framed after UI edit and reload'))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/books')
  await page.getByRole('button', { name: /The Lantern Archive/ }).click()
  await expect(page).toHaveURL(new RegExp(`/books/${book.id}$`))
  await expect(page.getByRole('heading', { name: 'The Lantern Archive', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Chapter/ })).toContainText('5 / 20')
  await page.getByRole('button', { name: /Chapter/ }).click()
  await page.getByRole('button', { name: 'Increase chapter' }).click()
  await expect(page.getByRole('button', { name: /Chapter/ })).toContainText('6 / 20')
  await expect.poll(async () => (await request.get(`/api/libraries/demo/items/${book.id}`)).json()).toMatchObject({ details: { currentChapter: 6, currentPage: 72 } })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'The Lantern Archive', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Chapter/ })).toContainText('6 / 20')
  await page.getByText('Personal note', { exact: true }).scrollIntoViewIfNeeded()
  captures.push(await capture(page, 'demo-book-detail-phone', 'book note and chapter/page progress visibly framed and persisted after reload'))

  await page.goto('/settings')
  await expect(page.getByRole('button', { name: 'Open my library' })).toBeVisible()
  await page.getByRole('button', { name: 'Open my library' }).click()
  await expect(page).toHaveURL(/\/movies$/)
  await expect(page.getByText(/Your library is empty|No items yet|nothing here/i)).toBeVisible()
  const personalTitle = `Acceptance Personal ${Date.now()}`
  const search = page.locator('.cmd-input')
  await page.keyboard.press('+')
  await page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Movies' }).click()
  await search.fill(personalTitle)
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveCount(5)
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true }).fill(personalTitle)
  await page.getByRole('button', { name: 'Add to library' }).click()
  await expect(page).toHaveURL(/\/movies\/[A-Za-z0-9_-]+$/)
  await expect(page.getByRole('heading', { name: personalTitle, exact: true })).toBeVisible()
  const personalId = page.url().split('/').pop()!
  const personalDetail = await request.get(`/api/libraries/personal/items/${personalId}`)
  expect(personalDetail.status()).toBe(200)
  expect(await personalDetail.json()).toMatchObject({ item: { id: personalId, title: personalTitle, category: 'movies' }, externalIds: [] })
  expect((await request.get('/api/libraries/personal/items')).status()).toBe(200)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Try demo' }).click()
  await expect(page).toHaveURL(/\/movies$/)
  await expect(page.getByLabel('Demo library').first()).toBeVisible()

  let resetRequests = 0
  page.on('request', outgoing => { if (outgoing.method() === 'POST' && new URL(outgoing.url()).pathname === '/api/libraries/demo/reset') resetRequests++ })
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Reset demo' })).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 1000 })
  captures.push(await capture(page, 'demo-reset-dialog-desktop', 'reset confirmation open before cancellation; demo-only action'))
  await page.getByRole('alertdialog', { name: 'Reset demo' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect(resetRequests).toBe(0)
  expect((await request.get(`/api/libraries/demo/items/${anime.id}`)).status()).toBe(200)
  expect((await request.get(`/api/libraries/demo/items/${anime.id}`)).json()).resolves.toMatchObject({ item: { notes: editedNote }, details: { episode: 5 } })

  await page.getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Reset demo' })).toBeVisible()
  await page.getByRole('alertdialog', { name: 'Reset demo' }).getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByText('Demo reset.')).toBeVisible()
  await expect.poll(() => resetRequests).toBe(1)
  const restoredResponse = await request.get('/api/libraries/demo/items')
  expect(restoredResponse.ok()).toBeTruthy()
  const { items: restoredItems } = await restoredResponse.json() as { items: Array<{ id: string; title: string; category: string; notes: string }> }
  expect(restoredItems).toHaveLength(10)
  expect(restoredItems.map(item => [item.category, item.title]).sort()).toEqual([...demoCatalog].map(row => [...row]).sort())
  const restoredAnimeRecord = restoredItems.find(item => item.title === anime.title)!
  const restoredBookRecord = restoredItems.find(item => item.title === book.title)!
  const restoredAnime = await request.get(`/api/libraries/demo/items/${restoredAnimeRecord.id}`)
  expect(restoredAnime.status()).toBe(200)
  expect(await restoredAnime.json()).toMatchObject({ item: { notes: anime.notes, status: anime.status }, details: { episode: 4 } })
  const restoredBook = await request.get(`/api/libraries/demo/items/${restoredBookRecord.id}`)
  expect(await restoredBook.json()).toMatchObject({ details: { currentChapter: 5, currentPage: 72 } })
  expect((await request.get(`/api/libraries/personal/items/${personalId}`)).status()).toBe(200)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/movies')
  await expect(page.getByRole('button', { name: /The Paper Kingdom/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Acceptance Personal/ })).toHaveCount(0)
  captures.push(await capture(page, 'demo-restored-gallery-desktop', 'restored original ten-item demo gallery; edited annotations/progress reset; personal item retained separately'))
  expect(externalCoverRequests).toEqual([])
  expect(enrichRequests).toEqual([])
  expect(errors).toEqual([])
  expect(episodeSearchRequests).toEqual([])
  await writeFile(path.join(evidenceDir, 'demo-content-checks.json'), `${JSON.stringify({ captures, initialCount: initialItems.length, restoredCount: restoredItems.length, categories: [...new Set(restoredItems.map(item => item.category))].sort(), externalCoverRequests, enrichRequests, episodeSearchRequests, resetRequests, personalId, editedDemoId: anime.id, editedNote, consoleErrors: errors, pageErrors: [], apiReads }, null, 2)}\n`)
})
