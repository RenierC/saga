import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const captureRoot = process.env.SAGA_E2E_CAPTURE_DIR
  ? path.resolve(process.env.SAGA_E2E_CAPTURE_DIR)
  : path.resolve('test-results/visual-evidence')
type Library = 'demo' | 'personal'

async function createMovie(request: APIRequestContext, library: Library, title: string) {
  const response = await request.post(`/api/libraries/${library}/items`, { data: { category: 'movies', title } })
  expect(response.status()).toBe(201)
  const { item } = await response.json() as { item: { id: string } }
  const details = await request.post(`/api/libraries/${library}/items/${item.id}/movie-details`, { data: { plot: `Fixture content for ${library}.` } })
  expect(details.ok()).toBeTruthy()
  return item.id
}

async function recordCapture(page: Page, name: string, viewport: { width: number; height: number }, state: string) {
  await mkdir(captureRoot, { recursive: true })
  const file = path.join(captureRoot, `${name}.png`)
  await page.screenshot({ path: file, fullPage: false })
  const evidence = await page.evaluate(() => {
    const elements = [...document.querySelectorAll('main, [role="dialog"], [role="alertdialog"], [aria-label="Demo library"], h1, button')]
      .filter(element => { const rect = element.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden' })
      .slice(0, 28).map(element => {
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element)
        return { tag: element.tagName, role: element.getAttribute('role'), label: element.getAttribute('aria-label'), text: (element.textContent ?? '').trim().slice(0, 100), rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, font: style.font, overflowX: style.overflowX }
      })
    const marker = document.querySelector('[aria-label="Demo library"]')
    const markerRect = marker?.getBoundingClientRect()
    const intersects = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    const toolbarButtons = [...document.querySelectorAll('.cmd-gallery-views button')].filter(button => {
      const rect = button.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && getComputedStyle(button).visibility === 'visible'
    }).map(button => {
      const rect = button.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      return { text: (button.textContent ?? '').trim(), hitTarget: hit !== null && button.contains(hit), markerOverlap: Boolean(markerRect && intersects(markerRect, rect)) }
    })
    return { url: location.href, viewport: { width: innerWidth, height: innerHeight }, loadingTextPresent: /loading…|loading\.\.\./i.test(document.body.innerText), documentScrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, marker: markerRect ? { x: markerRect.x, y: markerRect.y, width: markerRect.width, height: markerRect.height, font: getComputedStyle(marker!).font } : null, toolbarButtons, elements }
  })
  const report = { name, state, screenshot: file, consoleErrors: errorLog.get(page)?.consoleErrors ?? [], pageErrors: errorLog.get(page)?.pageErrors ?? [], ...evidence }
  const reportPath = path.join(captureRoot, 'ui-evidence.json')
  let reports: unknown[] = []
  try { reports = JSON.parse(await readFile(reportPath, 'utf8')) as unknown[] } catch {}
  reports = reports.filter((entry) => (entry as { name?: string }).name !== name)
  reports.push(report)
  await writeFile(reportPath, `${JSON.stringify(reports, null, 2)}\n`)
  if (name.startsWith('loaded-demo-shell')) {
    expect(evidence.marker).not.toBeNull()
    expect(evidence.toolbarButtons.every(button => button.hitTarget && !button.markerOverlap)).toBe(true)
    if (viewport.width >= 768) expect(evidence.toolbarButtons.length).toBeGreaterThan(0)
  }
}

function collectErrors(page: Page) {
  const errors: string[] = []
  const observed = { consoleErrors: [] as string[], pageErrors: [] as string[] }
  errorLog.set(page, observed)
  page.on('console', message => {
    if (message.type() !== 'error') return
    const error = `${message.text()} (${message.location().url || 'unknown URL'})`
    errors.push(error); observed.consoleErrors.push(error)
  })
  page.on('pageerror', error => {
    const message = `pageerror: ${error.message} (${page.url()})`
    errors.push(message)
    observed.pageErrors.push(message)
  })
  return errors
}
const errorLog = new WeakMap<Page, { consoleErrors: string[]; pageErrors: string[] }>()

test('fresh welcome has only two choices, makes no library request, and resists dismissal', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('/movies')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Try demo' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start my library' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.click(2, 2)
  await expect(dialog).toBeVisible()
  expect(requests.filter(url => url.includes('/api/libraries/'))).toEqual([])
})

test('welcome keyboard choice is remembered on reload', async ({ page }) => {
  await page.goto('/')
  const personal = page.getByRole('button', { name: 'Start my library' })
  await personal.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('saga.library'))).toBe('personal')
  await page.reload()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('/settings')
  await expect(page.getByRole('button', { name: 'Try demo' })).toBeVisible()
})

test('two libraries retain same-title API media, switch without cross-library cache, preserve deep routes and back', async ({ page, request }) => {
  const title = `Gateway Isolated Movie ${Date.now()}`
  const demoId = await createMovie(request, 'demo', title)
  const personalId = await createMovie(request, 'personal', title)
  const demoOnly = `Demo-only Movie ${Date.now()}`, personalOnly = `Personal-only Movie ${Date.now()}`
  const demoOnlyId = await createMovie(request, 'demo', demoOnly)
  await createMovie(request, 'personal', personalOnly)
  expect(demoId).not.toBe(personalId)
  await page.addInitScript(() => { if (!sessionStorage.getItem('e2e-library-selected')) { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') } })
  await page.goto(`/movies/${demoId}`)
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Open my library' }).click()
  await expect(page).toHaveURL(/\/movies$/)
  await expect(page.getByRole('button', { name: new RegExp(personalOnly) })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(demoOnly) })).toHaveCount(0)
  await page.getByRole('button', { name: new RegExp(title) }).click()
  await expect(page).toHaveURL(new RegExp(`/movies/${personalId}$`))
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('button', { name: new RegExp(personalOnly) })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(demoOnly) })).toHaveCount(0)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Try demo' }).click()
  await expect(page).toHaveURL(/\/movies$/)
  await expect(page.getByRole('button', { name: new RegExp(demoOnly) })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(personalOnly) })).toHaveCount(0)
  await page.getByRole('button', { name: new RegExp(demoOnly) }).click()
  await expect(page).toHaveURL(new RegExp(`/movies/${demoOnlyId}$`))
  await expect(page.getByRole('heading', { name: demoOnly, exact: true })).toBeVisible()
  expect((await request.get(`/api/libraries/demo/items/${demoId}`)).ok()).toBeTruthy()
  expect((await request.get(`/api/libraries/personal/items/${personalId}`)).ok()).toBeTruthy()
})

test('cancelled demo reset makes no request; confirmed reset restores curated demo and preserves personal API record', async ({ page, request }) => {
  const demoTitle = `Reset Demo ${Date.now()}`, personalTitle = `Keep Personal ${Date.now()}`
  const demoId = await createMovie(request, 'demo', demoTitle), personalId = await createMovie(request, 'personal', personalTitle)
  await page.addInitScript(() => { if (!sessionStorage.getItem('e2e-library-selected')) { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') } })
  await page.goto('/settings')
  let resetRequests = 0
  page.on('request', outgoing => { if (outgoing.method() === 'POST' && outgoing.url().endsWith('/api/libraries/demo/reset')) resetRequests++ })
  await page.getByRole('button', { name: 'Reset demo' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Reset demo' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  expect(resetRequests).toBe(0)
  await page.getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Reset demo' })).toBeVisible()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByText('Demo reset.')).toBeVisible()
  expect(resetRequests).toBe(1)
  expect((await request.get(`/api/libraries/demo/items/${demoId}`)).status()).toBe(404)
  const restored = await request.get('/api/libraries/demo/items')
  expect(restored.ok()).toBeTruthy()
  const restoredItems = (await restored.json()).items as { title: string }[]
  expect(restoredItems).toHaveLength(10)
  expect(restoredItems.map(item => item.title)).toContain('The Glass Orbit')
  await page.goto('/movies')
  await expect(page.getByRole('button', { name: new RegExp(demoTitle) })).toHaveCount(0)
  const preserved = await request.get(`/api/libraries/personal/items/${personalId}`)
  expect(preserved.ok()).toBeTruthy()
  expect(await preserved.json()).toMatchObject({ item: { title: personalTitle } })
})

test('two pages share remembered preference without redirecting an already-active tab', async ({ context, request }) => {
  const title = `Tab Stable Movie ${Date.now()}`, demoId = await createMovie(request, 'demo', title)
  const first = await context.newPage()
  await first.addInitScript(() => { if (!sessionStorage.getItem('e2e-library-selected')) { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') } })
  await first.goto(`/movies/${demoId}`)
  await expect(first.getByRole('heading', { name: title, exact: true })).toBeVisible()
  const second = await context.newPage()
  await second.goto('/settings')
  await second.getByRole('button', { name: 'Open my library' }).click()
  await expect.poll(() => first.evaluate(() => localStorage.getItem('saga.library'))).toBe('personal')
  await expect(first.getByLabel('Demo library')).toBeVisible()
  await expect(first.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(second).toHaveURL(/\/movies$/)
})

test('captures actual desktop and phone welcome states', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    collectErrors(page)
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try demo' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start my library' })).toBeVisible()
    await expect(page.getByText(/loading/i)).toHaveCount(0)
    const controls = await page.locator('[role="dialog"] button').evaluateAll(buttons => buttons.map(button => {
      const rect = button.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      return { withinViewport: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight, hitTarget: hit !== null && button.contains(hit) }
    }))
    expect(controls.length).toBe(2)
    expect(controls.every(control => control.withinViewport && control.hitTarget)).toBe(true)
    await recordCapture(page, `welcome-${viewport.width}x${viewport.height}`, viewport, 'fresh welcome, no library selected')
  }
})

test('captures loaded demo, Settings controls and open reset confirmation on desktop and phone', async ({ page, request }) => {
  const errors = collectErrors(page), title = `Visual Fixture ${Date.now()}`
  await createMovie(request, 'demo', title)
  await page.addInitScript(() => { if (!sessionStorage.getItem('e2e-library-selected')) { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') } })
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const suffix = `${viewport.width}x${viewport.height}`
    await page.setViewportSize(viewport)
    await page.goto('/movies')
    await expect(page.getByLabel('Demo library').first()).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(title) })).toBeVisible()
    await expect(page.getByText(/loading/i)).toHaveCount(0)
    await recordCapture(page, `loaded-demo-shell-${suffix}`, viewport, 'loaded demo movie list with demo marker')
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.getByLabel('Demo library').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open my library' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reset demo' })).toBeVisible()
    await recordCapture(page, `settings-library-controls-${suffix}`, viewport, 'Settings with demo active and reset control')
    await page.getByRole('button', { name: 'Reset demo' }).click()
    await expect(page.getByRole('alertdialog', { name: 'Reset demo' })).toBeVisible()
    await recordCapture(page, `settings-reset-confirmation-${suffix}`, viewport, 'open destructive demo reset confirmation')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  }
  expect(errors).toEqual([])
})
