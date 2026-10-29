import { expect, test, type Page } from '@playwright/test'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
const desktop = { width: 1440, height: 1000 }
const phone = { width: 390, height: 844 }
const createdIds = new Set<string>()
const runtimeErrors: Array<{ kind: string; text: string; url: string }> = []

test.beforeEach(async ({ page }) => {
  runtimeErrors.length = 0
  page.on('console', message => { if (message.type() === 'error') runtimeErrors.push({ kind: 'console', text: message.text(), url: message.location().url || page.url() }) })
  page.on('pageerror', error => runtimeErrors.push({ kind: 'pageerror', text: error.message, url: page.url() }))
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
  })
  await page.route('https://images.invalid/**', route => route.fulfill({ path: 'src/api/fixtures/local-cover.png', contentType: 'image/png' }))
})

test.afterEach(async ({ request }, testInfo) => {
  for (const id of createdIds) {
    const response = await request.delete(`/api/libraries/demo/items/${id}`)
    expect(response.ok(), `cleanup item ${id}`).toBe(true)
  }
  createdIds.clear()
  await mkdir(evidenceDir, { recursive: true })
  await appendFile(path.join(evidenceDir, 'command-palette-tests.jsonl'), `${JSON.stringify({ title: testInfo.title, status: testInfo.status, expectedStatus: testInfo.expectedStatus, runtimeErrors: [...runtimeErrors] })}\n`)
})

async function openPalette(page: Page, mode: 'search' | 'add' = 'search') {
  await page.goto('/movies')
  await page.setViewportSize(desktop)
  const trigger = mode === 'add' ? null : page.getByRole('button', { name: 'Search your library' })
  if (trigger) {
    await expect(trigger).toBeVisible()
    await trigger.click()
  } else {
    await page.keyboard.press('Control+n')
  }
  const dialog = page.getByRole('dialog', { name: 'Command Palette' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function openAdd(page: Page) {
  return openPalette(page, 'add')
}

async function capture(page: Page, name: string, state: string) {
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible()
  await expect(page.getByText(/loading…|loading\.\.\./i)).toHaveCount(0)
  await page.evaluate(async () => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))))
  const evidence = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]')!
    const rect = dialog.getBoundingClientRect()
    const viewport = { width: innerWidth, height: innerHeight }
    const chips = [...document.querySelectorAll('[role="group"] button, [role="radiogroup"] [role="radio"]')].map(el => {
      const r = el.getBoundingClientRect()
      return { text: el.textContent?.trim(), x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, visible: r.width > 0 && getComputedStyle(el).visibility === 'visible' }
    })
    const controls = [...dialog.querySelectorAll<HTMLElement>('button,input,select,textarea')].map(el => {
      const r = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return { label: el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.textContent?.trim(), x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, visible: r.width > 0 && style.visibility === 'visible' && style.display !== 'none' }
    })
    const tablist = dialog.querySelector<HTMLElement>('[role="tablist"][aria-label="Palette mode"]')
    const queryRow = dialog.querySelector<HTMLElement>('.palette-query-row')
    const queryPart = (selector: string) => {
      const element = queryRow?.querySelector<HTMLElement>(selector)
      if (!element) return null
      const r = element.getBoundingClientRect()
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, centerY: r.top + r.height / 2 }
    }
    const queryGeometry = queryRow ? {
      lead: queryPart('.cmd-input-lead'), input: queryPart('.cmd-input'),
      clear: queryPart('.cmd-input-clear'), manual: queryPart('.add-manually'),
    } : null
    const rectOf = (el: HTMLElement | null | undefined) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, centerY: r.top + r.height / 2 }
    }
    const headerGeometry = rectOf(tablist)
    const roles = [...dialog.querySelectorAll<HTMLElement>('[role]')].map(el => ({ role: el.getAttribute('role'), name: el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby') ?? el.textContent?.trim().slice(0, 80), selected: el.getAttribute('aria-selected'), pressed: el.getAttribute('aria-pressed'), checked: el.getAttribute('aria-checked'), controls: el.getAttribute('aria-controls'), labelledby: el.getAttribute('aria-labelledby'), hidden: el.hidden }))
    const text = document.querySelector<HTMLElement>('.result-added')
    const color = text ? getComputedStyle(text).color : null
    const background = text ? (() => {
      for (let node: HTMLElement | null = text; node; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor
        if (!value.startsWith('rgba(0, 0, 0, 0)') && value !== 'transparent') return value
      }
      return null
    })() : null
    const rgb = (value: string | null) => value?.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? null
    const luminance = (parts: number[] | null) => {
      if (!parts) return null
      const linear = parts.map(n => { const v = n / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
    }
    const fg = rgb(color)
    const bg = rgb(background)
    const ratio = fg && bg ? (Math.max(luminance(fg)!, luminance(bg)!) + 0.05) / (Math.min(luminance(fg)!, luminance(bg)!) + 0.05) : null
    return {
      route: location.pathname + location.search,
      viewport,
      dialog: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom },
      documentWidth: document.documentElement.scrollWidth,
      loading: /loading…|loading\.\.\./i.test(document.body.innerText),
      visibleText: document.body.innerText.slice(-2500),
      chips,
      controls,
      queryGeometry,
      headerGeometry,
      roles,
      addedIndicator: text ? { label: text.textContent?.trim(), color, background, contrast: ratio, fontSize: getComputedStyle(text).fontSize, rect: (() => { const r = text.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })() } : null,
      theme: document.documentElement.dataset.theme ?? document.documentElement.className,
    }
  })
  expect(evidence.documentWidth).toBe(evidence.viewport.width)
  expect(evidence.loading).toBe(false)
  if (name.startsWith('add-') || name.startsWith('manual-')) expect(evidence.headerGeometry).not.toBeNull()
  expect(evidence.dialog.x).toBeGreaterThanOrEqual(0)
  expect(evidence.dialog.right).toBeLessThanOrEqual(evidence.viewport.width)
  const unreachable = evidence.controls.filter(control => control.visible && (control.x < 0 || control.right > evidence.viewport.width || control.y < 0 || control.bottom > evidence.viewport.height))
  expect(unreachable, `${name}: visible controls stay in viewport`).toEqual([])
  await mkdir(evidenceDir, { recursive: true })
  const screenshot = path.join(evidenceDir, `${name}.png`)
  await page.screenshot({ path: screenshot, animations: 'disabled' })
  const record = { name, state, screenshot, ...evidence }
  await writeFile(path.join(evidenceDir, `${name}.json`), `${JSON.stringify(record, null, 2)}\n`)
  await appendFile(path.join(evidenceDir, 'command-palette-captures.jsonl'), `${JSON.stringify(record)}\n`)
  return record
}

test('direct / and + entry focus the right query, guard editable shortcuts, and restore the remembered Add category', async ({ page }) => {
  await page.goto('/movies')
  await page.setViewportSize(desktop)
  await page.keyboard.press('/')
  const dialog = page.getByRole('dialog', { name: 'Command Palette' })
  await expect(dialog).toBeVisible()
  const searchMode = page.getByRole('tablist', { name: 'Palette mode' }).getByRole('tab', { name: 'Search' })
  const search = page.getByPlaceholder('Search your library…')
  await expect(searchMode).toHaveAttribute('aria-selected', 'true')
  await expect(search).toBeFocused()
  await search.pressSequentially('ordinary + / text')
  await expect(search).toHaveValue('ordinary + / text')
  await expect(searchMode).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('+')
  await expect(dialog).toBeVisible()
  const addMode = page.getByRole('tablist', { name: 'Palette mode' }).getByRole('tab', { name: 'Add' })
  const addQuery = page.getByPlaceholder('Search providers by title…')
  const category = page.getByRole('radiogroup', { name: 'Choose one category' })
  await expect(addMode).toHaveAttribute('aria-selected', 'true')
  await expect(addQuery).toBeFocused()
  await expect(category.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
  await category.getByRole('radio', { name: 'Books' }).click()
  await addQuery.fill('remember my title')
  await addQuery.evaluate(input => (input as HTMLInputElement).setSelectionRange(8, 8))
  await category.getByRole('radio', { name: 'Movies' }).click()
  await expect(addQuery).toHaveValue('remember my title')
  await expect(addQuery).toHaveJSProperty('selectionStart', 8)
  await expect(addQuery).toHaveJSProperty('selectionEnd', 8)
  await addQuery.fill('editable + / input')
  await expect(addMode).toHaveAttribute('aria-selected', 'true')
  await expect(addQuery).toHaveValue('editable + / input')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('+')
  await expect(addQuery).toHaveValue('')
  await expect(category.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
})

test('Search multi-category OR keeps query and scope; query is independent from Add', async ({ page, request }) => {
  const title = `Palette Scope ${Date.now()}`
  const ids: string[] = []
  for (const category of ['books', 'movies', 'games'] as const) {
  const response = await request.post('/api/libraries/demo/items', { data: { category, title: `${title} ${category}`, year: 2021, status: 'watchlist' } })
    expect(response.status()).toBe(201)
    const body = await response.json() as { item: { id: string } }
    ids.push(body.item.id)
    createdIds.add(body.item.id)
  }
  const dialog = await openPalette(page)
  const input = page.getByPlaceholder('Search your library…')
  await input.fill(title)
  const categories = page.getByRole('group', { name: 'Filter library categories' })
  await expect(categories.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  await categories.getByRole('button', { name: 'Books' }).click()
  await categories.getByRole('button', { name: 'Movies' }).click()
  await expect(input).toHaveValue(title)
  await expect(page.locator('button.result-item')).toHaveCount(2)
  await expect(page.locator('button.result-item').filter({ hasText: `${title} books` })).toBeVisible()
  await expect(page.locator('button.result-item').filter({ hasText: `${title} movies` })).toBeVisible()
  await expect(page.locator('button.result-item').filter({ hasText: `${title} games` })).toHaveCount(0)
  await expect(page.locator('.result-added')).toHaveCount(0)
  await expect(page.locator('.result-sub').filter({ hasText: 'Books · 2021 · Watchlist' })).toHaveCount(1)
  await expect(page.locator('.result-sub').filter({ hasText: 'Movies · 2021 · Watchlist' })).toHaveCount(1)
  for (const row of await page.locator('.result-sub').all()) {
    const text = await row.innerText()
    expect(text.match(/Watchlist/g)).toHaveLength(1)
  }
  await expect(page.locator('.section-label')).toHaveCount(0)
  const report = await capture(page, 'search-multichip-desktop', 'Search title query with Books + Movies selected; OR results loaded')
  expect(report.chips.filter((chip: any) => chip.visible).length).toBeGreaterThanOrEqual(6)
  await categories.getByRole('button', { name: 'Books' }).click()
  await expect(input).toHaveValue(title)
  await expect(page.locator('button.result-item')).toHaveCount(1)
  await categories.getByRole('button', { name: 'Movies' }).click()
  await expect(categories.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  await expect(input).toHaveValue(title)
  await expect(page.locator('button.result-item')).toHaveCount(3)
  await page.setViewportSize(phone)
  const mobile = await capture(page, 'search-multichip-phone', 'Search all categories selected; three fixture-backed results loaded')
  const visibleMobileChips = mobile.chips.filter((chip: any) => chip.visible)
  expect(visibleMobileChips.length).toBeGreaterThanOrEqual(6)
  expect(visibleMobileChips.every((chip: any) => chip.height >= 44)).toBe(true)
  expect(visibleMobileChips.every((chip: any) => chip.x >= 0 && chip.right <= phone.width)).toBe(true)
  await expect(dialog.getByPlaceholder('Search your library…')).toHaveValue(title)
})

test('blank Search shows ten recent active-library items; idle Quick Add collapses and keeps Escape action visible', async ({ page, request }) => {
  for (let index = 0; index < 12; index += 1) {
    const category = index % 3 === 0 ? 'games' : index % 2 === 0 ? 'books' : 'movies'
    const response = await request.post('/api/libraries/demo/items', { data: { category, title: `Palette Recent ${Date.now()} ${String(index).padStart(2, '0')}`, year: 2020, status: 'watchlist' } })
    expect(response.status()).toBe(201)
    createdIds.add((await response.json() as { item: { id: string } }).item.id)
  }
  const allResponse = await request.get('/api/libraries/demo/items')
  expect(allResponse.ok()).toBe(true)
  const allItems = (await allResponse.json() as { items: Array<{ id: string; title: string; category: string; createdAt: string }> }).items
  const expectedAll = [...allItems].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)).slice(0, 10)
  await openPalette(page)
  const rows = page.locator('button.result-item')
  await expect(rows).toHaveCount(10)
  await expect(rows.locator('.result-title')).toHaveText(expectedAll.map(item => item.title))
  await expect(rows.first().locator('.result-sub')).toContainText(expectedAll[0].category === 'games' ? 'Games' : expectedAll[0].category === 'books' ? 'Books' : 'Movies')
  await capture(page, 'search-recent-desktop', 'Blank Search shows ten newest-created active demo library items')
  const filters = page.getByRole('group', { name: 'Filter library categories' })
  await filters.getByRole('button', { name: 'Movies' }).click()
  await filters.getByRole('button', { name: 'Books' }).click()
  const expectedScoped = [...allItems].filter(item => ['movies', 'books'].includes(item.category)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)).slice(0, 10)
  await expect(rows).toHaveCount(10)
  await expect(rows.locator('.result-title')).toHaveText(expectedScoped.map(item => item.title))
  await page.setViewportSize(phone)
  await mkdir(evidenceDir, { recursive: true })
  await page.screenshot({ path: path.join(evidenceDir, 'search-recent-phone.png'), animations: 'disabled' })
  const recentPhone = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const body = document.querySelector<HTMLElement>('.cmd-body')!
    const row = body.querySelector<HTMLElement>('[data-selected="true"]')!
    const footer = document.querySelector<HTMLElement>('.cmd-dialog-footer')!
    const d = dialog.getBoundingClientRect(), b = body.getBoundingClientRect(), r = row.getBoundingClientRect(), f = footer.getBoundingClientRect()
    return { viewport: { width: innerWidth, height: innerHeight }, dialog: { top: d.top, bottom: d.bottom }, body: { top: b.top, bottom: b.bottom }, selectedRow: { top: r.top, bottom: r.bottom }, footer: { top: f.top, bottom: f.bottom }, selectedFullyVisible: r.top >= b.top && r.bottom <= b.bottom, footerVisible: f.top >= 0 && f.bottom <= innerHeight }
  })
  expect(recentPhone.selectedFullyVisible).toBe(true)
  expect(recentPhone.footerVisible).toBe(true)
  await writeFile(path.join(evidenceDir, 'search-recent-phone.json'), `${JSON.stringify({ state: 'Blank Search scoped recent results on phone', ...recentPhone }, null, 2)}\n`)
  const selectedRecentTitle = await rows.locator('.result-title').first().innerText()
  const selectedRecent = expectedScoped.find(item => item.title === selectedRecentTitle)
  expect(selectedRecent).toBeDefined()
  await rows.first().click()
  await expect(page.getByRole('heading', { name: selectedRecentTitle, exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/${selectedRecent!.category}/${selectedRecent!.id}$`))

  const addDialog = await openAdd(page)
  await expect(addDialog.locator('.cmd-body')).toBeHidden()
  await expect(addDialog.getByRole('button', { name: 'Add manually' })).toBeVisible()
  const closeAction = addDialog.locator('.cmd-dialog-footer .kbd-row').last()
  await expect(closeAction).toBeVisible()
  await expect(closeAction).toHaveText('Esc close palette')
  await capture(page, 'add-idle-desktop', 'Quick Add blank state has no reserved body; Manual and Escape close remain visible')
  await page.setViewportSize(phone)
  await expect(addDialog.locator('.cmd-body')).toBeHidden()
  await expect(addDialog.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await expect(closeAction).toHaveText('Esc close palette')
  await capture(page, 'add-idle-phone', 'Quick Add blank phone state keeps Manual and Escape close visible')
  await addDialog.getByRole('button', { name: 'Add manually' }).click()
  await expect(closeAction).toHaveText('Esc back to Quick add')
  await page.keyboard.press('Escape')
  await expect(addDialog.locator('.cmd-body')).toBeHidden()
  await expect(closeAction).toHaveText('Esc close palette')
  await page.keyboard.press('Escape')
  await expect(addDialog).toHaveCount(0)
})

test('diagnoses stationary-pointer keyboard selection while Search results scroll', async ({ page, request }) => {
  const title = `Palette Stationary Pointer ${Date.now()}`
  for (let index = 0; index < 24; index += 1) {
    const response = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title: `${title} ${String(index).padStart(2, '0')}` } })
    expect(response.status()).toBe(201)
    const item = (await response.json() as { item: { id: string } }).item
    createdIds.add(item.id)
  }
  await openPalette(page)
  const input = page.getByPlaceholder('Search your library…')
  await input.fill(title)
  const rows = page.locator('button.result-item')
  await expect(rows).toHaveCount(20)
  await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.cmd-body')!
    const events: Array<{ type: string; ri: string | null; selected: string | null; scrollTop: number; x: number; y: number }> = []
    ;(window as any).__palettePointerEvents = events
    const record = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-ri]') : null
      const selected = body.querySelector<HTMLElement>('[data-selected="true"]')
      events.push({ type: event.type, ri: target?.dataset.ri ?? null, selected: selected?.dataset.ri ?? null, scrollTop: body.scrollTop, x: event instanceof MouseEvent ? event.clientX : 0, y: event instanceof MouseEvent ? event.clientY : 0 })
    }
    for (const type of ['pointermove', 'mouseover', 'mouseenter', 'mousemove']) body.addEventListener(type, record, true)
  })
  const firstBox = await rows.nth(0).boundingBox()
  expect(firstBox).not.toBeNull()
  await page.mouse.move(firstBox!.x + firstBox!.width / 2, firstBox!.y + firstBox!.height / 2)
  await input.focus()
  const observations: Array<{ key: string; selected: string | null; scrollTop: number; pointerEvents: number }> = []
  for (let step = 0; step < 18; step += 1) {
    await page.keyboard.press('ArrowDown')
    const observation = await page.evaluate(() => {
      const body = document.querySelector<HTMLElement>('.cmd-body')!
      return { selected: body.querySelector<HTMLElement>('[data-selected="true"]')?.dataset.ri ?? null, scrollTop: body.scrollTop, pointerEvents: (window as any).__palettePointerEvents.length }
    })
    observations.push({ key: 'ArrowDown', ...observation })
    expect(Number(observation.selected)).toBe(step + 1)
  }
  for (const [key, expected] of [['ArrowDown', 19], ['ArrowDown', 0], ['ArrowUp', 19], ['ArrowUp', 18]] as const) {
    await page.keyboard.press(key)
    const observation = await page.evaluate(() => {
      const body = document.querySelector<HTMLElement>('.cmd-body')!
      return { selected: body.querySelector<HTMLElement>('[data-selected="true"]')?.dataset.ri ?? null, scrollTop: body.scrollTop, pointerEvents: (window as any).__palettePointerEvents.length }
    })
    observations.push({ key, ...observation })
    expect(Number(observation.selected)).toBe(expected)
  }
  const rowFive = rows.nth(5)
  await rowFive.scrollIntoViewIfNeeded()
  const rowFiveBox = await rowFive.boundingBox()
  expect(rowFiveBox).not.toBeNull()
  await page.mouse.move(rowFiveBox!.x + rowFiveBox!.width / 2, rowFiveBox!.y + rowFiveBox!.height / 2)
  await expect(rowFive).toHaveAttribute('data-selected', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(rows.nth(6)).toHaveAttribute('data-selected', 'true')
  const desktopEnd = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.cmd-body')!
    const row = body.querySelector<HTMLElement>('[data-selected="true"]')!
    const footer = document.querySelector<HTMLElement>('.cmd-dialog-footer')!
    const r = row.getBoundingClientRect(), b = body.getBoundingClientRect(), f = footer.getBoundingClientRect()
    return { row: { top: r.top, bottom: r.bottom, height: r.height }, body: { top: b.top, bottom: b.bottom, clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, scrollTop: body.scrollTop }, footer: { top: f.top, bottom: f.bottom }, completeInsideScroller: r.top >= b.top && r.bottom <= b.bottom && b.bottom <= f.top }
  })
  expect(desktopEnd.completeInsideScroller).toBe(true)
  await mkdir(evidenceDir, { recursive: true })
  await page.screenshot({ path: path.join(evidenceDir, 'search-long-list-scrolled-desktop.png'), animations: 'disabled' })
  await writeFile(path.join(evidenceDir, 'search-long-list-scrolled-desktop.json'), `${JSON.stringify({ state: 'Keyboard result 6 after stationary pointer and a real pointer move; desktop', geometry: desktopEnd }, null, 2)}\n`)
  for (let index = 7; index < 20; index += 1) {
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(index)).toHaveAttribute('data-selected', 'true')
  }
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  const endRecord = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.cmd-body')!
    const row = body.querySelector<HTMLElement>('[data-selected="true"]')!
    const footer = document.querySelector<HTMLElement>('.cmd-dialog-footer')!
    const r = row.getBoundingClientRect(), b = body.getBoundingClientRect(), f = footer.getBoundingClientRect()
    return { row: { top: r.top, bottom: r.bottom, height: r.height }, body: { top: b.top, bottom: b.bottom, clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, scrollTop: body.scrollTop }, footer: { top: f.top, bottom: f.bottom }, completeInsideScroller: r.top >= b.top && r.bottom <= b.bottom && b.bottom <= f.top }
  })
  expect(endRecord.completeInsideScroller).toBe(true)
  await page.screenshot({ path: path.join(evidenceDir, 'search-list-end-desktop.png'), animations: 'disabled' })
  await writeFile(path.join(evidenceDir, 'search-list-end-desktop.json'), `${JSON.stringify({ state: 'Last item selected at end of desktop result list', ...endRecord }, null, 2)}\n`)
  const phonePage = await page.context().newPage()
  await phonePage.setViewportSize(phone)
  await phonePage.goto('/movies')
  await phonePage.keyboard.press('Control+k')
  await expect(phonePage.getByRole('dialog', { name: 'Command Palette' })).toBeVisible()
  const phoneInput = phonePage.getByPlaceholder('Search your library…')
  await phoneInput.fill(title)
  const phoneRows = phonePage.locator('button.result-item')
  await expect(phoneRows).toHaveCount(20)
  await phoneRows.nth(19).scrollIntoViewIfNeeded()
  const phoneLastBox = await phoneRows.nth(19).boundingBox()
  expect(phoneLastBox).not.toBeNull()
  await phonePage.mouse.move(phoneLastBox!.x + phoneLastBox!.width / 2, phoneLastBox!.y + phoneLastBox!.height / 2)
  await expect(phoneRows.nth(19)).toHaveAttribute('data-selected', 'true')
  await phonePage.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  const phoneEnd = await phonePage.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const body = document.querySelector<HTMLElement>('.cmd-body')!
    const row = body.querySelector<HTMLElement>('[data-selected="true"]')!
    const footer = document.querySelector<HTMLElement>('.cmd-dialog-footer')!
    const d = dialog.getBoundingClientRect(), r = row.getBoundingClientRect(), b = body.getBoundingClientRect(), f = footer.getBoundingClientRect()
    const shell = dialog.firstElementChild as HTMLElement
    const style = (element: HTMLElement) => { const s = getComputedStyle(element); return { height: s.height, maxHeight: s.maxHeight, minHeight: s.minHeight, overflow: s.overflow, overflowY: s.overflowY, flex: s.flex } }
    return { viewport: { width: innerWidth, height: innerHeight }, dialog: { top: d.top, bottom: d.bottom, height: d.height, style: style(dialog) }, shell: { top: shell.getBoundingClientRect().top, bottom: shell.getBoundingClientRect().bottom, clientHeight: shell.clientHeight, scrollHeight: shell.scrollHeight, style: style(shell) }, body: { top: b.top, bottom: b.bottom, clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, scrollTop: body.scrollTop, style: style(body) }, row: { top: r.top, bottom: r.bottom }, footer: { top: f.top, bottom: f.bottom }, completeInsideScroller: r.top >= b.top && r.bottom <= b.bottom && b.bottom <= f.top, insideViewport: d.top >= 0 && d.bottom <= innerHeight && r.bottom <= innerHeight && f.bottom <= innerHeight }
  })
  expect(phoneEnd.completeInsideScroller).toBe(true)
  await phonePage.screenshot({ path: path.join(evidenceDir, 'search-list-end-phone.png'), animations: 'disabled' })
  await writeFile(path.join(evidenceDir, 'search-list-end-phone.json'), `${JSON.stringify({ state: 'Last item selected at end of Search results in a palette opened at phone viewport', ...phoneEnd }, null, 2)}\n`)
  expect(phoneEnd.insideViewport).toBe(true)
  const pointerEvents = await page.evaluate(() => (window as any).__palettePointerEvents)
  const record = { title, observations, pointerEvents, initialRow: 0, desktopEnd, phoneEnd }
  await mkdir(evidenceDir, { recursive: true })
  await writeFile(path.join(evidenceDir, 'stationary-pointer-after-fix.json'), `${JSON.stringify(record, null, 2)}\n`)
  await phonePage.close()
})

test('Add input order, provider guard, Manual isolation, drafts, exit, keyboard, and persisted creation', async ({ page, request }) => {
  const requests: string[] = []
  page.on('request', req => { if (/\/api\/libraries\/demo\/resolve/.test(req.url())) requests.push(req.url()) })
  const dialog = await openAdd(page)
  const query = page.getByPlaceholder('Search providers by title…')
  const category = page.getByRole('radiogroup', { name: 'Choose one category' })
  await expect(category.getByRole('radio')).toHaveCount(5)
  await expect(category.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
  await capture(page, 'add-default-category-desktop', 'Add title field visible with remembered default Movies category')
  await page.setViewportSize(phone)
  const addPhone = await capture(page, 'add-default-category-phone', 'Add title field visible with remembered default Movies category on phone')
  expect(addPhone.chips.filter((chip: any) => chip.visible).every((chip: any) => chip.height >= 44)).toBe(true)
  expect(requests).toEqual([])
  await page.setViewportSize(desktop)
  await query.fill('C')
  await page.waitForTimeout(350)
  expect(requests).toEqual([])
  await query.fill('Cinemeta Dune tracer')
  await expect(page.getByRole('button', { name: /Dune.*1984/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Dune.*2021/ })).toBeVisible()
  const resultsRequests = [...requests]
  expect(resultsRequests.length).toBeGreaterThan(0)
  await capture(page, 'add-results-desktop', 'Add title with default Movies scope; fixture provider results visible')
  await page.setViewportSize(phone)
  const addResultsPhone = await capture(page, 'add-results-phone', 'Add title with Movies scope; fixture provider results visible on phone')
  expect(addResultsPhone.visibleText).not.toMatch(/MOVIES\s+2 matches/i)
  expect(addResultsPhone.visibleText).not.toMatch(/\b2 matches\b/i)
  const queryGeometry = await dialog.locator('.palette-query-row').evaluate(row => {
    const rect = (element: Element) => {
      const value = element.getBoundingClientRect()
      return { x: value.x, y: value.y, right: value.right, bottom: value.bottom, width: value.width, height: value.height, centerY: value.top + value.height / 2 }
    }
    const lead = row.querySelector('.cmd-input-lead')!
    const input = row.querySelector('.cmd-input')!
    const clear = row.querySelector('.cmd-input-clear')!
    const manual = row.querySelector('.add-manually')!
    return { lead: rect(lead), input: rect(input), clear: rect(clear), manual: rect(manual) }
  })
  expect(Math.max(queryGeometry.lead.centerY, queryGeometry.input.centerY, queryGeometry.clear.centerY) - Math.min(queryGeometry.lead.centerY, queryGeometry.input.centerY, queryGeometry.clear.centerY)).toBeLessThanOrEqual(2)
  expect(Math.abs(queryGeometry.input.centerY - queryGeometry.manual.centerY)).toBeLessThanOrEqual(3)
  expect(queryGeometry.input.x).toBeGreaterThan(queryGeometry.lead.right)
  expect(queryGeometry.input.right).toBeLessThan(queryGeometry.clear.x)
  expect(queryGeometry.clear.right).toBeLessThan(queryGeometry.manual.x)
  await category.getByRole('radio', { name: 'Books' }).click()
  await expect(query).toHaveValue('Cinemeta Dune tracer')
  await query.fill('')
  await category.getByRole('radio', { name: 'Books' }).click()
  await expect(query).toHaveValue('')
  await query.fill('The Deterministic Atlas')
  await expect(page.getByRole('button', { name: /The Deterministic Atlas/ }).first()).toBeVisible()
  // Manual mode must not request providers, and its draft stays independent.
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(page.locator('#manual-title')).toHaveValue('The Deterministic Atlas')
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveCount(5)
  const requestsWhileManual = requests.length
  const manualTitle = `Palette Manual Persist ${Date.now()}`
  await page.locator('#manual-title').fill(manualTitle)
  await page.locator('#manual-year').fill('2020')
  await page.locator('#manual-status').selectOption('completed')
  await page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Movies' }).click()
  expect(requests.length).toBe(requestsWhileManual)
  await page.setViewportSize(desktop)
  await capture(page, 'manual-add-desktop', 'Manual title/year/status draft on desktop')
  await page.setViewportSize(phone)
  await capture(page, 'manual-add-phone', 'Manual title/year/status draft on phone')
  await page.setViewportSize(desktop)
  const requestsBeforeCreate = requests.length
  const create = page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/libraries\/demo\/items(?:\?|$)/.test(r.url()))
  await page.getByRole('button', { name: 'Add to library' }).click()
  const response = await create
  expect(response.status()).toBe(201)
  const body = await response.json() as { item: { id: string; title: string; category: string; year: number; status: string } }
  createdIds.add(body.item.id)
  expect(body.item).toMatchObject({ title: manualTitle, category: 'movies', year: 2020, status: 'completed' })
  await expect(page).toHaveURL(new RegExp(`/movies/${body.item.id}$`))
  await expect(page.getByRole('heading', { name: manualTitle, exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: manualTitle, exact: true })).toBeVisible()
  expect(await (await request.get(`/api/libraries/demo/items/${body.item.id}`)).json()).toMatchObject({ item: { id: body.item.id, title: manualTitle, category: 'movies', year: 2020, status: 'completed' }, externalIds: [] })
  expect(requests.length).toBe(requestsBeforeCreate)
  await openAdd(page)
  await page.getByRole('tablist', { name: 'Palette mode' }).getByRole('tab', { name: 'Search' }).click()
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible()
  await expect(page.getByPlaceholder('Search your library…')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toHaveCount(0)
  await appendFile(path.join(evidenceDir, 'command-palette-events.jsonl'), `${JSON.stringify({ name: 'add-manual-creation', itemId: body.item.id, title: body.item.title, category: body.item.category, year: body.item.year, status: body.item.status, requests, noProviderRequestInManual: true, persistedAfterReload: true })}\n`)
})

test('native controls keep their Enter/Space activation when results are loaded', async ({ page, request }) => {
  const title = `Palette Native Keyboard ${Date.now()}`
  const seed = await request.post('/api/libraries/demo/items', { data: { category: 'books', title } })
  expect(seed.status()).toBe(201)
  const seeded = (await seed.json() as { item: { id: string } }).item
  createdIds.add(seeded.id)

  const dialog = await openPalette(page)
  const query = page.getByPlaceholder('Search your library…')
  await query.fill(title)
  const result = page.getByRole('button', { name: new RegExp(title) })
  await expect(result).toBeVisible()
  const scope = page.getByRole('group', { name: 'Filter library categories' }).getByRole('button', { name: 'Books' })
  await scope.focus()
  await page.keyboard.press('Enter')
  await expect(scope).toHaveAttribute('aria-pressed', 'true')
  await expect(result).toBeVisible()
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/movies$/)

  const mode = page.getByRole('tablist', { name: 'Palette mode' })
  const addMode = mode.getByRole('tab', { name: 'Add' })
  await addMode.focus()
  await page.keyboard.press('Enter')
  await expect(addMode).toHaveAttribute('aria-selected', 'true')
  const addQuery = page.getByPlaceholder('Search providers by title…')
  const categories = page.getByRole('radiogroup', { name: 'Choose one category' })
  await categories.getByRole('radio', { name: 'Movies' }).click()
  await addQuery.fill('Cinemeta Dune tracer')
  const providerResult = page.getByRole('button', { name: /Dune.*1984/ })
  await expect(providerResult).toBeVisible()
  await capture(page, 'add-mode-native-button-enter-desktop', 'Provider result loaded; Search/Add tab activation with Enter preserves the result')

  const manualAction = page.getByRole('button', { name: 'Add manually' })
  await manualAction.focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('radiogroup', { name: 'Category' })).toBeVisible()
  await expect(page.locator('#manual-title')).toBeVisible()
  const back = page.getByRole('button', { name: 'Quick add' })
  await back.focus()
  await page.keyboard.press('Enter')
  await expect(providerResult).toBeVisible()
  const creates: string[] = []
  page.on('request', req => { if (req.method() === 'POST' && /\/api\/libraries\/demo\/items(?:\?|$)/.test(req.url())) creates.push(req.url()) })
  const booksRadio = page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio', { name: 'Books' })
  await booksRadio.focus()
  await page.keyboard.press('Space')
  await expect(booksRadio).toHaveAttribute('aria-checked', 'true')
  await expect(dialog).toBeVisible()
  expect(creates).toEqual([])

  await addMode.focus()
  await page.keyboard.press('Space')
  await expect(addMode).toHaveAttribute('aria-selected', 'true')
  const reopenedCategories = page.getByRole('radiogroup', { name: 'Choose one category' })
  await reopenedCategories.getByRole('radio', { name: 'Movies' }).click()
  const reopenedQuery = page.getByPlaceholder('Search providers by title…')
  await reopenedQuery.fill('Cinemeta Dune tracer')
  const reopenedResult = page.getByRole('button', { name: /Dune.*1984/ })
  await expect(reopenedResult).toBeVisible()
  const keyboardCreates: string[] = []
  page.on('request', req => { if (req.method() === 'POST' && /\/api\/libraries\/demo\/items(?:\?|$)/.test(req.url())) keyboardCreates.push(req.url()) })
  const createResponse = page.waitForResponse(response => response.request().method() === 'POST' && /\/api\/libraries\/demo\/items(?:\?|$)/.test(response.url()))
  await reopenedResult.focus()
  await page.keyboard.press('Enter')
  const created = await createResponse
  expect(created.status()).toBe(201)
  const createdItem = (await created.json() as { item: { id: string } }).item
  createdIds.add(createdItem.id)
  expect(keyboardCreates).toHaveLength(1)
  await expect(page).toHaveURL(new RegExp(`/movies/${createdItem.id}$`))
  expect(runtimeErrors).toEqual([])
})

test('visible Search/Add switch preserves independent queries and mounted Manual fields', async ({ page }) => {
  const dialog = await openPalette(page)
  const modeGroup = page.getByRole('tablist', { name: 'Palette mode' })
  await expect(modeGroup.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
  const footerAction = dialog.locator('.cmd-dialog-footer .kbd-row').last()
  await expect(footerAction).toBeVisible()
  await expect(footerAction).toHaveText('Esc close palette')
  await page.getByPlaceholder('Search your library…').fill('Visible switch library query')
  await expect(footerAction).toHaveText('Esc close palette')
  await capture(page, 'search-mode-desktop', 'Search mode selected through visible persistent shell switch')
  await page.setViewportSize(phone)
  await capture(page, 'search-mode-phone', 'Search mode selected through visible persistent shell switch on phone')
  await modeGroup.getByRole('tab', { name: 'Add' }).click()
  await expect(footerAction).toHaveText('Esc close palette')
  const addQuery = page.getByPlaceholder('Search providers by title…')
  await addQuery.fill('Visible switch provider query')
  await expect(footerAction).toHaveText('Esc close palette')
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(footerAction).toHaveText('Esc back to Quick add')
  const title = page.locator('#manual-title')
  await title.fill('Manual draft retained')
  await page.locator('#manual-year').fill('1999')
  await page.locator('#manual-status').selectOption('paused')
  await page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Books' }).click()
  await page.locator('input[type="file"]').setInputFiles('src/api/fixtures/local-cover.png')
  await expect(page.getByAltText('Cover preview')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(title).toHaveValue('Manual draft retained')
  await expect(page.locator('#manual-year')).toHaveValue('1999')
  await expect(page.locator('#manual-status')).toHaveValue('paused')
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByAltText('Cover preview')).toBeVisible()
  await modeGroup.getByRole('tab', { name: 'Search' }).click()
  await expect(footerAction).toHaveText('Esc close palette')
  await expect(page.getByPlaceholder('Search your library…')).toHaveValue('Visible switch library query')
  await modeGroup.getByRole('tab', { name: 'Add' }).click()
  await expect(footerAction).toHaveText('Esc close palette')
  await expect(page.getByPlaceholder('Search providers by title…')).toHaveValue('Visible switch provider query')
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(footerAction).toHaveText('Esc back to Quick add')
  await expect(title).toHaveValue('Manual draft retained')
  await expect(page.locator('#manual-year')).toHaveValue('1999')
  await expect(page.locator('#manual-status')).toHaveValue('paused')
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByAltText('Cover preview')).toBeVisible()
  const tabs = page.getByRole('tablist', { name: 'Palette mode' })
  const searchTab = tabs.getByRole('tab', { name: 'Search' })
  const addTab = tabs.getByRole('tab', { name: 'Add' })
  await addTab.focus()
  await page.keyboard.press('Home')
  await expect(searchTab).toHaveAttribute('aria-selected', 'true')
  await expect(searchTab).toBeFocused()
  await page.keyboard.press('End')
  await expect(addTab).toHaveAttribute('aria-selected', 'true')
  await expect(addTab).toBeFocused()
  await page.getByRole('button', { name: 'Add manually' }).click()
  await page.setViewportSize(desktop)
  await capture(page, 'manual-switch-desktop', 'Manual title/year/status/category/local-cover draft retained across visible Search/Add switch')
  await page.setViewportSize(phone)
  await capture(page, 'manual-switch-phone', 'Manual title/year/status/category/local-cover draft retained on phone')
  expect(await dialog.locator('[id="manual-title"]').count()).toBe(1)
  expect(await dialog.locator('[id="picked-title"]').count()).toBe(0)
})

 test('Search provider query resumes after Manual tab and category changes', async ({ page }) => {
  const requests: string[] = []
  page.on('request', req => { if (/\/api\/libraries\/demo\/resolve/.test(req.url())) requests.push(req.url()) })
  await openAdd(page)
  const query = page.getByPlaceholder('Search providers by title…')
  const categories = page.getByRole('radiogroup', { name: 'Choose one category' })
  await categories.getByRole('radio', { name: 'Books' }).click()
  await query.fill('The Deterministic Atlas')
  await expect(page.getByRole('button', { name: /The Deterministic Atlas/ }).first()).toBeVisible()
  expect(requests.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(page.locator('#manual-title')).toHaveValue('The Deterministic Atlas')
  const requestCountInManual = requests.length
  await page.locator('#manual-title').fill('Separate manual draft')
  await page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Movies' }).click()
  expect(requests.length).toBe(requestCountInManual)
  await page.getByRole('button', { name: 'Quick add' }).click()
  await expect(query).toHaveValue('The Deterministic Atlas')
  await page.waitForTimeout(450)
  await capture(page, 'add-query-resume-after-manual', 'Return to Search providers with retained query and Movies scope; resolver resumes')
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(page.locator('#manual-title')).toHaveValue('Separate manual draft')
  expect(requests.length, `Expected provider query to resume after Manual tab; observed requests: ${JSON.stringify(requests)}`).toBeGreaterThan(requestCountInManual)
  const afterChangedCategoryResume = requests.length
  await page.getByRole('button', { name: 'Quick add' }).click()
  await page.waitForTimeout(450)
  expect(requests.length, `Expected unchanged Movies query to resume after Manual tab; observed requests: ${JSON.stringify(requests)}`).toBeGreaterThan(afterChangedCategoryResume)
})

test('Add keyboard category navigation and library match remain legible in active themes', async ({ page, request }) => {
  const title = `The Acceptance Atlas ${Date.now()}`
  const seed = await request.post('/api/libraries/demo/items', { data: { category: 'books', title: 'The Acceptance Atlas' } })
  expect(seed.status()).toBe(201)
  const id = (await seed.json() as { item: { id: string } }).item.id
  createdIds.add(id)
  const dialog = await openAdd(page)
  const category = page.getByRole('radiogroup', { name: 'Choose one category' })
  await category.getByRole('radio', { name: 'Movies' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(category.getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  await page.getByPlaceholder('Search providers by title…').fill('Acceptance Atlas')
  await expect(page.getByRole('button', { name: /The Acceptance Atlas.*Added/ })).toBeVisible()
  const row = page.getByRole('button', { name: /The Acceptance Atlas.*Added/ })
  const ratio = await row.evaluate(el => {
    const target = el.querySelector<HTMLElement>('.result-added')!
    const toRgb = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number)
    const luminance = (value: string) => {
      const [r, g, b] = toRgb(value).map(n => { const c = n / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const foreground = getComputedStyle(target).color
    let background = 'rgb(0, 0, 0)'
    for (let node: HTMLElement | null = target; node; node = node.parentElement) {
      const candidate = getComputedStyle(node).backgroundColor
      if (!candidate.startsWith('rgba(0, 0, 0, 0)') && candidate !== 'transparent') { background = candidate; break }
    }
    return { foreground, background, ratio: (Math.max(luminance(foreground), luminance(background)) + 0.05) / (Math.min(luminance(foreground), luminance(background)) + 0.05) }
  })
  expect(ratio.ratio).toBeGreaterThanOrEqual(4.5)
  const commandEvidence = await capture(page, 'provider-added-command-theme-desktop', 'Existing provider result marked Added in the active default theme')
  expect((commandEvidence.addedIndicator as { contrast: number }).contrast).toBeGreaterThanOrEqual(4.5)

  for (const theme of ['Tokyo Night', 'Catppuccin']) {
    await page.keyboard.press('Escape')
    await page.goto('/settings')
    await page.getByRole('button', { name: theme, exact: true }).click()
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe(theme === 'Tokyo Night' ? 'tokyo-night' : 'catppuccin')
    const themedDialog = await openAdd(page)
    const themedCategory = page.getByRole('radiogroup', { name: 'Choose one category' })
    await themedCategory.getByRole('radio', { name: 'Books' }).click()
    await page.getByPlaceholder('Search providers by title…').fill('Acceptance Atlas')
    const themedRow = page.getByRole('button', { name: /The Acceptance Atlas.*Added/ })
    await expect(themedRow).toBeVisible()
    const themedEvidence = await capture(page, `provider-added-${theme.toLowerCase().replaceAll(' ', '-')}-desktop`, `Existing provider result marked Added in active ${theme} theme`)
    const metrics = themedEvidence.addedIndicator as { contrast: number; color: string; background: string }
    expect(metrics.contrast).toBeGreaterThanOrEqual(4.5)
    await expect(themedDialog.getByRole('button', { name: 'Add manually' })).toBeVisible()
  }
})

test('presentation controls expose accurate tooltips and manual/query layout measurements', async ({ page }) => {
  await page.setViewportSize(desktop)
  await page.goto('/movies')
  const search = page.getByRole('button', { name: 'Search your library' })
  const add = page.getByRole('button', { name: 'Quick add' })
  await expect(search).toBeVisible()
  await expect(add).toBeVisible()
  await expect(search).not.toHaveAttribute('title')
  await expect(add).not.toHaveAttribute('title')
  await search.hover()
  const searchTooltip = page.getByRole('tooltip')
  await expect(searchTooltip).toContainText('Search your library')
  await expect(searchTooltip.locator('kbd')).toHaveText(['Ctrl', 'K', '/'])
  await page.screenshot({ path: path.join(evidenceDir, 'palette-search-tooltip-desktop.png') })
  await search.focus()
  await expect(page.getByRole('tooltip')).toContainText('Search your library')
  await add.hover()
  const addTooltip = page.getByRole('tooltip')
  await expect(addTooltip).toContainText('Quick add')
  await expect(addTooltip.locator('kbd')).toHaveText(['Ctrl', 'N', '+'])
  await page.screenshot({ path: path.join(evidenceDir, 'palette-quick-add-tooltip-desktop.png') })

  const geometry: Array<{ viewport: number; input: number; manual: number }> = []
  let desktopNotesCoverBottomDelta: number | null = null
  for (const width of [1440, 700, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.keyboard.press('Control+n')
    const dialog = page.getByRole('dialog', { name: 'Command Palette' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('tab', { name: 'Add' }).click()
    await expect(dialog.getByPlaceholder('Search providers by title…')).toBeVisible()
    const input = dialog.locator('.cmd-input-row')
    const manual = dialog.getByRole('button', { name: 'Add manually' })
    const sizes = await Promise.all([input, manual].map(locator => locator.evaluate(element => element.getBoundingClientRect().height)))
    geometry.push({ viewport: width, input: sizes[0], manual: sizes[1] })
    expect(Math.abs(sizes[0] - sizes[1]), `query/manual height mismatch at ${width}px`).toBeLessThanOrEqual(0.5)
    await manual.click()
    await expect(dialog.locator('#manual-notes')).toBeVisible()
    const notes = dialog.locator('#manual-notes')
    const coverUrl = dialog.getByRole('textbox', { name: 'Cover image URL' })
    await expect(coverUrl).toBeVisible()
    if (width === 1440) {
      const aligned = await Promise.all([notes, coverUrl].map(locator => locator.evaluate(element => element.getBoundingClientRect().bottom)))
      desktopNotesCoverBottomDelta = Math.abs(aligned[0] - aligned[1])
      expect(desktopNotesCoverBottomDelta, 'desktop Notes and cover URL lower edges').toBeLessThanOrEqual(12)
      const back = dialog.getByRole('button', { name: 'Quick add' })
      await back.hover()
      const borderOnHover = await back.evaluate(element => getComputedStyle(element).borderTopColor)
      expect(borderOnHover).not.toBe('rgba(0, 0, 0, 0)')
      await back.focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Shift+Tab')
      await expect(back).toBeFocused()
      expect(await back.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid')
      await page.screenshot({ path: path.join(evidenceDir, 'palette-manual-desktop.png') })
    }
    if (width === 390) await page.screenshot({ path: path.join(evidenceDir, 'palette-manual-phone.png') })
    await page.keyboard.press('Escape')
    await expect(dialog.locator('.cmd-body')).toBeHidden()
  }

  await page.setViewportSize(desktop)
  await page.goto('/movies')
  await page.getByRole('button', { name: 'Search your library' }).click()
  const dialog = page.getByRole('dialog', { name: 'Command Palette' })
  const themeMeasurements: Array<Record<string, unknown>> = []
  for (const theme of ['command', 'tokyo-night', 'catppuccin']) {
    await page.locator('html').evaluate((element, value) => element.setAttribute('data-theme', value), theme)
    const searchChips = dialog.locator('.category-chips-search button').filter({ hasText: 'Books' })
    const searchIdle = await searchChips.evaluate(element => getComputedStyle(element).backgroundColor)
    await searchChips.hover()
    const searchHover = await searchChips.evaluate(element => getComputedStyle(element).backgroundColor)
    await searchChips.evaluate(element => element.classList.add('selected'))
    await page.mouse.move(5, 5)
    await page.waitForTimeout(180)
    const searchSelected = await searchChips.evaluate(element => getComputedStyle(element).backgroundColor)
    await searchChips.evaluate(element => element.classList.remove('selected'))
    await expect(dialog.locator('.cmd-body')).toBeVisible()
    const scrollbar = await dialog.locator('.cmd-body').evaluate(element => ({
      color: getComputedStyle(element).scrollbarColor,
      thumb: getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor,
    }))
    expect(searchIdle).not.toBe(searchHover)
    expect(searchSelected).not.toBe(searchIdle)

    await dialog.getByRole('tab', { name: 'Add' }).click()
    const providerCandidate = dialog.locator('.category-chips-provider button:not(.selected)').first()
    const providerLabel = await providerCandidate.getAttribute('aria-label')
    const providerChip = dialog.locator(`.category-chips-provider button[aria-label="${providerLabel}"]`)
    const providerIdle = await providerChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await providerChip.hover()
    const providerHover = await providerChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await providerChip.evaluate(element => element.classList.add('selected'))
    await page.mouse.move(5, 5)
    await page.waitForTimeout(180)
    const providerSelected = await providerChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await providerChip.evaluate(element => element.classList.remove('selected'))
    await dialog.getByRole('button', { name: 'Add manually' }).click()
    const manualCandidate = dialog.locator('.category-chips-manual button:not(.selected)').first()
    const manualLabel = await manualCandidate.getAttribute('aria-label')
    const manualChip = dialog.locator(`.category-chips-manual button[aria-label="${manualLabel}"]`)
    const manualIdle = await manualChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await manualChip.hover()
    const manualHover = await manualChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await manualChip.evaluate(element => element.classList.add('selected'))
    await page.mouse.move(5, 5)
    await page.waitForTimeout(180)
    const manualSelected = await manualChip.evaluate(element => getComputedStyle(element).backgroundColor)
    await manualChip.evaluate(element => element.classList.remove('selected'))
    expect(searchHover).not.toBe(searchIdle)
    expect(searchSelected).not.toBe(searchIdle)
    expect(providerHover).not.toBe(providerIdle)
    expect(providerSelected).not.toBe(providerIdle)
    expect(manualHover).not.toBe(manualIdle)
    expect(manualSelected).not.toBe(manualIdle)
    expect(scrollbar.color).not.toContain('255, 255, 255')
    expect(scrollbar.thumb).not.toBe('rgba(0, 0, 0, 0)')
    themeMeasurements.push({ theme, search: { idle: searchIdle, hover: searchHover, selected: searchSelected }, provider: { idle: providerIdle, hover: providerHover, selected: providerSelected }, manual: { idle: manualIdle, hover: manualHover, selected: manualSelected }, scrollbar })
    await page.keyboard.press('Escape')
    await expect(dialog.locator('.cmd-body')).toBeHidden()
    await page.getByRole('button', { name: 'Search your library' }).click()
  }
  await writeFile(path.join(evidenceDir, 'palette-layout-measurements.json'), `${JSON.stringify({ geometry, desktopNotesCoverBottomDelta, themeMeasurements }, null, 2)}\n`)
  expect(runtimeErrors, JSON.stringify(runtimeErrors)).toEqual([])
})

test.afterAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  const lines = async (file: string) => (await readFile(path.join(evidenceDir, file), 'utf8').catch(() => ''))
    .split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>)
  const captures = await lines('command-palette-captures.jsonl')
  const tests = await lines('command-palette-tests.jsonl')
  const events = await lines('command-palette-events.jsonl')
  await writeFile(path.join(evidenceDir, 'command-palette-acceptance.json'), `${JSON.stringify({ captures, count: captures.length, tests, testCount: tests.length, events }, null, 2)}\n`)
})
