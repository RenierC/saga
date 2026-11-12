import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/local-cover-acceptance')
const title = `Local Cover Acceptance ${Date.now()}`
let ownedItemId: string | null = null
let creationReadback: Promise<void> | null = null

test.afterEach(async ({ request }) => {
  await creationReadback
  if (!ownedItemId) return
  const response = await request.delete(`/api/libraries/personal/items/${ownedItemId}`)
  expect(response.status(), await response.text()).toBe(200)
  ownedItemId = null
  creationReadback = null
})

test('manual Add browse/drop, create, reload, replace, and remove local cover', async ({ page, request }) => {
  page.on('response', response => {
    if (response.request().method() !== 'POST' || !response.url().endsWith('/api/libraries/personal/items') || response.status() !== 201) return
    creationReadback = response.json().then(body => { if (body.item?.title === title) ownedItemId = body.item.id })
  })
  const captureLayout = async (name: string) => {
    const layout = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('.cmd-dialog-box')!
      const scrollCandidate = [dialog, ...dialog.querySelectorAll<HTMLElement>('*')].find(element => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight) ?? dialog.firstElementChild as HTMLElement
      const submit = dialog.querySelector<HTMLElement>('.add-submit')!
      const close = dialog.querySelector<HTMLElement>('.manual-back')!
      const footer = dialog.querySelector<HTMLElement>('.cmd-dialog-footer')!
      const rect = (element: Element) => { const { x, y, width, height, bottom } = element.getBoundingClientRect(); return { x, y, width, height, bottom } }
      return {
        viewport: { width: innerWidth, height: innerHeight },
        dialog: { rect: rect(dialog), maxHeight: getComputedStyle(dialog).maxHeight, overflowY: getComputedStyle(dialog).overflowY },
        scroller: { className: scrollCandidate.className, rect: rect(scrollCandidate), minHeight: getComputedStyle(scrollCandidate).minHeight, overflowY: getComputedStyle(scrollCandidate).overflowY, clientHeight: scrollCandidate.clientHeight, scrollHeight: scrollCandidate.scrollHeight, scrollTop: scrollCandidate.scrollTop },
        submit: rect(submit), close: rect(close), footer: rect(footer),
      }
    })
    console.log(`${name} layout ${JSON.stringify(layout)}`)
    await writeFile(path.join(evidenceDir, `${name}.json`), `${JSON.stringify({ name, ...layout }, null, 2)}\n`)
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
  await page.keyboard.press('+')
  const dialog = page.locator('.cmd-dialog-box')
  const search = page.locator('.cmd-input')
  await expect(page.getByRole('radiogroup', { name: 'Choose one category' }).getByRole('radio')).toHaveCount(5)
  await expect(page.getByRole('button', { name: 'Add manually' })).toBeVisible()
  await expect(page.locator('.cmd-input')).toHaveCount(1)
  await page.screenshot({ path: path.join(evidenceDir, 'add-search-desktop-1440x1000.png') })
  await page.setViewportSize({ width: 1280, height: 577 })
  await page.getByRole('button', { name: 'Add manually' }).click()
  await expect(dialog.locator('.cmd-input')).toHaveCount(0)
  const category = dialog.getByRole('radiogroup', { name: 'Category' })
  await expect(category.getByRole('radio')).toHaveCount(5)
  await category.getByRole('radio', { name: 'Movies' }).click()
  await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
  const assertManualLayout = async (name: string, minTitleWidth: number) => {
    const metrics = await dialog.evaluate(root => {
      const rect = (selector: string) => { const element = root.querySelector<HTMLElement>(selector); if (!element) return null; const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return { x, y, width, height, right, bottom } }
      const categories = rect('.category-chips-manual')!
      const fields = rect('.manual-form-layout > .manual-form-fields')!
      const cover = rect('.manual-form-layout > .local-cover-field')!
      const titleField = rect('.manual-form-fields .add-field input')!
      return { viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth }, categories, fields, cover, titleField }
    })
    expect(metrics.titleField.width, `${name}: readable title input`).toBeGreaterThanOrEqual(minTitleWidth)
    expect(metrics.categories.bottom, `${name}: categories above form`).toBeLessThanOrEqual(metrics.fields.y + 1)
    expect(metrics.viewport.documentWidth, `${name}: no horizontal overflow`).toBe(metrics.viewport.width)
    if (metrics.viewport.width > 600) {
      expect(metrics.fields.right, `${name}: field column ends before cover`).toBeLessThanOrEqual(metrics.cover.x)
      expect(metrics.cover.width).toBeGreaterThanOrEqual(150)
    }
    console.log(`${name} geometry ${JSON.stringify(metrics)}`)
    return metrics
  }
  await assertManualLayout('manual-desktop-1440x1000', 200)
  await page.screenshot({ path: path.join(evidenceDir, 'add-manual-desktop-1440x1000.png') })
  await page.setViewportSize({ width: 700, height: 800 })
  await expect(dialog.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible()
  await assertManualLayout('manual-intermediate-700x800', 140)
  await page.screenshot({ path: path.join(evidenceDir, 'manual-intermediate-700x800.png') })
  await page.setViewportSize({ width: 1280, height: 577 })
  await page.evaluate(async () => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))))
  await dialog.locator('.add-submit').scrollIntoViewIfNeeded()
  const settledManualScroll = await dialog.evaluate(async root => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
    const panel = root.querySelector<HTMLElement>('.manual-form-panel')!
    const submit = root.querySelector<HTMLElement>('.add-submit')!
    const footer = root.querySelector<HTMLElement>('.cmd-dialog-footer')!
    const sample = () => {
      const s = submit.getBoundingClientRect(), f = footer.getBoundingClientRect(), p = panel.getBoundingClientRect()
      return { scrollTop: panel.scrollTop, panel: { top: p.top, bottom: p.bottom }, submit: { top: s.top, bottom: s.bottom }, footer: { top: f.top, bottom: f.bottom }, submitFooterGap: f.top - s.bottom }
    }
    const samples: ReturnType<typeof sample>[] = []
    let stableFrames = 0
    let previous = ''
    for (let frame = 0; frame < 120 && stableFrames < 3; frame += 1) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const current = sample()
      samples.push(current)
      const signature = JSON.stringify(current)
      stableFrames = signature === previous ? stableFrames + 1 : 0
      previous = signature
    }
    return { samples, stableFrames, final: samples[samples.length - 1] }
  })
  await writeFile(path.join(evidenceDir, 'manual-1280x577-scroll-settlement.json'), `${JSON.stringify(settledManualScroll, null, 2)}\n`)
  expect(settledManualScroll.stableFrames, 'Manual scroll and submit/footer geometry settle across three consecutive animation frames').toBeGreaterThanOrEqual(3)
  const shortLayout = await captureLayout('manual-1280x577')
  await page.screenshot({ path: path.join(evidenceDir, 'manual-add-desktop-1280x577.png') })
  expect(shortLayout.dialog.rect.bottom).toBeLessThanOrEqual(577)
  expect(shortLayout.submit.y).toBeGreaterThanOrEqual(0)
  expect(shortLayout.submit.bottom).toBeLessThanOrEqual(577)
  expect(shortLayout.close.y).toBeGreaterThanOrEqual(0)
  expect(shortLayout.close.bottom).toBeLessThanOrEqual(577)
  expect(shortLayout.footer.y - shortLayout.submit.bottom).toBeGreaterThanOrEqual(16)
  await expect(dialog.getByRole('button', { name: 'Add to library' })).toBeInViewport()
  await expect(dialog.getByRole('button', { name: /Back to quick add/ })).toBeVisible()
  const browse = dialog.getByRole('button', { name: 'Choose an image' })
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
  const replaceControl = coverControls.items.find(item => item.text === 'Replace image')!
  const removeControl = coverControls.items.find(item => item.text === 'Remove cover')!
  const replaceRect = replaceControl.rect
  const removeRect = removeControl.rect
  expect(coverControls.flexDirection).toBe('column')
  expect(replaceControl.rect.width).toBeGreaterThan(0)
  expect(removeControl.rect.width).toBeGreaterThan(0)
  expect(removeControl.style.textDecorationLine).toContain('underline')
  expect(removeRect.y).toBeGreaterThan(replaceRect.bottom)
  console.log(`selected-cover controls ${JSON.stringify(coverControls)}`)
  await page.screenshot({ path: path.join(evidenceDir, 'manual-cover-selected-stacked-controls-1280x577.png') })
  await dialog.getByRole('button', { name: 'Add to library' }).click()
  await expect(page).toHaveURL(/\/movies\/[A-Za-z0-9_-]+$/)
  const itemId = page.url().split('/').pop()!
  ownedItemId = itemId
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

  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
  const pendingPicker = page.getByRole('dialog', { name: 'Change cover' })
  await expect(pendingPicker.getByRole('button', { name: 'Browse image' })).toBeVisible()
  await page.screenshot({ path: path.join(evidenceDir, 'art-picker-default-compact-controls-desktop.png') })
  await page.evaluate(() => { (window as unknown as Window & { __coverDecodeGate: { enabled: boolean } }).__coverDecodeGate.enabled = true })
  const pendingChooser = page.waitForEvent('filechooser')
  await pendingPicker.getByRole('button', { name: 'Browse image' }).click()
  await (await pendingChooser).setFiles({ name: 'deferred-cover.png', mimeType: 'image/png', buffer: await page.screenshot({ type: 'png' }) })
  await expect(pendingPicker.getByRole('status')).toHaveText('Optimizing cover…')
  await expect.poll(() => page.evaluate(() => (window as unknown as Window & { __coverDecodeGate: { pending: Array<() => void> } }).__coverDecodeGate.pending.length)).toBe(1)
  await pendingPicker.getByRole('button', { name: 'Close' }).click()
  await expect(pendingPicker).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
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

  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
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

  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
  const removeDialog = page.getByRole('dialog', { name: 'Change cover' })
  await removeDialog.getByRole('button', { name: 'Remove cover' }).click()
  await removeDialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => {
    const latest = await getItem(); return latest.ok() ? ((await latest.json()) as { item: { coverImage: string | null } }).item.coverImage : 'missing'
  }).toBeNull()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/movies')
  await page.keyboard.press('+')
  await page.getByRole('button', { name: 'Add manually' }).click()
  const phoneDialog = page.locator('.cmd-dialog-box')
  await expect(phoneDialog.locator('.cmd-input')).toHaveCount(0)
  await expect(phoneDialog.getByRole('button', { name: /Back to quick add/ })).toBeVisible()
  const manualChips = phoneDialog.locator('.category-chips-manual button')
  const chipGeometry = await manualChips.evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect()
    return { label: element.textContent?.trim(), y: rect.y, height: rect.height }
  }))
  expect(chipGeometry).toHaveLength(5)
  expect(chipGeometry.every(chip => chip.height >= 44)).toBe(true)
  expect([...new Set(chipGeometry.map(chip => Math.round(chip.y)))].map(y => chipGeometry.filter(chip => Math.round(chip.y) === y).length)).toEqual([3, 2])
  await page.screenshot({ path: path.join(evidenceDir, 'manual-add-phone-390x844.png') })
  await writeFile(path.join(evidenceDir, 'manual-add-phone-390x844.json'), `${JSON.stringify({ viewport: { width: 390, height: 844 }, screenshot: path.join(evidenceDir, 'manual-add-phone-390x844.png'), categoryChips: chipGeometry, rowCounts: [3, 2] }, null, 2)}\n`)
  await phoneDialog.getByRole('button', { name: 'Add to library' }).scrollIntoViewIfNeeded()
  await expect(phoneDialog.getByRole('button', { name: 'Add to library' })).toBeInViewport()
  await expect(phoneDialog.getByRole('button', { name: /Back to quick add/ })).toBeVisible()
  await phoneDialog.getByRole('button', { name: 'Back to quick add' }).click()
  await expect(phoneDialog.locator('.cmd-input')).toBeVisible()

  expect(providerRequests).toEqual([])
  expect((await request.get(`/api/libraries/demo/items/${itemId}`)).status()).toBe(404)
})
