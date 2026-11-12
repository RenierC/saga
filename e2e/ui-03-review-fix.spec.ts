import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const captureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/ui-03-implementation/review-fix-captures')
const noteCaptureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/ui-03-implementation/final-note-captures')
const created: Array<{ id: string; title: string }> = []
const unexpectedConsoleErrors: Array<{ type: string; message: string; url: string; line: number; column: number }> = []

async function create(request: any, category: string, title: string, notes = '') {
  const response = await request.post('/api/libraries/demo/items', { data: { category, title, status: 'in_progress', notes } })
  expect(response.status(), await response.text()).toBe(201)
  const item = (await response.json()).item as { id: string }
  created.push({ id: item.id, title })
  return item.id
}

async function clientNavigate(page: Page, route: string) {
  await page.evaluate(pathname => {
    window.history.pushState({}, '', pathname)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
}

async function capture(page: Page, name: string, route: string, viewport: { width: number; height: number }, state: string, outputDir = captureDir) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const geometry = await page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const r = element.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    }
    const notes = document.querySelector<HTMLElement>('.detail-notes textarea')
    const noteStyle = notes ? getComputedStyle(notes) : null
    return { viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, scrollX, scrollY, personal: rect('.cmd-detail-personal'), reference: rect('.cmd-detail-reference'), synopsis: rect('.cmd-detail-synopsis'), hoursEditor: rect('.cmd-game-hours-editor'), pickerMenu: rect('.cmd-game-picker-menu'), notes: rect('.detail-notes textarea'), noteMetrics: notes && noteStyle ? { clientHeight: notes.clientHeight, scrollHeight: notes.scrollHeight, overflowY: noteStyle.overflowY, textAlign: noteStyle.textAlign, minHeight: noteStyle.minHeight } : null }
  })
  expect(geometry.documentWidth, `${name}: document overflow`).toBe(viewport.width)
  expect(geometry.bodyWidth, `${name}: body overflow`).toBe(viewport.width)
  expect(geometry.scrollX, `${name}: horizontal scroll`).toBe(0)
  expect(geometry.reference).not.toBeNull()
  await mkdir(outputDir, { recursive: true })
  const screenshot = path.join(outputDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  return { name, route, viewport, state, screenshot, ...geometry }
}

test('UI-03 review fixes: reference summaries, tracked drafts and cached target switching', async ({ page, request }) => {
  test.setTimeout(120_000)
  const captures: Array<Record<string, unknown>> = []
  const expectedInjectedFailureConsoleErrors: unknown[] = []
  page.on('console', message => {
    if (message.type() === 'error') {
      const location = message.location()
      unexpectedConsoleErrors.push({ type: message.type(), message: message.text(), url: location.url, line: location.lineNumber, column: location.columnNumber })
    }
  })
  page.on('pageerror', error => unexpectedConsoleErrors.push({ type: 'pageerror', message: error.message, url: page.url(), line: 0, column: 0 }))
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })

  const longSuffix = ' The characters follow an old chart through quiet rooms and unfamiliar archives.'
  const bookDescription = `Fictional book reference description, separate from the reader’s private notes.${longSuffix.repeat(8)}`
  const animeDescription = `Fictional anime reference summary, separate from the viewer’s private notes.${longSuffix.repeat(8)}`
  const privateBookNote = 'Private book note belongs only to personal tracking.'
  const privateAnimeNote = 'Private anime note belongs only to personal tracking.'
  try {
    const bookId = await create(request, 'books', 'Review Fix Book', privateBookNote)
    const bookOtherId = await create(request, 'books', 'Review Fix Other Book')
    const animeId = await create(request, 'anime', 'Review Fix Anime', privateAnimeNote)
    const gameAId = await create(request, 'games', 'Review Fix Game A')
    const gameBId = await create(request, 'games', 'Review Fix Game B')

    const bookWrite = await request.post(`/api/libraries/demo/items/${bookId}/book-details`, { data: { author: 'Fictional Author', totalPages: 320, description: bookDescription } })
    expect(bookWrite.ok()).toBeTruthy()
    await request.post(`/api/libraries/demo/items/${bookId}/book-progress`, { data: { currentPage: 84, totalPages: 320 } })
    await request.post(`/api/libraries/demo/items/${bookOtherId}/book-details`, { data: { author: 'Other Fictional Author', totalPages: 210, description: 'Another cached reference.' } })
    const animeWrite = await request.post(`/api/libraries/demo/items/${animeId}/anime-details`, { data: { animeType: 'TV', totalEpisodes: 12, description: animeDescription } })
    expect(animeWrite.ok()).toBeTruthy()
    await request.post(`/api/libraries/demo/items/${animeId}/anime-progress`, { data: { episode: 4 } })
    await request.post(`/api/libraries/demo/items/${gameAId}/game-details`, { data: { platform: 'Windows, macOS, Linux', description: 'Provider availability only.' } })
    await request.patch(`/api/libraries/demo/items/${gameAId}/game-tracking`, { data: { playtime: 0, playedOn: 'Steam Deck' } })
    await request.post(`/api/libraries/demo/items/${gameBId}/game-details`, { data: { platform: 'Windows', description: 'Other provider availability.' } })
    await request.patch(`/api/libraries/demo/items/${gameBId}/game-tracking`, { data: { playtime: 2, playedOn: 'PC' } })

    const readbackBook = await (await request.get(`/api/libraries/demo/items/${bookId}`)).json()
    expect(readbackBook).toMatchObject({ item: { notes: privateBookNote }, details: { description: bookDescription } })
    const readbackAnime = await (await request.get(`/api/libraries/demo/items/${animeId}`)).json()
    expect(readbackAnime).toMatchObject({ item: { notes: privateAnimeNote }, details: { description: animeDescription } })

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/books/${bookId}`)
    const bookReference = page.locator('details').filter({ has: page.locator('summary').getByText('About', { exact: true }) })
    await bookReference.locator('summary').first().click()
    await expect(bookReference.getByText('Synopsis')).toBeVisible()
    await expect(bookReference.getByText(bookDescription.slice(0, 62))).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(privateBookNote)
    await expect(bookReference.getByText(privateBookNote)).toHaveCount(0)
    await expect(bookReference.getByText('Book facts')).toBeVisible()
    await expect(bookReference.getByRole('button', { name: 'Read more' })).toBeVisible()
    captures.push(await capture(page, 'books-reference-desktop', `/books/${bookId}`, { width: 1440, height: 1000 }, 'loaded book reference synopsis and separate private note'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await bookReference.locator('summary').first().click()
    await expect(bookReference.getByText(bookDescription.slice(0, 62))).toBeVisible()
    await bookReference.getByRole('button', { name: 'Read more' }).click()
    await expect(bookReference.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
    captures.push(await capture(page, 'books-reference-mobile', `/books/${bookId}`, { width: 390, height: 844 }, 'loaded expanded reference synopsis at narrow width'))

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/anime/${animeId}`)
    const animeReference = page.locator('details').filter({ has: page.locator('summary').getByText('About', { exact: true }) })
    await animeReference.locator('summary').first().click()
    await expect(animeReference.getByText('Synopsis')).toBeVisible()
    await expect(animeReference.getByText(animeDescription.slice(0, 62))).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(privateAnimeNote)
    await expect(animeReference.getByText(privateAnimeNote)).toHaveCount(0)
    captures.push(await capture(page, 'anime-reference-desktop', `/anime/${animeId}`, { width: 1440, height: 1000 }, 'loaded anime reference synopsis and separate private note'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await animeReference.locator('summary').first().click()
    await expect(animeReference.getByText(animeDescription.slice(0, 62))).toBeVisible()
    await animeReference.getByRole('button', { name: 'Read more' }).click()
    await expect(animeReference.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
    captures.push(await capture(page, 'anime-reference-mobile', `/anime/${animeId}`, { width: 390, height: 844 }, 'loaded expanded anime reference synopsis at narrow width'))

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/games/${gameAId}`)
    await clientNavigate(page, `/games/${gameBId}`)
    await expect(page.getByRole('heading', { name: /Review Fix Game B/ })).toBeVisible()
    await clientNavigate(page, `/games/${gameAId}`)
    await expect(page.getByRole('heading', { name: /Review Fix Game A/ })).toBeVisible()
    const gameReference = page.locator('details').filter({ has: page.locator('summary').getByText('About', { exact: true }) })
    await gameReference.locator('summary').first().click()
    await expect(gameReference.getByText('Game facts')).toBeVisible()
    await gameReference.getByText('Game facts').click()
    await expect(gameReference.getByText('Platform availability')).toBeVisible()
    await expect(gameReference.getByText(/Total playtime|Played on|Steam Deck/)).toHaveCount(0)
    await page.getByRole('button', { name: /0 h/ }).click()
    const hours = page.getByRole('spinbutton', { name: 'Total playtime in hours' })
    await hours.fill('12.75')
    captures.push(await capture(page, 'games-hours-editor-open-desktop', `/games/${gameAId}`, { width: 1440, height: 1000 }, 'dirty fractional hours editor before leaving its boundary'))

    let releaseResponse!: () => void
    let signalStarted!: () => void
    let signalFinished!: () => void
    const responseGate = new Promise<void>(resolve => { releaseResponse = resolve })
    const patchStarted = new Promise<void>(resolve => { signalStarted = resolve })
    const patchFinished = new Promise<void>(resolve => { signalFinished = resolve })
    await page.route(`**/api/libraries/demo/items/${gameAId}/game-tracking`, async route => {
      if (route.request().method() !== 'PATCH') { await route.continue(); return }
      const response = await route.fetch()
      signalStarted()
      await responseGate
      await route.fulfill({ response })
      signalFinished()
    })
    await page.getByRole('button', { name: /Steam Deck/ }).click()
    await expect(page.getByRole('listbox', { name: 'Played on options' })).toBeVisible()
    await patchStarted
    await clientNavigate(page, `/games/${gameBId}`)
    await expect(page.getByRole('heading', { name: /Review Fix Game B/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /2 h/ })).toBeVisible()
    releaseResponse()
    await patchFinished
    await page.unroute(`**/api/libraries/demo/items/${gameAId}/game-tracking`)
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${gameAId}`)).json()).details).toMatchObject({ playtime: 12.75, playedOn: 'Steam Deck' })
    const gameBReadback = await (await request.get(`/api/libraries/demo/items/${gameBId}`)).json()
    expect(gameBReadback.details).toMatchObject({ playtime: 2, playedOn: 'PC' })
    await expect(page.getByRole('button', { name: /2 h/ })).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    const playedOnButton = page.getByRole('button', { name: /PC/ })
    await playedOnButton.click()
    const search = page.getByRole('textbox', { name: 'Search played on' })
    await search.press('Escape')
    await expect(playedOnButton).toBeFocused()
    await expect(page.getByRole('listbox', { name: 'Played on options' })).toHaveCount(0)
    await playedOnButton.click()
    await page.getByRole('option', { name: 'Game Boy Color', exact: true }).click()
    await expect(page.getByRole('button', { name: /Game Boy Color/ })).toBeFocused()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${gameBId}`)).json()).details).toMatchObject({ playedOn: 'Game Boy Color' })
    await page.getByRole('button', { name: /Game Boy Color/ }).click()
    await page.getByRole('button', { name: 'Not set', exact: true }).click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${gameBId}`)).json()).details).toMatchObject({ playedOn: null })
    await page.getByRole('button', { name: 'Not set' }).click()
    await page.getByPlaceholder('Search or choose…').fill('Custom…')
    await page.getByRole('button', { name: 'Custom…' }).click()
    const custom = page.getByRole('textbox', { name: 'Custom played on' })
    await custom.fill('Portable custom fix')
    await expect(page.getByRole('textbox', { name: 'Search played on' })).toHaveValue('')
    const customGeometry = await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('#game-custom-' + location.pathname.split('/').at(-1))!
      const save = [...document.querySelectorAll('.cmd-game-custom button')].find(button => button.textContent === 'Save')!
      const menu = document.querySelector('.cmd-game-picker-menu')!
      const i = input.getBoundingClientRect(), s = save.getBoundingClientRect(), m = menu.getBoundingClientRect()
      return { inputWidth: i.width, saveFits: s.right <= m.right + 1 && s.left >= m.left - 1 }
    })
    expect(customGeometry.inputWidth).toBeGreaterThan(180)
    expect(customGeometry.saveFits).toBe(true)
    captures.push(await capture(page, 'games-custom-picker-open-mobile', `/games/${gameBId}`, { width: 390, height: 844 }, 'custom entry distinct from search, wide and saveable'))
    await page.getByRole('button', { name: 'Save', exact: true }).last().click()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${gameBId}`)).json()).details).toMatchObject({ playedOn: 'Portable custom fix' })
    await page.reload()
    await expect(page.getByRole('button', { name: /Portable custom fix/ })).toBeVisible()

    expect(unexpectedConsoleErrors).toEqual([])
    await writeFile(path.join(captureDir, 'ui-03-review-fix-evidence.json'), `${JSON.stringify({ captureDir, captures, bookReadback: readbackBook, animeReadback: readbackAnime, gameAReadback: (await (await request.get(`/api/libraries/demo/items/${gameAId}`)).json()).details, gameBReadback: (await (await request.get(`/api/libraries/demo/items/${gameBId}`)).json()).details, unexpectedConsoleErrors, expectedInjectedFailureConsoleErrors }, null, 2)}\n`)
  } finally {
    const failures: string[] = []
    for (const fixture of created.splice(0)) {
      try {
        const response = await request.delete(`/api/libraries/demo/items/${fixture.id}`)
        if (response.status() !== 200) failures.push(`${fixture.title} (${fixture.id}): ${response.status()}`)
      } catch (error) { failures.push(`${fixture.title} (${fixture.id}): ${String(error)}`) }
    }
    expect(failures, 'fixture cleanup failures').toEqual([])
  }
})

test('UI-03 review fixes: note surfaces follow direct-edit fidelity and focus behavior', async ({ page, request }) => {
  test.setTimeout(90_000)
  unexpectedConsoleErrors.length = 0
  const captures: Array<Record<string, unknown>> = []
  const cleanupResults: Array<{ title: string; status: number }> = []
  const expectedInjectedFailureConsoleErrors: unknown[] = []
  page.on('console', message => {
    if (message.type() === 'error') {
      const location = message.location()
      unexpectedConsoleErrors.push({ type: message.type(), message: message.text(), url: location.url, line: location.lineNumber, column: location.columnNumber })
    }
  })
  page.on('pageerror', error => unexpectedConsoleErrors.push({ type: 'pageerror', message: error.message, url: page.url(), line: 0, column: 0 }))
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })

  const emptyTitle = 'Final Note Empty'
  const populatedTitle = 'Final Note Populated'
  const note = 'A quiet morning opens the first passage.\n\nLater, a second paragraph follows the path home without becoming reference text.'
  let evidence: Record<string, unknown> = {}
  try {
    const emptyId = await create(request, 'books', emptyTitle)
    const populatedId = await create(request, 'books', populatedTitle)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/books/${emptyId}`)
    await expect(page.getByRole('heading', { name: emptyTitle, exact: true })).toBeVisible()
    const emptySurface = page.getByRole('textbox', { name: 'Personal note' })
    await expect(emptySurface).toHaveValue('')
    await expect(emptySurface).toHaveAttribute('placeholder', 'Leave your thoughts here…')
    await expect(page.getByRole('button', { name: 'Add note', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit note', exact: true })).toHaveCount(0)
    const emptyMetrics = await emptySurface.evaluate(element => {
      const style = getComputedStyle(element)
      return { minHeight: style.minHeight, overflowY: style.overflowY, textAlign: style.textAlign, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }
    })
    expect(parseFloat(emptyMetrics.minHeight)).toBeGreaterThan(0)
    expect(emptyMetrics.overflowY).toBe('hidden')
    expect(['left', 'start']).toContain(emptyMetrics.textAlign)
    expect(emptyMetrics.scrollHeight).toBeLessThanOrEqual(emptyMetrics.clientHeight + 2)
    captures.push(await capture(page, 'notes-empty-desktop', `/books/${emptyId}`, { width: 1440, height: 1000 }, 'loaded left-aligned writing invitation', noteCaptureDir))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('')
    captures.push(await capture(page, 'notes-empty-mobile', `/books/${emptyId}`, { width: 390, height: 844 }, 'loaded left-aligned writing invitation at narrow width', noteCaptureDir))

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/books/${populatedId}`)
    const editor = page.getByRole('textbox', { name: 'Personal note' })
    await editor.focus()
    await expect(editor).toBeFocused()
    const saveRequest = page.waitForRequest(outgoing => outgoing.method() === 'PATCH' && outgoing.url().includes(`/api/libraries/demo/items/${populatedId}`))
    const saveResponse = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().includes(`/api/libraries/demo/items/${populatedId}`) && response.ok())
    await editor.fill(note)
    const requestSent = await saveRequest
    expect(requestSent.postDataJSON()).toMatchObject({ notes: note })
    await saveResponse
    const populatedSurface = page.getByRole('textbox', { name: 'Personal note' })
    await expect(populatedSurface).toBeFocused()
    await expect(populatedSurface).toHaveValue(note)
    await expect(page.getByRole('button', { name: 'Edit note', exact: true })).toHaveCount(0)
    await expect(page.getByText('Notes saved')).toBeHidden({ timeout: 6000 })
    const savedReadback = await (await request.get(`/api/libraries/demo/items/${populatedId}`)).json()
    expect(savedReadback.item.notes).toBe(note)
    const populatedMetrics = await populatedSurface.evaluate(element => {
      const style = getComputedStyle(element)
      return { overflowY: style.overflowY, textAlign: style.textAlign, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, height: element.getBoundingClientRect().height }
    })
    expect(populatedMetrics.overflowY).toBe('hidden')
    expect(['left', 'start']).toContain(populatedMetrics.textAlign)
    expect(populatedMetrics.scrollHeight).toBeLessThanOrEqual(populatedMetrics.clientHeight + 2)
    captures.push(await capture(page, 'notes-populated-desktop', `/books/${populatedId}`, { width: 1440, height: 1000 }, 'saved multi-paragraph note with natural paragraph flow', noteCaptureDir))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    const reloadedSurface = page.getByRole('textbox', { name: 'Personal note' })
    await expect(reloadedSurface).toHaveValue(note)
    captures.push(await capture(page, 'notes-populated-mobile', `/books/${populatedId}`, { width: 390, height: 844 }, 'reloaded saved multi-paragraph note at narrow width', noteCaptureDir))

    expect(unexpectedConsoleErrors).toEqual([])
    evidence = { captureDir: noteCaptureDir, captures, emptyMetrics, populatedMetrics, savedReadback, unexpectedConsoleErrors, expectedInjectedFailureConsoleErrors }
  } finally {
    const failures: string[] = []
    for (const fixture of created.splice(0)) {
      try {
        const response = await request.delete(`/api/libraries/demo/items/${fixture.id}`)
        cleanupResults.push({ title: fixture.title, status: response.status() })
        if (response.status() !== 200) failures.push(`${fixture.title} (${fixture.id}): ${response.status()}`)
      } catch (error) { failures.push(`${fixture.title} (${fixture.id}): ${String(error)}`) }
    }
    expect(failures, 'fixture cleanup failures').toEqual([])
  }
  await mkdir(noteCaptureDir, { recursive: true })
  await writeFile(path.join(noteCaptureDir, 'ui-03-final-note-evidence.json'), `${JSON.stringify({ ...evidence, cleanupResults }, null, 2)}\n`)
})
