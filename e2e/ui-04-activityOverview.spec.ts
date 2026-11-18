import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import path from 'node:path'

type Library = 'demo' | 'personal'
type Viewport = { width: number; height: number }

const captureRoot = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
const desktops: Viewport = { width: 1440, height: 1000 }
const phone: Viewport = { width: 390, height: 844 }
const coverBytes = readFileSync(path.resolve('src/api/fixtures/local-cover.png')).toString('base64')

async function createItem(request: APIRequestContext, library: Library, category: string, title: string, rating?: number, withCover = false) {
  const response = await request.post(`/api/libraries/${library}/items`, {
    data: {
      category,
      title,
      ...(rating === undefined ? {} : { rating }),
      ...(withCover ? { localCover: { mimeType: 'image/png', dataBase64: coverBytes } } : {}),
    },
  })
  expect(response.status(), `create ${library} ${category} fixture`).toBe(201)
  return ((await response.json()) as { item: { id: string } }).item.id
}

async function createBook(request: APIRequestContext, library: Library, title: string, options: { rating?: number; genres?: string[]; currentPage?: number; withCover?: boolean } = {}) {
  const id = await createItem(request, library, 'books', title, options.rating, options.withCover)
  try {
    if (options.genres) {
      const details = await request.post(`/api/libraries/${library}/items/${id}/book-details`, { data: { genres: options.genres } })
      expect(details.ok(), `book details for ${title}`).toBeTruthy()
    }
    if (options.currentPage !== undefined) {
      const progress = await request.post(`/api/libraries/${library}/items/${id}/book-progress`, { data: { currentPage: options.currentPage } })
      expect(progress.ok(), `book progress for ${title}`).toBeTruthy()
    }
    return id
  } catch (error) {
    expect((await request.delete(`/api/libraries/${library}/items/${id}`)).status()).toBe(200)
    throw error
  }
}

async function createAnime(request: APIRequestContext, library: Library, title: string, genres: string[], episode: number) {
  const id = await createItem(request, library, 'anime', title)
  try {
    const details = await request.post(`/api/libraries/${library}/items/${id}/anime-details`, { data: { genres } })
    expect(details.ok(), `anime details for ${title}`).toBeTruthy()
    const progress = await request.post(`/api/libraries/${library}/items/${id}/anime-progress`, { data: { episode } })
    expect(progress.ok(), `anime progress for ${title}`).toBeTruthy()
    return id
  } catch (error) {
    expect((await request.delete(`/api/libraries/${library}/items/${id}`)).status()).toBe(200)
    throw error
  }
}

async function proveActivityOverviewSeed(request: APIRequestContext, library: Library, expectedTitles: string[]) {
  const response = await request.get(`/api/libraries/${library}/activity?offset=0&limit=10`)
  expect(response.ok()).toBeTruthy()
  const overview = await response.json() as {
    journal: { total: number; titles: Array<{ title: string }> }
    additions: { total: number }
    genreCoverage: { eligibleTitleCount: number; genres: Array<{ genre: string; titleCount: number; appreciation: { ratedCount: number; unratedCount: number; meanRating: number | null }; titles: Array<{ title: string }> }>; missingGenreTitleCount: number }
  }
  for (const title of expectedTitles) expect(overview.journal.titles.map(row => row.title)).toContain(title)
  return overview
}

async function selectDemo(page: Page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-library-selected')) {
      localStorage.setItem('saga.library', 'demo')
      sessionStorage.setItem('e2e-library-selected', '1')
    }
  })
}

async function captureLoaded(page: Page, name: string, viewport: Viewport, state: string) {
  await assertNoLoading(page)
  await mkdir(captureRoot, { recursive: true })
  const evidence = await page.evaluate(() => {
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden'
    }
    const rect = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector)
      if (!element || !visible(element)) return null
      const box = element.getBoundingClientRect()
      return { x: box.x, y: box.y, left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height }
    }
    const controls = [...document.querySelectorAll('main button, main a, [role="dialog"] button')]
      .filter(visible).map(element => {
        const box = element.getBoundingClientRect()
        return { name: (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 90), left: box.left, right: box.right, top: box.top, bottom: box.bottom }
      })
    return {
      url: location.href,
      viewport: { width: innerWidth, height: innerHeight },
      documentScrollWidth: document.documentElement.scrollWidth,
      loadingTextPresent: /loading(?:…|\.\.\.)/i.test(document.querySelector('main')?.textContent ?? ''),
      activityHeading: rect('main h1'),
      periodGroup: rect('[role="group"][aria-label="Period"]'),
      dateNavigation: rect('.activity-date-nav'),
      mediaGroup: rect('[role="group"][aria-label="Media category"]'),
      picker: rect('[role="dialog"][aria-label^="Choose "]'),
      onRecordHeading: rect('.activity-section-heading h2'),
      controls,
      images: [...document.querySelectorAll('main img')].map(image => ({ src: (image as HTMLImageElement).currentSrc, complete: (image as HTMLImageElement).complete, naturalWidth: (image as HTMLImageElement).naturalWidth, naturalHeight: (image as HTMLImageElement).naturalHeight })),
    }
  })
  expect(evidence.documentScrollWidth).toBeLessThanOrEqual(viewport.width)
  expect(evidence.loadingTextPresent).toBe(false)
  expect(evidence.activityHeading).not.toBeNull()
  expect(evidence.periodGroup).not.toBeNull()
  expect(evidence.mediaGroup).not.toBeNull()
  if (/picker/i.test(state)) expect(evidence.picker).not.toBeNull()
  for (const control of evidence.controls) {
    expect(control.left, `${control.name} left edge`).toBeGreaterThanOrEqual(-1)
    expect(control.right, `${control.name} right edge`).toBeLessThanOrEqual(viewport.width + 1)
  }
  if (evidence.picker) {
    expect(evidence.picker.left).toBeGreaterThanOrEqual(0)
    expect(evidence.picker.right).toBeLessThanOrEqual(viewport.width)
    expect(evidence.picker.top).toBeGreaterThanOrEqual(0)
    expect(evidence.picker.bottom).toBeLessThanOrEqual(viewport.height)
  }
  if (viewport.width <= 390 && evidence.dateNavigation) {
    expect(Math.abs(evidence.periodGroup!.left - evidence.dateNavigation.left)).toBeLessThanOrEqual(2)
    expect(Math.abs(evidence.periodGroup!.right - evidence.dateNavigation.right)).toBeLessThanOrEqual(2)
  }
  const artifact = `${name}-${viewport.width}x${viewport.height}`
  await writeFile(path.join(captureRoot, `${artifact}.json`), `${JSON.stringify({ name, state, screenshot: `${artifact}.png`, ...evidence }, null, 2)}\n`)
  await page.screenshot({ path: path.join(captureRoot, `${artifact}.png`), animations: 'disabled' })
}

function collectPageErrors(page: Page) {
  const errors: Array<{ text: string; url: string }> = []
  page.on('console', message => {
    if (message.type() === 'error') errors.push({ text: message.text(), url: message.location().url || page.url() })
  })
  page.on('pageerror', error => errors.push({ text: error.message, url: page.url() }))
  return errors
}

async function assertNoLoading(page: Page) {
  await expect(page.locator('.activity-page')).not.toContainText(/loading(?:…|\.\.\.)/i)
}

async function selectAllTime(page: Page) {
  const period = page.getByRole('group', { name: 'Period' })
  await period.getByRole('button', { name: 'All time' }).click()
  await expect(page.getByRole('button', { name: 'Previous period' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Next period' })).toHaveCount(0)
}

test('loaded record and genre evidence remains distinct, current, and responsive', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const suffix = Date.now()
  const zeroRating = `UI04 zero rating ${suffix}`
  const animeTitle = `UI04 anime evidence ${suffix}`
  const unknownTitle = `UI04 unknown genres ${suffix}`
  const reflectionOnly = `UI04 reflection only ${suffix}`
  const ids: string[] = []
  try {
    ids.push(await createBook(request, 'demo', zeroRating, { rating: 0, genres: ['Drama', 'Coming of Age'], currentPage: 42, withCover: true }))
    ids.push(await createAnime(request, 'demo', animeTitle, ['Drama'], 8))
    ids.push(await createBook(request, 'demo', unknownTitle, { currentPage: 12 }))
    ids.push(await createBook(request, 'demo', reflectionOnly, { rating: 6 }))
    const reflection = await request.patch(`/api/libraries/demo/items/${ids.at(-1)}`, { data: { notes: 'Private reflection fixture.' } })
    expect(reflection.ok()).toBeTruthy()
    const api = await proveActivityOverviewSeed(request, 'demo', [zeroRating, animeTitle, unknownTitle, reflectionOnly])
    const drama = api.genreCoverage.genres.find(entry => entry.genre === 'Drama')
    expect(drama?.titleCount).toBe(2)
    expect(drama?.appreciation).toMatchObject({ ratedCount: 1, unratedCount: 1, meanRating: 0 })
    expect(api.genreCoverage.missingGenreTitleCount).toBeGreaterThanOrEqual(1)
    expect(api.genreCoverage.eligibleTitleCount).toBeGreaterThanOrEqual(3)

    await selectDemo(page)
    await page.setViewportSize(desktops)
    await page.goto('/activity')
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible()
    await selectAllTime(page)
    await expect(page.getByRole('heading', { name: 'On record' })).toBeVisible()
    const journal = page.locator('.activity-panel').first()
    await expect(journal.getByRole('button', { name: new RegExp(zeroRating) })).toBeVisible()
    await expect(journal.getByText(/Recorded page position: 42/)).toBeVisible()
    await expect(page.getByText(/pages read|hours consumed|hours played/i)).toHaveCount(0)
    await expect(journal.getByRole('button', { name: new RegExp(reflectionOnly) })).toBeVisible()
    const fallbackRow = journal.locator('.activity-row-wrap').filter({ has: page.getByRole('button', { name: `Show records for ${animeTitle}` }) })
    await expect(fallbackRow.locator('.activity-cover img')).toHaveCount(0)
    await expect(fallbackRow.locator('.activity-cover svg')).toBeVisible()
    await expect(page.getByText('Drama', { exact: true })).toBeVisible()
    const dramaGroup = page.locator('.activity-genre').filter({ has: page.getByRole('button', { name: /Drama/ }) })
    await expect(dramaGroup.getByText(/2 titles/)).toBeVisible()
    await expect(dramaGroup.getByText(/Current saved mean 0\/10/)).toBeVisible()
    await expect(dramaGroup.getByText(/1 rated · 1 unrated/)).toBeVisible()
    await expect(page.getByText(`${api.genreCoverage.missingGenreTitleCount} of ${api.genreCoverage.eligibleTitleCount} titles with recorded progress or completion have no saved genres.`)).toBeVisible()
    await page.getByText('About these figures').click()
    await expect(page.getByText(/missing genres and unrated titles do not mean dislike/)).toBeVisible()
    await expect.poll(() => page.locator('main img').evaluateAll(images => images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true)

    await captureLoaded(page, 'ui04-loaded-desktop', desktops, 'API-backed All time activity with a decoded local raster cover, records, genre coverage and metadata-gap evidence')
    const dramaToggle = dramaGroup.getByRole('button', { name: /Drama/ })
    await dramaToggle.click()
    await expect(dramaToggle).toHaveAttribute('aria-expanded', 'true')
    const genreRecord = dramaGroup.getByRole('button', { name: `Show records for ${zeroRating}` })
    await expect(genreRecord).toBeVisible()
    await genreRecord.click()
    await expect(dramaGroup.getByText('Recorded page position: 42')).toBeVisible()
    await captureLoaded(page, 'ui04-genre-expanded-desktop', desktops, 'Drama supporting titles and exact records expanded')

    // The same title is deliberately present in the journal and genre evidence;
    // scope the repeated accessible control to the journal row before expanding.
    const journalRow = journal.getByRole('button', { name: `Show records for ${zeroRating}` })
    await journalRow.click()
    await expect(journal.locator('.activity-records').getByText('Recorded page position: 42')).toBeVisible()
    await expect(journal.getByText('No records in this period.')).toHaveCount(0)
    await page.setViewportSize(phone)
    await page.reload()
    await selectAllTime(page)
    await expect(page.locator('.activity-row-wrap').filter({ hasText: zeroRating })).toBeVisible()
    await expect.poll(() => page.locator('main img').evaluateAll(images => images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await captureLoaded(page, 'ui04-loaded-phone', phone, 'API-backed loaded All time record and genre page with decoded local raster cover at 390px')
    const phoneDrama = page.locator('.activity-genre').filter({ has: page.getByRole('button', { name: /Drama/ }) })
    await phoneDrama.getByRole('button', { name: /Drama/ }).click()
    await phoneDrama.getByRole('button', { name: `Show records for ${zeroRating}` }).click()
    await expect(phoneDrama.getByText('Recorded page position: 42')).toBeVisible()
    await phoneDrama.scrollIntoViewIfNeeded()
    await captureLoaded(page, 'ui04-genre-expanded-phone', phone, 'Drama supporting titles and exact records expanded on phone')
    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Month' }).click()
    await assertNoLoading(page)
    const mobilePeriodLayout = await page.evaluate(() => {
      const box = (selector: string) => { const rect = document.querySelector(selector)!.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } }
      return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, modes: box('[role="group"][aria-label="Period"]'), navigation: box('.activity-date-nav') }
    })
    expect(mobilePeriodLayout.scrollWidth).toBeLessThanOrEqual(phone.width)
    expect(Math.abs(mobilePeriodLayout.modes.left - mobilePeriodLayout.navigation.left)).toBeLessThanOrEqual(2)
    expect(Math.abs(mobilePeriodLayout.modes.right - mobilePeriodLayout.navigation.right)).toBeLessThanOrEqual(2)
    await mkdir(captureRoot, { recursive: true })
    await writeFile(path.join(captureRoot, 'ui04-phone-period-geometry.json'), `${JSON.stringify(mobilePeriodLayout, null, 2)}\n`)
    for (const width of [360, 390, 599, 600, 700, 899, 900, 1101, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible()
      const measurement = await page.evaluate(() => {
        const box = (selector: string) => { const el = document.querySelector<HTMLElement>(selector)!; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, display: getComputedStyle(el).display } }
        return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, heading: box('.activity-header'), filters: box('.activity-filters'), modes: box('.activity-modes'), navigation: box('.activity-date-nav'), media: box('[role="group"][aria-label="Media category"]'), games: box('[role="group"][aria-label="Media category"] button:last-child'), next: box('[aria-label="Next period"]'), totals: box('.activity-totals'), sectionHeadings: [...document.querySelectorAll('.activity-section-heading')].map(el => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left } }) }
      })
      expect(measurement.scrollWidth).toBeLessThanOrEqual(width)
      expect(measurement.games.left).toBeGreaterThanOrEqual(measurement.media.left - 1)
      expect(measurement.games.right).toBeLessThanOrEqual(measurement.media.right + 1)
      expect(measurement.next.left).toBeGreaterThanOrEqual(measurement.navigation.left - 1)
      expect(measurement.next.right).toBeLessThanOrEqual(measurement.navigation.right + 1)
      expect(measurement.navigation.bottom).toBeLessThanOrEqual(measurement.media.top + 1)
      expect(measurement.heading.bottom).toBeLessThanOrEqual(measurement.filters.top)
      expect(measurement.filters.bottom).toBeLessThanOrEqual(measurement.totals.top)
      if (width <= 390) {
        expect(Math.abs(measurement.modes.left - measurement.navigation.left)).toBeLessThanOrEqual(2)
        expect(Math.abs(measurement.modes.right - measurement.navigation.right)).toBeLessThanOrEqual(2)
        expect(measurement.modes.bottom).toBeLessThanOrEqual(measurement.navigation.top)
      }
      if (width === 1440) expect(Math.abs(measurement.sectionHeadings[0].top - measurement.sectionHeadings[1].top)).toBeLessThanOrEqual(2)
      if (width === 1101) {
        await captureLoaded(page, 'ui04-intermediate-expanded', { width, height: 844 }, 'loaded month with expanded sidebar')
        await page.getByRole('button', { name: 'Collapse sidebar' }).click()
        await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
        await captureLoaded(page, 'ui04-intermediate-collapsed', { width, height: 844 }, 'loaded month with collapsed sidebar')
        await page.getByRole('button', { name: 'Expand sidebar' }).click()
      }
      await writeFile(path.join(captureRoot, `ui04-geometry-${width}.json`), `${JSON.stringify(measurement, null, 2)}\n`)
    }
    await page.setViewportSize({ width: 1101, height: 800 })
    await page.getByRole('button', { name: 'Week', exact: true }).click()
    const contrastRow = page.locator('.activity-row-wrap').filter({ hasText: zeroRating })
    const liveContrast = async (selectors: string[]) => page.evaluate((list) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d')!
      const rgba = (color: string) => {
        ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1)
        return [...ctx.getImageData(0, 0, 1, 1).data]
      }
      const blend = (top: number[], bottom: number[]) => {
        const a = top[3] / 255, b = bottom[3] / 255, out = a + b * (1 - a)
        return out ? [0, 1, 2].map(i => (top[i] * a + bottom[i] * b * (1 - a)) / out).concat(out * 255) : [0, 0, 0, 0]
      }
      const luminance = (rgb: number[]) => rgb.slice(0, 3).map(v => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 }).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0)
      return list.map(selector => {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element) throw new Error(`Missing contrast target ${selector}`)
        const layers: number[][] = []
        for (let node: HTMLElement | null = element; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor))
        const background = layers.reverse().reduce((under, over) => blend(over, under), [255, 255, 255, 255])
        const color = blend(rgba(getComputedStyle(element).color), background)
        const a = luminance(color), b = luminance(background)
        return { selector, color, background, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }
      })
    }, selectors)
    for (const theme of ['command', 'catppuccin', 'tokyo-night']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await expect(contrastRow).toBeVisible()
      const toggle = contrastRow.locator('.activity-journal-row')
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      await expect(contrastRow.locator('.activity-record time').first()).toBeVisible()
      await page.mouse.move(0, 0)
      const ordinary = await liveContrast(['.activity-genre-count', '.activity-genre-panel > .activity-subtle', '.activity-totals', '.activity-dates', '.activity-record time', '.activity-title small', '.activity-genre-button small'])
      await page.locator('.activity-genre-button').first().hover()
      const genreHover = await liveContrast(['.activity-genre-button:hover .activity-genre-count', '.activity-genre-button:hover small'])
      await contrastRow.locator('.activity-journal-row').hover()
      const rowHover = await liveContrast(['.activity-journal-row:hover .activity-dates', '.activity-journal-row:hover .activity-title small'])
      for (const entry of [...ordinary, ...genreHover, ...rowHover]) expect(entry.ratio, `${theme} ${entry.selector}`).toBeGreaterThanOrEqual(4.5)
      await writeFile(path.join(captureRoot, `ui04-contrast-${theme}.json`), JSON.stringify({ theme, url: page.url(), viewport: page.viewportSize(), ordinary, genreHover, rowHover }, null, 2))
      await page.screenshot({ path: path.join(captureRoot, `ui04-contrast-${theme}.png`), animations: 'disabled' })
      const games = page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Games' })
      const style = async () => games.evaluate(element => { const s = getComputedStyle(element); return { color: s.color, background: s.backgroundColor, outlineColor: s.outlineColor, outlineStyle: s.outlineStyle } })
      await page.mouse.move(0, 0)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      const normal = await style()
      await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `cleanup-${theme}-normal.png`), animations: 'disabled' })
      const normalContrast = await liveContrast(['.activity-categories button:last-child'])
      await games.hover()
      const hover = await style()
      await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `cleanup-${theme}-hover.png`), animations: 'disabled' })
      const hoverContrast = await liveContrast(['.activity-categories button:last-child'])
      await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Books' }).focus()
      await page.keyboard.press('Tab')
      await expect(games).toBeFocused()
      const focus = await style()
      await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `cleanup-${theme}-focus.png`), animations: 'disabled' })
      const focusContrast = await liveContrast(['.activity-categories button:last-child'])
      expect(focus.outlineStyle).toBe('solid')
      await games.click()
      const selected = await style()
      await page.mouse.move(0, 0)
      await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `cleanup-${theme}-selected.png`), animations: 'disabled' })
      const selectedContrast = await liveContrast(['.activity-categories button:last-child'])
      await page.getByRole('button', { name: /^Choose week:/ }).click()
      await expect(page.getByRole('dialog', { name: 'Choose week' })).toBeVisible()
      const picker = await page.getByRole('dialog', { name: 'Choose week' }).evaluate(element => { const s = getComputedStyle(element); return { color: s.color, background: s.backgroundColor } })
      const pickerContrast = await liveContrast(['.activity-picker-grid .outside', '.activity-picker-grid button[aria-pressed="true"]'])
      const selectedDay = page.locator('.activity-picker-grid button[aria-pressed="true"]').first()
      const pickerStyle = async () => selectedDay.evaluate(el => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return { color: s.color, background: s.backgroundColor, outline: s.outlineStyle, outlineColor: s.outlineColor, outlineWidth: s.outlineWidth, outlineOffset: s.outlineOffset, width: r.width, height: r.height } })
      const pickerNormal = await pickerStyle()
      await selectedDay.hover()
      const pickerHover = await pickerStyle()
      await page.keyboard.press('Tab')
      await selectedDay.focus()
      const pickerFocus = await pickerStyle()
      await page.getByRole('dialog', { name: 'Choose week' }).screenshot({ path: path.join(captureRoot, `cleanup-${theme}-picker-focus.png`), animations: 'disabled' })
      await writeFile(path.join(captureRoot, `cleanup-${theme}-picker.json`), JSON.stringify({ pickerNormal, pickerHover, pickerFocus }, null, 2))
      for (const entry of [...normalContrast, ...hoverContrast, ...focusContrast, ...selectedContrast, ...pickerContrast]) expect(entry.ratio, `${theme} control ${entry.selector}`).toBeGreaterThanOrEqual(4.5)
      await writeFile(path.join(captureRoot, `ui04-theme-${theme}.json`), JSON.stringify({ theme, url: page.url(), viewport: page.viewportSize(), normal, hover, focus, selected, picker, normalContrast, hoverContrast, focusContrast, selectedContrast, pickerContrast }, null, 2))
      await page.screenshot({ path: path.join(captureRoot, `ui04-theme-${theme}.png`), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'All', exact: true }).click()
    }
    expect(errors).toEqual([])
  } finally {
    const responses = await Promise.all(ids.map(id => request.delete(`/api/libraries/demo/items/${id}`)))
    for (const response of responses) expect(response.status()).toBe(200)
  }
})

test('month, year, and cross-month week browsing is draft-only until selection', async ({ page, request }) => {
  test.setTimeout(60_000)
  const title = `UI04 picker ${Date.now()}`
  const id = await createBook(request, 'demo', title, { genres: ['Essay'], currentPage: 19, withCover: true })
  const errors = collectPageErrors(page)
  try {
    await proveActivityOverviewSeed(request, 'demo', [title])
    await page.clock.install({ now: new Date('2026-11-17T12:00:00.000Z') })
    await selectDemo(page)
    await page.setViewportSize(desktops)
    await page.goto('/activity')
    await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible()
    const monthTrigger = page.getByRole('button', { name: /^Choose month:/ })
    const originalMonth = await monthTrigger.getAttribute('aria-label')
    await monthTrigger.click()
    const monthPicker = page.getByRole('dialog', { name: 'Choose month' })
    await expect(monthPicker).toBeVisible()
    await expect.poll(() => page.locator('main img').evaluateAll(images => images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await captureLoaded(page, 'ui04-month-picker-open-desktop', desktops, 'month picker open over loaded API-backed activity with local cover')
    await monthPicker.getByRole('button', { name: 'Choose calendar year' }).click()
    await expect(monthPicker.getByRole('button', { name: '2026', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await monthPicker.getByRole('button', { name: 'Previous calendar page' }).click()
    await expect(monthTrigger).toHaveAttribute('aria-label', originalMonth!)
    await page.keyboard.press('Escape')
    await expect(monthPicker).toHaveCount(0)
    await expect(monthTrigger).toBeFocused()
    await expect(monthTrigger).toHaveAttribute('aria-label', originalMonth!)

    await monthTrigger.click()
    await expect(monthPicker).toBeVisible()
    await monthPicker.getByRole('button', { name: 'Choose calendar year' }).click()
    await page.getByRole('heading', { name: 'Activity', exact: true }).click()
    await expect(monthPicker).toHaveCount(0)
    await expect(monthTrigger).toHaveAttribute('aria-label', originalMonth!)
    await expect(page.getByRole('button', { name: 'Books' })).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Books' }).click()
    await expect(page.getByRole('button', { name: 'Books' })).toHaveAttribute('aria-pressed', 'true')
    await monthTrigger.click()
    await monthPicker.getByRole('button', { name: 'Choose calendar year' }).click()
    await monthPicker.getByRole('button', { name: '2026', exact: true }).click()
    await monthPicker.getByRole('button', { name: 'Nov', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Choose month: November 2026$/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Books' })).toHaveAttribute('aria-pressed', 'true')
    await mkdir(captureRoot, { recursive: true })
    await writeFile(path.join(captureRoot, 'ui04-month-picker-desktop.json'), JSON.stringify({ state: 'November 2026 committed; Books remains selected' }, null, 2))

    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Year' }).click()
    const yearTrigger = page.getByRole('button', { name: /^Choose year:/ })
    await yearTrigger.click()
    const yearPicker = page.getByRole('dialog', { name: 'Choose year' })
    await expect(yearPicker).toBeVisible()
    await yearPicker.getByRole('button', { name: 'Previous calendar page' }).click()
    await expect(yearTrigger).toHaveAttribute('aria-label', /2026/)
    await captureLoaded(page, 'ui04-year-picker-open-desktop', desktops, 'year picker open after browsing without committing')
    await yearPicker.getByRole('button', { name: 'Next calendar page' }).click()
    await yearPicker.getByRole('button', { name: '2023', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Choose year: 2023$/ })).toBeVisible()

    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Month' }).click()
    await page.getByRole('button', { name: /^Choose month:/ }).click()
    await page.getByRole('dialog', { name: 'Choose month' }).getByRole('button', { name: 'Choose calendar year' }).click()
    await page.getByRole('dialog', { name: 'Choose month' }).getByRole('button', { name: '2026', exact: true }).click()
    await page.getByRole('dialog', { name: 'Choose month' }).getByRole('button', { name: 'Nov', exact: true }).click()
    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Week' }).click()
    const weekTrigger = page.getByRole('button', { name: /^Choose week:/ })
    await weekTrigger.click()
    const weekPicker = page.getByRole('dialog', { name: 'Choose week' })
    await expect(weekPicker).toBeVisible()
    await weekPicker.getByRole('button', { name: 'Choose calendar year' }).click()
    await weekPicker.getByRole('button', { name: '2026', exact: true }).click()
    await weekPicker.getByRole('button', { name: /Week of Nov 16, 2026.*Nov 22, 2026, select/ }).first().click()
    await expect(page.getByRole('button', { name: /^Choose week: Nov 16, 2026 – Nov 22, 2026$/ })).toBeVisible()

    await weekTrigger.click()
    await expect(weekPicker).toBeVisible()
    await weekPicker.getByRole('button', { name: 'Choose calendar year' }).click()
    await weekPicker.getByRole('button', { name: '2026', exact: true }).click()
    const crossMonthSunday = weekPicker.getByRole('button', { name: /Week of Oct 26, 2026.*Nov 1, 2026, select 11\/1\/2026/ })
    await expect(crossMonthSunday).toBeVisible()
    await expect.poll(() => page.locator('main img').evaluateAll(images => images.some(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
    await captureLoaded(page, 'ui04-week-picker-open-desktop', desktops, 'Monday-first week picker with Oct 26-Nov 1 cross-month week over loaded API-backed activity')
    const expectedBounds = await page.evaluate(() => ({ from: new Date(2026, 9, 26).toISOString(), to: new Date(2026, 10, 2).toISOString() }))
    const selectedResponse = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/libraries/demo/activity' && url.searchParams.get('from') === expectedBounds.from && url.searchParams.get('to') === expectedBounds.to && url.searchParams.get('category') === 'books'
    })
    await crossMonthSunday.click()
    await expect(page.getByRole('button', { name: /^Choose week: Oct 26, 2026 – Nov 1, 2026$/ })).toBeVisible()
    const response = await selectedResponse
    expect(response.ok()).toBeTruthy()
    expect((await response.json()).period).toMatchObject({ from: expectedBounds.from, to: expectedBounds.to, category: 'books', basis: 'recordedAt' })
    await page.setViewportSize(phone)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible()
    const phoneFilter = page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Books' })
    await phoneFilter.click()
    for (const mode of ['Month', 'Year', 'Week'] as const) {
      await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: mode }).click()
      const trigger = page.getByRole('button', { name: new RegExp(`^Choose ${mode.toLowerCase()}:`) })
      await trigger.click()
      await expect(page.getByRole('dialog', { name: `Choose ${mode.toLowerCase()}` })).toBeVisible()
      await captureLoaded(page, `ui04-${mode.toLowerCase()}-picker-open-phone`, phone, `${mode} picker open on phone over loaded activity`)
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
      await expect(phoneFilter).toHaveAttribute('aria-pressed', 'true')
    }
    const phoneWeek = page.getByRole('button', { name: /^Choose week:/ })
    await phoneWeek.click()
    await page.getByRole('dialog', { name: 'Choose week' }).getByRole('button', { name: /Week of Oct 26, 2026.*Nov 1, 2026, select 11\/1\/2026/ }).click()
    await expect(phoneWeek).toHaveAttribute('aria-label', 'Choose week: Oct 26, 2026 – Nov 1, 2026')
    await expect(phoneFilter).toHaveAttribute('aria-pressed', 'true')
    await phoneWeek.click()
    await page.getByRole('dialog', { name: 'Choose week' }).getByRole('button', { name: 'Next calendar page' }).click()
    await page.getByRole('heading', { name: 'Activity', exact: true }).click()
    await expect(phoneWeek).toHaveAttribute('aria-label', 'Choose week: Oct 26, 2026 – Nov 1, 2026')
    await expect(page.getByRole('dialog', { name: 'Choose week' })).toHaveCount(0)
    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All time' }).click()
    await expect(page.locator('.activity-date-nav')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Previous period' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Next period' })).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})

test('journal, additions, and exact-title records page at their declared bounds', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const ids: string[] = []
  const suffix = Date.now()
  const targetTitle = `UI04 paginated exact records ${suffix}`
  try {
    for (let index = 0; index < 11; index++) {
      ids.push(await createBook(request, 'demo', `UI04 pagination ${suffix} ${String(index).padStart(2, '0')}`, { genres: ['Pagination'], currentPage: index + 1 }))
    }
    const targetId = await createBook(request, 'demo', targetTitle, { genres: ['Pagination'], currentPage: 1 })
    ids.push(targetId)
    for (let position = 2; position <= 26; position++) {
      const progress = await request.post(`/api/libraries/demo/items/${targetId}/book-progress`, { data: { currentPage: position } })
      expect(progress.ok()).toBeTruthy()
    }
    const before = await request.get('/api/libraries/demo/activity?offset=0&limit=10')
    expect(before.ok()).toBeTruthy()
    const initial = await before.json()
    expect(initial.journal.total).toBeGreaterThan(10)
    expect(initial.additions.total).toBeGreaterThan(10)
    const exact = await request.get(`/api/libraries/demo/activity/titles/${targetId}/records?offset=0&limit=25`)
    expect(exact.ok()).toBeTruthy()
    expect(await exact.json()).toMatchObject({ total: 27, limit: 25, hasMore: true })

    await selectDemo(page)
    await page.goto('/activity')
    await selectAllTime(page)
    await expect(page.getByRole('button', { name: 'Load more', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Load more', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Load more', exact: true })).toHaveCount(0)
    await expect(page.getByText(`${initial.journal.total} of ${initial.journal.total} titles`)).toBeVisible()

    await page.getByRole('button', { name: /Also added to library/ }).click()
    await expect(page.getByText(`${initial.additions.total} titles added`)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Load more additions', exact: true })).toBeVisible()
    for (let loaded = 10; loaded < initial.additions.total; loaded += 10) {
      await page.getByRole('button', { name: 'Load more additions', exact: true }).click()
      await expect(page.locator('.activity-additions .activity-row-wrap')).toHaveCount(Math.min(loaded + 10, initial.additions.total))
    }
    await expect(page.getByRole('button', { name: 'Load more additions', exact: true })).toHaveCount(0)

    const journalPanel = page.locator('.activity-columns > section').first().locator('.activity-panel').first()
    const row = journalPanel.locator('.activity-row-wrap').filter({ hasText: targetTitle })
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: `Show records for ${targetTitle}` }).click()
    await expect(row.getByRole('button', { name: 'Load more records' })).toBeVisible()
    await row.getByRole('button', { name: 'Load more records' }).click()
    await expect(row.getByRole('button', { name: 'Load more records' })).toHaveCount(0)
    await expect(row.locator('.activity-records').getByText('Recorded page position: 26')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    const responses = await Promise.all(ids.map(id => request.delete(`/api/libraries/demo/items/${id}`)))
    for (const response of responses) expect(response.status()).toBe(200)
  }
})

test('category filter drives both sections and sparse filters explain the empty state', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const ids: string[] = []
  const suffix = Date.now()
  const book = `UI04 category book ${suffix}`
  const anime = `UI04 category anime ${suffix}`
  try {
    ids.push(await createBook(request, 'demo', book, { genres: ['Fiction'], currentPage: 20 }))
    ids.push(await createAnime(request, 'demo', anime, ['Animation'], 3))
    await proveActivityOverviewSeed(request, 'demo', [book, anime])
    await selectDemo(page)
    await page.goto('/activity')
    await selectAllTime(page)
    const filter = page.getByRole('group', { name: 'Media category' })
    await filter.getByRole('button', { name: 'Books' }).click()
    const onRecord = page.locator('.activity-columns > section').first()
    await expect(onRecord.getByRole('button', { name: new RegExp(book) })).toBeVisible()
    await expect(onRecord.getByRole('button', { name: new RegExp(anime) })).toHaveCount(0)
    await expect(page.locator('.activity-genre-panel')).toContainText('Fiction')
    await expect(page.locator('.activity-genre-panel')).not.toContainText('Animation')
    await onRecord.getByRole('button', { name: /Also added to library/ }).click()
    const bookAdditions = onRecord.locator('.activity-additions')
    await expect(bookAdditions.getByRole('button', { name: new RegExp(book) })).toBeVisible()
    await expect(bookAdditions.getByRole('button', { name: new RegExp(anime) })).toHaveCount(0)

    await filter.getByRole('button', { name: 'Games' }).click()
    await expect(page.getByText('No records for these filters. Try another period or All time.')).toBeVisible()
    await expect(page.getByText('No genre breakdown for these filters yet.')).toBeVisible()
    await expect(filter.getByRole('button', { name: 'Games' })).toHaveAttribute('aria-pressed', 'true')
    expect(errors).toEqual([])
  } finally {
    const responses = await Promise.all(ids.map(id => request.delete(`/api/libraries/demo/items/${id}`)))
    for (const response of responses) expect(response.status()).toBe(200)
  }
})

test('activityOverview request failure has a retry path and recovers through the real API', async ({ page, request }) => {
  const id = await createBook(request, 'demo', `UI04 retry ${Date.now()}`, { genres: ['Retry'], currentPage: 5 })
  const errors = collectPageErrors(page)
  let failedRequests = 0
  let releaseFailure!: () => void
  const failureGate = new Promise<void>(resolve => { releaseFailure = resolve })
  try {
    await selectDemo(page)
    await page.route('**/api/libraries/demo/activity?**', async route => {
      if (route.request().method() === 'GET') {
        failedRequests++
        await failureGate
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'intentional UI-04 retry fixture' }) })
      } else await route.continue()
    })
    await page.goto('/activity', { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Loading activity…')).toBeVisible()
    releaseFailure()
    await expect(page.getByRole('alert')).toContainText('Could not load activity')
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    expect(failedRequests).toBeGreaterThan(0)
    await page.unroute('**/api/libraries/demo/activity?**')
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('button', { name: new RegExp(`UI04 retry`) })).toBeVisible()
    await expect(page.getByText('Retry', { exact: true })).toBeVisible()
    await assertNoLoading(page)
    const unexpected = errors.filter(error => !(error.text.includes('status of 503') && new URL(error.url).pathname.includes('/api/libraries/demo/activity')))
    expect(unexpected).toEqual([])
    expect((await request.get(`/api/libraries/demo/items/${id}`)).ok()).toBeTruthy()
  } finally {
    releaseFailure()
    await page.unroute('**/api/libraries/demo/activity?**').catch(() => {})
    expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})

test('switching libraries through Settings keeps same-title activityOverview data isolated', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const suffix = Date.now()
  const title = `UI04 shared title ${suffix}`
  const demoOnly = `UI04 demo-only ${suffix}`
  const personalOnly = `UI04 personal-only ${suffix}`
  const ids: Array<{ library: Library; id: string }> = []
  try {
    ids.push({ library: 'demo', id: await createBook(request, 'demo', title, { genres: ['Demo voice'], currentPage: 14 }) })
    ids.push({ library: 'personal', id: await createBook(request, 'personal', title, { genres: ['Personal voice'], currentPage: 21 }) })
    ids.push({ library: 'demo', id: await createBook(request, 'demo', demoOnly, { genres: ['Demo voice'], currentPage: 4 }) })
    ids.push({ library: 'personal', id: await createBook(request, 'personal', personalOnly, { genres: ['Personal voice'], currentPage: 8 }) })
    await proveActivityOverviewSeed(request, 'demo', [title, demoOnly])
    await proveActivityOverviewSeed(request, 'personal', [title, personalOnly])
    await selectDemo(page)
    await page.goto('/activity')
    await selectAllTime(page)
    await expect(page.locator('.activity-panel').first()).toContainText(demoOnly)
    await expect(page.locator('.activity-panel').first()).not.toContainText(personalOnly)
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Open my library' }).click()
    await expect(page).toHaveURL(/\/movies$/)
    await page.goto('/activity')
    await selectAllTime(page)
    await expect(page.locator('.activity-panel').first()).toContainText(personalOnly)
    await expect(page.locator('.activity-panel').first()).not.toContainText(demoOnly)
    await expect(page.locator('.activity-genre-panel')).toContainText('Personal voice')
    await expect(page.locator('.activity-genre-panel')).not.toContainText('Demo voice')
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Try demo' }).click()
    await expect(page).toHaveURL(/\/movies$/)
    await page.goto('/activity')
    await selectAllTime(page)
    await expect(page.locator('.activity-genre-panel')).toContainText('Demo voice')
    await expect(page.locator('.activity-genre-panel')).not.toContainText('Personal voice')
    expect(errors).toEqual([])
  } finally {
    const responses = await Promise.all(ids.map(({ library, id }) => request.delete(`/api/libraries/${library}/items/${id}`)))
    for (const response of responses) expect(response.status()).toBe(200)
  }
})

test('Steam game missing genres enriches on detail and appears in Activity without reload', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const title = `UI04 Steam genre tracer ${Date.now()}`
  const manualDescription = 'A manually saved game description.'
  const created = await request.post('/api/libraries/demo/items', { data: {
    category: 'games', title, localCover: { mimeType: 'image/png', dataBase64: coverBytes },
    providerIdentity: { source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' },
  } })
  expect(created.status()).toBe(201)
  const id = ((await created.json()) as { item: { id: string } }).item.id
  try {
    expect((await request.post(`/api/libraries/demo/items/${id}/game-details`, { data: { platform: 'windows, mac', description: manualDescription } })).ok()).toBe(true)
    expect((await request.patch(`/api/libraries/demo/items/${id}`, { data: { status: 'completed' } })).ok()).toBe(true)
    const before = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
    expect(before.details).toMatchObject({ platform: 'windows, mac', description: manualDescription })
    expect(before.details.genres == null || before.details.genres === '[]').toBe(true)
    await selectDemo(page)
    await page.goto('/activity')
    await selectAllTime(page)
    await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Games' }).click()
    const row = page.locator('.activity-row-wrap').filter({ hasText: title })
    await expect(row).toBeVisible()
    await expect(page.locator('.activity-genre-panel')).toContainText(/titles with recorded progress or completion have no saved genres/)
    const initial = await (await request.get('/api/libraries/demo/activity?category=games')).json()
    expect(initial.genreCoverage.missingGenreTitleCount).toBeGreaterThan(0)
    expect(initial.genreCoverage.genres.flatMap((genre: { titles: { itemId: string }[] }) => genre.titles).some((item: { itemId: string }) => item.itemId === id)).toBe(false)
    await row.getByRole('button', { name: `Show records for ${title}` }).click()
    const enrichment = page.waitForResponse(response => response.url().includes(`/items/${id}/enrich`) && response.request().method() === 'POST')
    await row.getByRole('link', { name: 'View title' }).click()
    expect((await enrichment).ok()).toBe(true)
    await expect.poll(async () => {
      const body = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
      return body.details.genres
    }).toContain('Action')
    const after = await (await request.get(`/api/libraries/demo/items/${id}`)).json()
    expect(after.details).toMatchObject({ platform: 'windows, mac', description: manualDescription })
    expect(after.externalIds).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'steam', externalId: '1145360' })]))
    await page.getByRole('link', { name: 'Activity', exact: true }).click()
    await selectAllTime(page)
    await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Games' }).click()
    const action = page.locator('.activity-genre').filter({ has: page.getByRole('button', { name: /^Action/ }) })
    await expect(action).toBeVisible()
    await action.getByRole('button', { name: /^Action/ }).click()
    await expect(action.getByText(title)).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})

test('section scopes, control boundaries, and mobile anchors stay consistent', async ({ page, request }) => {
  const errors = collectPageErrors(page)
  const title = `UI04 boundary ${Date.now()}`
  const id = await createBook(request, 'demo', title, { genres: ['Boundary genre'], withCover: true })
  try {
    expect((await request.patch(`/api/libraries/demo/items/${id}`, { data: { status: 'completed' } })).ok()).toBe(true)
    await selectDemo(page)
    await page.setViewportSize({ width: 1101, height: 800 })
    await page.goto('/activity')
    const arrowGeometry: Array<{ width: number; mode: string; group: { top: number; bottom: number; borderTop: number; borderBottom: number }; previous: { top: number; bottom: number; height: number; iconTop: number; iconBottom: number }; trigger: { top: number; bottom: number; height: number }; next: { top: number; bottom: number; height: number; iconTop: number; iconBottom: number } }> = []
    const arrowStates: Array<unknown> = []
    await mkdir(captureRoot, { recursive: true })
    for (const width of [1101, 390]) {
      await page.setViewportSize({ width, height: 800 })
      for (const mode of ['Month', 'Week', 'Year']) {
        await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: mode }).click()
        await assertNoLoading(page)
        const nav = page.locator('.activity-date-nav')
        await expect(nav).toBeVisible()
        const geometry = await nav.evaluate((root) => {
          const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height } }
          const previous = root.querySelector('[aria-label="Previous period"]')!
          const next = root.querySelector('[aria-label="Next period"]')!
          const group = rect(root); const style = getComputedStyle(root)
          const arrow = (el: Element) => { const box = rect(el); const icon = rect(el.querySelector('svg')!); return { ...box, iconTop: icon.top, iconBottom: icon.bottom } }
          return { group: { ...group, borderTop: parseFloat(style.borderTopWidth), borderBottom: parseFloat(style.borderBottomWidth) }, previous: arrow(previous), trigger: rect(root.querySelector('.activity-date-trigger')!), next: arrow(next) }
        })
        arrowGeometry.push({ width, mode, ...geometry })
        if (mode === 'Month') {
          for (const direction of ['Previous', 'Next']) {
            const button = page.getByRole('button', { name: `${direction} period` })
            await button.hover()
            const paint = await button.evaluate(el => { const s = getComputedStyle(el); return { background: s.backgroundColor, topLeft: s.borderTopLeftRadius, bottomLeft: s.borderBottomLeftRadius, topRight: s.borderTopRightRadius, bottomRight: s.borderBottomRightRadius } })
            expect(paint.background).not.toBe('rgba(0, 0, 0, 0)')
            expect(parseFloat(direction === 'Previous' ? paint.topLeft : paint.topRight)).toBeGreaterThan(0)
            expect(parseFloat(direction === 'Previous' ? paint.bottomLeft : paint.bottomRight)).toBeGreaterThan(0)
            arrowStates.push({ width, direction, paint })
            await nav.screenshot({ path: path.join(captureRoot, `date-${width}-${direction.toLowerCase()}-hover.png`), animations: 'disabled' })
          }
          await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All time' }).focus()
          await page.keyboard.press('Tab')
          const previousFocus = page.getByRole('button', { name: 'Previous period' })
          await expect(previousFocus).toBeFocused()
          expect(await previousFocus.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid')
          await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `date-${width}-previous-keyboard-focus.png`), animations: 'disabled' })
          await page.keyboard.press('Tab')
          const focused = page.getByRole('button', { name: /^Choose month:/ })
          await expect(focused).toBeFocused()
          const focus = await focused.evaluate(el => { const s = getComputedStyle(el); return { outline: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset } })
          expect(focus.outline).toBe('solid')
          arrowStates.push({ width, focus })
          await nav.screenshot({ path: path.join(captureRoot, `date-${width}-keyboard-focus.png`), animations: 'disabled' })
          await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `date-${width}-keyboard-focus-context.png`), animations: 'disabled' })
          await page.keyboard.press('Tab')
          const nextFocus = page.getByRole('button', { name: 'Next period' })
          await expect(nextFocus).toBeFocused()
          expect(await nextFocus.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid')
          await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, `date-${width}-next-keyboard-focus.png`), animations: 'disabled' })
        }
      }
    }
    await writeFile(path.join(captureRoot, 'date-arrow-geometry.json'), JSON.stringify({ arrowGeometry, arrowStates }, null, 2))
    for (const entry of arrowGeometry) {
      for (const arrow of [entry.previous, entry.next]) {
        expect(arrow.top, `${entry.width} ${entry.mode} arrow top`).toBeCloseTo(entry.trigger.top, 1)
        expect(arrow.bottom, `${entry.width} ${entry.mode} arrow bottom`).toBeCloseTo(entry.trigger.bottom, 1)
        expect(arrow.top).toBeCloseTo(entry.group.top + entry.group.borderTop, 1)
        expect(arrow.bottom).toBeCloseTo(entry.group.bottom - entry.group.borderBottom, 1)
        expect((arrow.iconTop + arrow.iconBottom) / 2).toBeCloseTo((arrow.top + arrow.bottom) / 2, 1)
      }
    }
    await page.setViewportSize({ width: 1101, height: 800 })
    await selectAllTime(page)
    await page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Books' }).click()
    const journal = page.locator('.activity-columns > section').first().locator('.activity-panel').first()
    const row = journal.locator('.activity-row-wrap').filter({ hasText: title })
    await expect(row).toContainText('1 record')
    await row.getByRole('button', { name: `Show records for ${title}` }).click()
    await expect(row.locator('.activity-record')).toHaveCount(1)
    await expect(row.locator('.activity-records')).not.toContainText('Added to library')
    await page.getByRole('button', { name: /Also added to library/ }).click()
    const added = page.locator('.activity-additions .activity-row-wrap').filter({ hasText: title })
    await expect(added).toContainText('1 record')
    await added.getByRole('button', { name: `Show records for ${title}` }).click()
    await expect(added.locator('.activity-record')).toHaveCount(1)
    await expect(added.locator('.activity-records')).toContainText('Added to library')
    await expect(row.locator('.activity-records')).not.toHaveCSS('background-color', await row.evaluate(el => getComputedStyle(el).backgroundColor))
    const genre = page.locator('.activity-genre').filter({ has: page.getByRole('button', { name: /^Boundary genre/ }) })
    await genre.getByRole('button', { name: /^Boundary genre/ }).click()
    await expect(genre.getByText(title)).toBeVisible()
    const period = page.getByRole('group', { name: 'Period' })
    await period.getByRole('button', { name: 'Month' }).click()
    const selected = period.getByRole('button', { name: 'Month' })
    const categories = page.getByRole('group', { name: 'Media category' })
    const movies = categories.getByRole('button', { name: 'Movies' })
    const series = categories.getByRole('button', { name: 'Series' })
    const controls = async () => page.locator('.activity-filters').evaluate(root => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d')!
      const color = (value: string) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data] }
      const measure = (el: Element) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return { border: s.borderColor, borderRGBA: color(s.borderColor), background: s.backgroundColor, backgroundRGBA: color(s.backgroundColor), outline: s.outlineStyle, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } }
      const group = root.querySelector<HTMLElement>('.activity-modes')!
      const style = getComputedStyle(group); const box = group.getBoundingClientRect()
      const first = group.querySelector('button')!.getBoundingClientRect()
      return { viewport: { width: innerWidth, height: innerHeight }, scrollWidth: document.documentElement.scrollWidth,
        period: { padding: style.padding, inset: first.left - box.left - parseFloat(style.borderLeftWidth) },
        surface: color(getComputedStyle(root).backgroundColor),
        media: measure(root.querySelector('[aria-label="Media category"]')!),
        normal: measure(root.querySelector('[aria-label="Media category"] button:nth-child(2)')!),
        focusTarget: measure(root.querySelector('[aria-label="Media category"] button:nth-child(3)')!),
        selected: measure(root.querySelector('[aria-label="Media category"] button:nth-child(5)')!) }
    })
    await page.mouse.move(0, 0)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const desktopNormal = await controls()
    expect(desktopNormal.period.padding).toBe('6px')
    expect(desktopNormal.period.inset).toBeCloseTo(6, 1)
    expect(desktopNormal.normal.borderRGBA[3]).toBe(255)
    expect(desktopNormal.normal.backgroundRGBA[3]).toBe(0)
    expect(desktopNormal.normal.borderRGBA).not.toEqual(desktopNormal.selected.borderRGBA)
    const distance = (a: number[], b: number[]) => Math.hypot(...a.slice(0, 3).map((v, i) => v - b[i]))
    expect(distance(desktopNormal.normal.borderRGBA, desktopNormal.surface)).toBeLessThan(distance(desktopNormal.selected.borderRGBA, desktopNormal.surface))
    await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, 'controls-desktop-normal.png'), animations: 'disabled' })
    await movies.hover()
    const desktopHover = await controls()
    expect(desktopHover.normal.borderRGBA).not.toEqual(desktopNormal.normal.borderRGBA)
    expect(desktopHover.normal.backgroundRGBA[3]).toBe(255)
    expect(desktopHover.selected).toEqual(desktopNormal.selected)
    expect(desktopHover.normal.width).toBe(desktopNormal.normal.width)
    expect(desktopHover.normal.height).toBe(desktopNormal.normal.height)
    await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, 'controls-desktop-hover.png'), animations: 'disabled' })
    await movies.focus()
    await page.keyboard.press('Tab')
    await expect(series).toBeFocused()
    expect(await series.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid')
    const desktopFocus = await controls()
    expect(desktopFocus.focusTarget.width).toBe(desktopNormal.focusTarget.width)
    expect(desktopFocus.focusTarget.height).toBe(desktopNormal.focusTarget.height)
    expect(desktopFocus.selected).toEqual(desktopNormal.selected)
    await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, 'controls-desktop-focus.png'), animations: 'disabled' })
    await page.mouse.move(0, 0)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: path.join(captureRoot, 'controls-desktop-loaded.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.mouse.move(0, 0)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const phoneNormal = await controls()
    expect(phoneNormal.period.inset).toBeCloseTo(6, 1)
    expect(phoneNormal.scrollWidth).toBeLessThanOrEqual(390)
    await page.locator('.activity-filters').screenshot({ path: path.join(captureRoot, 'controls-phone-normal.png'), animations: 'disabled' })
    await page.screenshot({ path: path.join(captureRoot, 'controls-phone-loaded.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 360, height: 800 })
    const stress = await controls()
    expect(stress.scrollWidth).toBeLessThanOrEqual(360)
    expect(stress.normal.left).toBeGreaterThanOrEqual(stress.media.left - 1)
    expect(stress.normal.right).toBeLessThanOrEqual(stress.media.right + 1)
    const gamesBox = await categories.getByRole('button', { name: 'Games' }).boundingBox()
    expect(gamesBox).not.toBeNull()
    expect(gamesBox!.x + gamesBox!.width).toBeLessThanOrEqual(stress.media.right + 1)
    await writeFile(path.join(captureRoot, 'controls-states-geometry.json'), JSON.stringify({ desktopNormal, desktopHover, desktopFocus, phoneNormal, stress, gamesBox }, null, 2))
    await page.setViewportSize({ width: 1101, height: 800 })
    await page.mouse.move(0, 0)
    await page.screenshot({ path: path.join(captureRoot, 'boundary-normal-1101.png'), animations: 'disabled' })
    const selectedBefore = await selected.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }))
    await period.getByRole('button', { name: 'Year' }).hover()
    expect(await selected.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }))).toEqual(selectedBefore)
    await page.screenshot({ path: path.join(captureRoot, 'boundary-neighbor-hover-1101.png'), animations: 'disabled' })
    await page.getByRole('button', { name: 'Next period' }).hover()
    const next = await page.getByRole('button', { name: 'Next period' }).evaluate(el => { const s = getComputedStyle(el); return { topRight: s.borderTopRightRadius, bottomRight: s.borderBottomRightRadius, background: s.backgroundColor } })
    expect(parseFloat(next.topRight)).toBeGreaterThan(0)
    expect(parseFloat(next.bottomRight)).toBeGreaterThan(0)
    await page.screenshot({ path: path.join(captureRoot, 'boundary-next-hover-1101.png'), animations: 'disabled' })
    await page.getByRole('button', { name: 'Previous period' }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^Choose month:/ })).toBeFocused()
    const focus = await page.getByRole('button', { name: /^Choose month:/ }).evaluate(el => getComputedStyle(el).outlineStyle)
    expect(focus).toBe('solid')
    await page.screenshot({ path: path.join(captureRoot, 'boundary-date-focus-1101.png'), animations: 'disabled' })
    await writeFile(path.join(captureRoot, 'boundary-controls-1101.json'), JSON.stringify({ selectedBefore, next, focus }, null, 2))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All time' }).click()
    const before = new URL(page.url())
    const jump = page.getByRole('link', { name: 'Jump to genres' })
    const scrollBefore = await page.locator('.cmd-overview').evaluate(el => el.scrollTop)
    await jump.click()
    await expect(page.getByRole('heading', { name: 'Genre breakdown' })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#genre-breakdown')).toBeFocused()
    const scrollAtGenres = await page.locator('.cmd-overview').evaluate(el => el.scrollTop)
    expect(scrollAtGenres).toBeGreaterThan(scrollBefore)
    await expect(page.getByRole('group', { name: 'Media category' }).getByRole('button', { name: 'Books' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('link', { name: 'Back to records' }).click()
    await expect(page.getByRole('heading', { name: 'On record' })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#on-record')).toBeFocused()
    expect(await page.locator('.cmd-overview').evaluate(el => el.scrollTop)).toBeLessThan(scrollAtGenres)
    expect(new URL(page.url()).pathname).toBe(before.pathname)
    expect(new URL(page.url()).search).toBe(before.search)
    await expect(page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'true')
    expect(errors).toEqual([])
  } finally {
    expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})
