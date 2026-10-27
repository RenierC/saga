import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/local-cover-acceptance')
const title = `Local Cover Acceptance ${Date.now()}`

test('manual Add browse/drop, create, reload, replace, and remove local cover', async ({ page, request }) => {
  const captureLayout = async (name: string) => {
    const layout = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('.cmd-dialog-box')!
      const scrollCandidate = [dialog, ...dialog.querySelectorAll<HTMLElement>('*')].find(element => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight) ?? dialog.firstElementChild as HTMLElement
      const submit = dialog.querySelector<HTMLElement>('.add-submit')!
      const close = dialog.querySelector<HTMLElement>('[aria-label="Close Add dialog"]')!
      const rect = (element: Element) => { const { x, y, width, height, bottom } = element.getBoundingClientRect(); return { x, y, width, height, bottom } }
      return {
        viewport: { width: innerWidth, height: innerHeight },
        dialog: { rect: rect(dialog), maxHeight: getComputedStyle(dialog).maxHeight, overflowY: getComputedStyle(dialog).overflowY },
        scroller: { className: scrollCandidate.className, rect: rect(scrollCandidate), minHeight: getComputedStyle(scrollCandidate).minHeight, overflowY: getComputedStyle(scrollCandidate).overflowY, clientHeight: scrollCandidate.clientHeight, scrollHeight: scrollCandidate.scrollHeight, scrollTop: scrollCandidate.scrollTop },
        submit: rect(submit), close: rect(close),
      }
    })
    console.log(`${name} layout ${JSON.stringify(layout)}`)
    return layout
  }
  await mkdir(evidenceDir, { recursive: true })
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'personal')
    sessionStorage.setItem('e2e-library-selected', '1')
    const gate = { enabled: false, pending: [] as Array<() => void> }
    Object.defineProperty(window, '__coverDecodeGate', { value: gate })
    const NativeImage = window.Image
    window.Image = class extends NativeImage {
      private delayedLoad: ((event: Event) => void) | null = null
      set onload(handler: ((event: Event) => void) | null) {
        this.delayedLoad = handler
        if (!gate.enabled) super.onload = handler
      }
      get onload() { return gate.enabled ? this.delayedLoad : super.onload }
      set src(value: string) {
        super.src = value
        if (gate.enabled) this.addEventListener('load', () => { gate.pending.push(() => this.delayedLoad?.call(this, new Event('load'))) }, { once: true })
      }
    }
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/movies')
  const providerRequests: string[] = []
  page.on('request', outgoing => { if (outgoing.url().includes('/resolve')) providerRequests.push(outgoing.url()) })
  await page.keyboard.press('Control+k')
  const dialog = page.locator('.cmd-dialog-box')
  const search = page.getByPlaceholder('Type to search, add, or jump…')
  await search.fill('+')
  await expect(page.getByRole('tab', { name: 'Manual entry' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add manually' })).toHaveCount(0)
  await expect(page.locator('.add-search-categories button')).toHaveCount(5)
  await expect(page.locator('.cmd-input')).toHaveCount(1)
  const categoryIconMetrics = await page.locator('.add-search-categories button > span').evaluateAll(elements => elements.map(element => ({ text: element.textContent, fontSize: getComputedStyle(element).fontSize, rect: (() => { const box = element.getBoundingClientRect(); return { width: box.width, height: box.height } })() })))
  const navIconMetrics = await page.locator('.cmd-sidebar-utility-nav .cat-icon, .cmd-sidebar-link .cat-icon').evaluateAll(elements => elements.filter(element => element.getBoundingClientRect().width > 0).map(element => {
    const container = element.getBoundingClientRect()
    const icon = element.querySelector('svg')
    const iconRect = icon?.getBoundingClientRect()
    return { label: element.parentElement?.textContent?.trim(), container: { width: container.width, height: container.height }, icon: iconRect ? { width: iconRect.width, height: iconRect.height, styleWidth: getComputedStyle(icon!).width, styleHeight: getComputedStyle(icon!).height } : null }
  }))
  expect(categoryIconMetrics).toHaveLength(5)
  console.log(`owner-feedback category icons ${JSON.stringify(categoryIconMetrics)}`)
  console.log(`owner-feedback sidebar icon metrics ${JSON.stringify(navIconMetrics)}`)
  await page.screenshot({ path: path.join(evidenceDir, 'add-search-desktop-1440x1000.png') })
  await page.setViewportSize({ width: 1280, height: 577 })
  await page.getByRole('tab', { name: 'Manual entry' }).click()
  await expect(dialog.getByPlaceholder('Type to search, add, or jump…')).toHaveCount(0)
  const category = dialog.locator('.manual-category-picker')
  await expect(category.getByRole('button')).toHaveCount(5)
  await category.getByRole('button', { name: /Movies/ }).click()
  await dialog.locator('#picked-title').fill(title)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({ path: path.join(evidenceDir, 'add-manual-desktop-1440x1000.png') })
  await page.setViewportSize({ width: 1280, height: 577 })
  await page.evaluate(async () => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))))
  await page.mouse.move(950, 400)
  await page.mouse.wheel(0, 300)
  const shortLayout = await captureLayout('manual-1280x577-after-wheel')
  await page.screenshot({ path: path.join(evidenceDir, 'manual-add-desktop-1280x577.png') })
  expect(shortLayout.dialog.rect.bottom).toBeLessThanOrEqual(577)
  expect(shortLayout.submit.y).toBeGreaterThanOrEqual(0)
  expect(shortLayout.submit.bottom).toBeLessThanOrEqual(577)
  expect(shortLayout.close.y).toBeGreaterThanOrEqual(0)
  expect(shortLayout.close.bottom).toBeLessThanOrEqual(577)
  await expect(dialog.getByRole('button', { name: 'Add to library' })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Close Add dialog' })).toBeVisible()
  const browse = dialog.getByRole('button', { name: 'Browse image' })
  const chooser = page.waitForEvent('filechooser')
  await browse.click()
  const fileChooser = await chooser
  const firstPng = await page.screenshot({ type: 'png' })
  await fileChooser.setFiles({ name: 'first-cover.png', mimeType: 'image/png', buffer: firstPng })
  await expect(dialog.getByRole('img', { name: 'Cover preview' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Add to library' })).toBeEnabled()
  const coverControls = await dialog.locator('.local-cover-actions').evaluate(element => {
    const rect = (node: Element) => { const { x, y, width, height, bottom } = node.getBoundingClientRect(); return { x, y, width, height, bottom } }
    const actions = [...element.children].filter(node => node instanceof HTMLElement && getComputedStyle(node).display !== 'none')
    return { container: rect(element), display: getComputedStyle(element).display, flexDirection: getComputedStyle(element).flexDirection, items: actions.map(node => {
      const style = getComputedStyle(node)
      return { text: node.textContent?.trim(), rect: rect(node), style: { fontSize: style.fontSize, color: style.color, backgroundColor: style.backgroundColor, borderWidth: style.borderWidth, borderStyle: style.borderStyle, borderColor: style.borderColor, textDecorationLine: style.textDecorationLine } }
    }) }
  })
  const browseControl = coverControls.items.find(item => item.text === 'Browse image')!
  const removeControl = coverControls.items.find(item => item.text === 'Remove cover')!
  const browseRect = browseControl.rect
  const removeRect = removeControl.rect
  expect(coverControls.flexDirection).toBe('column')
  expect(browseControl.style.borderWidth).toBe('1px')
  expect(browseControl.style.borderStyle).toBe('solid')
  expect(removeControl.style.textDecorationLine).toContain('underline')
  expect(removeRect.y).toBeGreaterThan(browseRect.bottom)
  console.log(`owner-feedback selected-cover controls ${JSON.stringify(coverControls)}`)
  await page.screenshot({ path: path.join(evidenceDir, 'manual-cover-selected-stacked-controls-1280x577.png') })
  await dialog.getByRole('button', { name: 'Add to library' }).click()
  await expect(page).toHaveURL(/\/movies\/[A-Za-z0-9_-]+$/)
  const itemId = page.url().split('/').pop()!
  const getItem = async () => request.get(`/api/libraries/personal/items/${itemId}`)
  let detail = await getItem()
  expect(detail.status()).toBe(200)
  let body = await detail.json() as { item: { title: string; coverImage: string | null } }
  expect(body.item).toMatchObject({ title, coverImage: expect.stringMatching(/\/items\/[^/]+\/cover/) })
  const firstCoverUrl = body.item.coverImage!
  const firstCover = await request.get(firstCoverUrl)
  expect(firstCover.ok()).toBeTruthy()
  expect(firstCover.headers()['content-type']).toContain('image/webp')
  await page.reload()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  const loadedCover = page.locator('img[src*="/cover"]').first()
  await expect(loadedCover).toBeVisible()
  await expect.poll(() => loadedCover.evaluate(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0)).toBe(true)
  await page.screenshot({ path: path.join(evidenceDir, 'saved-local-cover-detail-desktop.png'), fullPage: true })

  await page.getByRole('button', { name: 'Change cover' }).first().click()
  const pendingPicker = page.getByRole('dialog', { name: 'Change cover' })
  await page.evaluate(() => { (window as unknown as Window & { __coverDecodeGate: { enabled: boolean } }).__coverDecodeGate.enabled = true })
  const pendingChooser = page.waitForEvent('filechooser')
  await pendingPicker.getByRole('button', { name: 'Browse image' }).click()
  await (await pendingChooser).setFiles({ name: 'deferred-cover.png', mimeType: 'image/png', buffer: await page.screenshot({ type: 'png' }) })
  await expect(pendingPicker.getByRole('status')).toHaveText('Optimizing cover…')
  await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __coverDecodeGate: { pending: Array<() => void> } }).__coverDecodeGate.pending.length)).toBe(1)
  await pendingPicker.getByRole('button', { name: 'Close' }).click()
  await expect(pendingPicker).toHaveCount(0)
  await page.getByRole('button', { name: 'Change cover' }).first().click()
  const reopenedPicker = page.getByRole('dialog', { name: 'Change cover' })
  await expect(reopenedPicker.getByRole('button', { name: 'Save' })).toBeEnabled()
  await page.evaluate(() => {
    const gate = (window as unknown as Window & { __coverDecodeGate: { enabled: boolean; pending: Array<() => void> } }).__coverDecodeGate
    gate.pending.splice(0).forEach(resolve => resolve())
    gate.enabled = false
  })
  await expect(reopenedPicker.getByRole('status')).toHaveCount(0)
  await expect(reopenedPicker.getByRole('button', { name: 'Save' })).toBeEnabled()
  await reopenedPicker.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Change cover' }).first().click()
  const editDialog = page.getByRole('dialog', { name: 'Change cover' })
  await expect(editDialog.locator('.local-cover-picker img')).toBeVisible()
  const dropPng = await page.screenshot({ type: 'png' })
  await editDialog.locator('.local-cover-field').evaluate((element, data) => {
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'replacement.png', { type: 'image/png' }))
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, dropPng.toString('base64'))
  await expect(editDialog.getByRole('button', { name: 'Save' })).toBeEnabled()
  await editDialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => {
    const latest = await getItem(); return latest.ok() ? ((await latest.json()) as { item: { coverImage: string | null } }).item.coverImage : null
  }).not.toBe(firstCoverUrl)
  detail = await getItem(); body = await detail.json() as { item: { title: string; coverImage: string | null } }
  const replacementUrl = body.item.coverImage!
  expect(replacementUrl).not.toBe(firstCoverUrl)
  expect((await request.get(replacementUrl)).headers()['content-type']).toContain('image/webp')

  await page.getByRole('button', { name: 'Change cover' }).first().click()
  const removeDialog = page.getByRole('dialog', { name: 'Change cover' })
  await removeDialog.getByRole('button', { name: 'Remove cover' }).click()
  await removeDialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => {
    const latest = await getItem(); return latest.ok() ? ((await latest.json()) as { item: { coverImage: string | null } }).item.coverImage : 'missing'
  }).toBeNull()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/movies')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Type to search, add, or jump…').fill('+')
  await page.getByRole('tab', { name: 'Manual entry' }).click()
  const phoneDialog = page.locator('.cmd-dialog-box')
  await expect(phoneDialog.getByPlaceholder('Type to search, add, or jump…')).toHaveCount(0)
  await expect(phoneDialog.getByRole('button', { name: 'Close Add dialog' })).toBeVisible()
  await page.screenshot({ path: path.join(evidenceDir, 'manual-add-phone-390x844.png') })
  await phoneDialog.getByRole('button', { name: 'Add to library' }).scrollIntoViewIfNeeded()
  await expect(phoneDialog.getByRole('button', { name: 'Add to library' })).toBeInViewport()
  await expect(phoneDialog.getByRole('button', { name: 'Close Add dialog' })).toBeVisible()
  await phoneDialog.getByRole('button', { name: 'Close Add dialog' }).click()

  expect(providerRequests).toEqual([])
  expect((await request.get(`/api/libraries/demo/items/${itemId}`)).status()).toBe(404)
})
