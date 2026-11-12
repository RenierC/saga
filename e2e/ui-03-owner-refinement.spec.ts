import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const captureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/item-detail-v363/e2e-migration-a/owner')
const title = 'The Lantern Archive · Owner review'
const notes = 'The marginalia format is working well; taking this slowly.\n\nThe second section has a few passages I want to revisit after the next reading session.'
const synopsis = 'A fictional archivist catalogs memories that only appear at dusk. Each entry changes as the city lights come on, drawing Nera toward a quiet mystery in the old stacks.'
const landscapeTitle = 'The Blue Hour · Landscape art proof'
const landscapeUrl = 'https://owner-feedback.invalid/blue-hour.svg'
const ownedIds: string[] = []

test.afterEach(async ({ request }, testInfo) => {
  testInfo.setTimeout(30_000)
  const cleanup: Array<{ id: string; status?: number; error?: string }> = []
  for (const id of ownedIds.splice(0)) {
    try {
      const deleted = await request.delete(`/api/libraries/demo/items/${id}`)
      cleanup.push({ id, status: deleted.status(), ...(deleted.status() === 200 ? {} : { error: await deleted.text() }) })
    } catch (error) { cleanup.push({ id, error: error instanceof Error ? error.message : String(error) }) }
  }
  await mkdir(captureDir, { recursive: true })
  await writeFile(path.join(captureDir, 'owner-refinement-cleanup.json'), `${JSON.stringify(cleanup, null, 2)}\n`)
  expect(cleanup.filter(entry => entry.status !== 200), 'failed to delete every owner-refinement fixture').toEqual([])
})

test('UI-03 owner refinement: matched captures and focused interaction proof', async ({ page, request }) => {
  test.slow()
  const consoleErrors: Array<{ text: string; location: string }> = []
  const deliberateFailures: Array<{ endpoint: string; status: number; location: string }> = []
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push({ text: message.text(), location: message.location().url }) })
  page.on('pageerror', error => consoleErrors.push({ text: error.message, location: 'pageerror' }))
  await page.route(landscapeUrl, route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#18344a"/><path d="M0 290 160 120l110 120 100-150 270 200v70H0Z" fill="#d19c68"/><circle cx="480" cy="92" r="42" fill="#e8d7a6"/></svg>' }))

  const create = async (payload: Record<string, unknown>) => {
    const response = await request.post('/api/libraries/demo/items', { data: payload })
    expect(response.status(), await response.text()).toBe(201)
    const id = ((await response.json()) as { item: { id: string } }).item.id
    ownedIds.push(id)
    return id
  }
  const captureLayout = async () => page.evaluate(() => {
    const rect = (element: Element) => { const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return { x, y, width, height, right, bottom } }
    const coverButton = document.querySelector<HTMLElement>('.cmd-detail-cover')!
    const image = coverButton.querySelector('img') as HTMLImageElement | null
    const note = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Personal note"]')!
    const noteStyle = getComputedStyle(note)
    const labels = [...document.querySelectorAll<HTMLElement>('.cmd-detail-tracking .cmd-detail-field-label, .cmd-detail-tracking .cmd-detail-section-label, .cmd-detail-reference h2, .cmd-detail-reference h3, .detail-notes textarea, .cmd-detail-history')].map(element => {
      const style = getComputedStyle(element)
      return { text: element.textContent?.trim(), fontSize: style.fontSize, fontWeight: style.fontWeight, textTransform: style.textTransform, rect: rect(element) }
    })
    return {
      route: location.pathname,
      viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
      scroll: { x: scrollX, y: scrollY, documentWidth: document.documentElement.scrollWidth, documentHeight: document.documentElement.scrollHeight },
      cover: image ? { src: image.currentSrc, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, fit: getComputedStyle(image).objectFit, rect: rect(coverButton) } : null,
      coverAction: document.querySelector('.cmd-detail-cover-action') !== null,
      title: rect(document.querySelector('.cmd-detail-title')!),
      notes: { text: note.value, background: noteStyle.backgroundColor, color: noteStyle.color, borderColor: noteStyle.borderColor, borderStyle: noteStyle.borderStyle, overflowY: noteStyle.overflowY, scrollHeight: note.scrollHeight, clientHeight: note.clientHeight, rect: rect(note) },
      labels,
      visibleText: document.body.innerText.slice(0, 2500),
    }
  })

    await mkdir(captureDir, { recursive: true })
    const mainId = await create({ category: 'books', title, year: 2017, status: 'in_progress', rating: 8, notes, coverImage: '/demo-covers/lantern-archive.svg' })
    const details = await request.post(`/api/libraries/demo/items/${mainId}/book-details`, {
      data: { author: 'Nera Vale (fictional)', totalPages: 288, publisher: 'Blue Stair Press (fictional)', publishedYear: 2017, description: synopsis },
    })
    expect([200, 201]).toContain(details.status())
    const progress = await request.post(`/api/libraries/demo/items/${mainId}/book-progress`, {
      data: { currentPage: 72, totalPages: 288, currentChapter: 5, totalChapters: 20 },
    })
    expect([200, 201]).toContain(progress.status())

    const landscapeId = await create({ category: 'games', title: landscapeTitle, status: 'in_progress', coverImage: landscapeUrl })
    const longId = await create({ category: 'books', title: 'An Incredibly Long Fictional Title That Must Wrap Without Colliding With Its Cover', coverImage: '/demo-covers/lantern-archive.svg' })
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    const captures: Array<Record<string, unknown>> = []
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`/books/${mainId}`)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      await expect(page.locator('.cmd-detail-reference')).not.toHaveAttribute('open', '')
      await page.getByText('About', { exact: true }).click()
      await expect(page.getByText(synopsis, { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Edit current page, 72 of 288' })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(notes)
      await expect(page.getByRole('button', { name: `View full-size cover for ${title}` })).toBeVisible()
      await page.evaluate(async () => Promise.all([...document.images].map(image => image.decode().catch(() => undefined))))
      const layout = await captureLayout()
      expect(layout.scroll.documentWidth).toBe(viewport.width)
      expect(layout.cover?.fit).toBe('cover')
      expect(layout.cover!.naturalWidth).toBeGreaterThan(0)
      expect(layout.cover!.naturalHeight).toBeGreaterThan(layout.cover!.naturalWidth)
      expect(layout.cover!.naturalWidth / layout.cover!.naturalHeight).toBeCloseTo(360 / 520, 2)
      expect(layout.cover!.rect.width / layout.cover!.rect.height).toBeCloseTo(2 / 3, 2)
      expect(layout.notes.overflowY).toBe('hidden')
      expect(layout.notes.scrollHeight).toBeLessThanOrEqual(layout.notes.clientHeight + 1)
      expect(layout.notes.borderColor).not.toBe('rgba(0, 0, 0, 0)')
      expect(layout.notes.background).not.toBe('rgba(0, 0, 0, 0)')
      expect(layout.visibleText).not.toContain('Change cover\n')
      expect(layout.coverAction).toBe(false)
      expect(layout.visibleText).not.toContain('Change artwork')
      const screenshot = path.join(captureDir, `book-resting-${viewport.width}.png`)
      await page.screenshot({ path: screenshot, animations: 'disabled' })
      captures.push({ screenshot, ...layout })
    }

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/books/${mainId}`)
    const coverButton = page.getByRole('button', { name: `View full-size cover for ${title}` })
    await coverButton.hover()
    await expect(page.locator('.cmd-detail-cover-enlarge-cue')).toHaveCSS('opacity', '1')
    const hoverCue = path.join(captureDir, 'cover-enlarge-hover-desktop.png')
    await page.screenshot({ path: hoverCue, animations: 'disabled' })
    await coverButton.focus()
    await expect(page.locator('.cmd-detail-cover-enlarge-cue')).toHaveCSS('opacity', '1')
    const focusCue = path.join(captureDir, 'cover-enlarge-focus-desktop.png')
    await page.screenshot({ path: focusCue, animations: 'disabled' })

    const lightboxProof: Array<Record<string, unknown>> = []
    const openLightbox = async (route: string, imageName: string, filename: string, viewport: { width: number; height: number }) => {
      await page.setViewportSize(viewport)
      await page.goto(route)
      const opener = page.getByRole('button', { name: new RegExp(`View full-size cover for`) })
      const coverBounds = await opener.boundingBox()
      expect(coverBounds).not.toBeNull()
      await opener.click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      const image = dialog.getByRole('img', { name: imageName })
      await expect(image).toBeVisible()
      await image.evaluate(node => (node as HTMLImageElement).decode())
      const geometry = await page.evaluate(() => {
        const surface = document.querySelector<HTMLElement>('.art-lightbox-content')!
        const stage = document.querySelector<HTMLElement>('.art-lightbox-stage')!
        const image = document.querySelector<HTMLImageElement>('.art-lightbox-image')!
        const rect = (element: Element) => { const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return { x, y, width, height, right, bottom } }
        const stageStyle = getComputedStyle(stage)
        const padding = { top: parseFloat(stageStyle.paddingTop), right: parseFloat(stageStyle.paddingRight), bottom: parseFloat(stageStyle.paddingBottom), left: parseFloat(stageStyle.paddingLeft) }
        return { viewport: { width: innerWidth, height: innerHeight }, backdropCount: document.querySelectorAll('[data-slot="dialog-overlay"]').length, surface: rect(surface), stage: rect(stage), padding, image: { ...rect(image), naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, objectFit: getComputedStyle(image).objectFit } }
      })
      expect(geometry.backdropCount).toBe(1)
      expect(geometry.surface.x).toBe(0)
      expect(geometry.surface.y).toBe(0)
      expect(geometry.surface.width).toBe(viewport.width)
      expect(geometry.surface.height).toBe(viewport.height)
      expect(geometry.stage.x).toBeCloseTo(0, 0)
      expect(geometry.stage.y).toBeCloseTo(0, 0)
      expect(geometry.stage.width).toBeCloseTo(viewport.width, 0)
      expect(geometry.stage.height).toBeCloseTo(viewport.height, 0)
      expect(geometry.image.objectFit).toBe('contain')
      expect(geometry.image.x).toBeGreaterThanOrEqual(geometry.padding.left - 0.5)
      expect(geometry.image.y).toBeGreaterThanOrEqual(geometry.padding.top - 0.5)
      expect(geometry.image.right).toBeLessThanOrEqual(viewport.width - geometry.padding.right + 0.5)
      expect(geometry.image.bottom).toBeLessThanOrEqual(viewport.height - geometry.padding.bottom + 0.5)
      expect(geometry.image.x + geometry.image.width / 2).toBeCloseTo(viewport.width / 2, 0)
      expect(geometry.image.y + geometry.image.height / 2).toBeCloseTo(viewport.height / 2, 0)
      expect(geometry.image.width).toBeGreaterThan(coverBounds!.width)
      const screenshot = path.join(captureDir, filename)
      await page.screenshot({ path: screenshot, animations: 'disabled' })
      lightboxProof.push({ screenshot, imageName, ...geometry })
      if (filename.includes('landscape-mobile')) await page.getByRole('button', { name: 'Close lightbox' }).click()
      else await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      if (route.includes(String(landscapeId))) await expect(page.getByRole('button', { name: `View full-size cover for ${landscapeTitle}` })).toBeFocused()
      else await expect(page.getByRole('button', { name: `View full-size cover for ${title}` })).toBeFocused()
      if (filename.includes('mobile')) {
        await page.getByRole('button', { name: new RegExp(`View full-size cover for`) }).click()
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.locator('.art-lightbox-stage').click({ position: { x: 6, y: 6 } })
        await expect(page.getByRole('dialog')).toBeHidden()
      }
    }
    await openLightbox(`/books/${mainId}`, title, 'lightbox-portrait-desktop.png', { width: 1440, height: 1000 })
    await openLightbox(`/games/${landscapeId}`, landscapeTitle, 'lightbox-landscape-desktop.png', { width: 1440, height: 1000 })
    await openLightbox(`/books/${mainId}`, title, 'lightbox-portrait-mobile.png', { width: 390, height: 844 })
    await openLightbox(`/games/${landscapeId}`, landscapeTitle, 'lightbox-landscape-mobile.png', { width: 390, height: 844 })
    await openLightbox(`/books/${mainId}`, title, 'lightbox-portrait-700.png', { width: 700, height: 800 })
    await openLightbox(`/games/${landscapeId}`, landscapeTitle, 'lightbox-landscape-700.png', { width: 700, height: 800 })

    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`/books/${mainId}`)
    await page.getByRole('button', { name: 'Edit details' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /change artwork/i }).click()
    const picker = page.getByRole('dialog', { name: 'Change cover' })
    await expect(picker.getByRole('button', { name: 'Browse image' })).toBeVisible()
    const pickerScreenshot = path.join(captureDir, 'art-picker-reachable-desktop.png')
    await page.screenshot({ path: pickerScreenshot, animations: 'disabled' })
    const fileChooser = page.waitForEvent('filechooser')
    await picker.getByRole('button', { name: 'Browse image' }).click()
    await (await fileChooser).setFiles({ name: 'owner-selected-cover.png', mimeType: 'image/png', buffer: await page.screenshot({ type: 'png' }) })
    await expect(picker.getByRole('img', { name: 'Cover preview' }).last()).toBeVisible()
    const selectedCoverPatch = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().includes(`/items/${mainId}`))
    await picker.getByRole('button', { name: 'Save' }).click()
    const coverResponse = await selectedCoverPatch
    expect(coverResponse.status()).toBe(200)
    expect((await coverResponse.request().postDataJSON())).toHaveProperty('localCover')
    await expect(picker).toBeHidden()
    const savedCover = ((await (await request.get(`/api/libraries/demo/items/${mainId}`)).json()) as { item: { coverImage: string } }).item.coverImage
    expect(savedCover).toContain(`/items/${mainId}/cover`)
    await page.reload()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect.poll(() => page.getByRole('button', { name: `View full-size cover for ${title}` }).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth > 0)).toBe(true)

    const notePatchBodies: unknown[] = []
    page.on('request', outgoing => {
      if (outgoing.method() === 'PATCH' && outgoing.url().includes(`/items/${mainId}`)) {
        try { notePatchBodies.push(outgoing.postDataJSON()) } catch { /* request body is absent */ }
      }
    })
    const changedNotes = `${notes}\n\nSaved by leaving the complete editor.`
    await page.getByRole('textbox', { name: 'Personal note' }).fill(changedNotes)
    const history = page.getByRole('button', { name: '+ Log read' })
    await history.click()
    await expect.poll(async () => ((await (await request.get(`/api/libraries/demo/items/${mainId}`)).json()) as { item: { notes: string } }).item.notes).toBe(changedNotes)
    await expect(history).toBeFocused()
    expect(notePatchBodies).toContainEqual({ notes: changedNotes })
    expect((notePatchBodies.find(body => (body as { notes?: string }).notes === changedNotes) as Record<string, unknown>)).not.toHaveProperty('rating')
    await page.reload()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(changedNotes)
    const savedNoteCapture = path.join(captureDir, 'notes-saved-resting-desktop.png')
    await page.screenshot({ path: savedNoteCapture, animations: 'disabled' })

    let failureRouteMatched = false
    const failureRoute = async (route: import('@playwright/test').Route) => {
      const requestUrl = new URL(route.request().url())
      if (route.request().method() === 'PATCH' && requestUrl.pathname.endsWith(`/items/${mainId}`)) {
        failureRouteMatched = true
        deliberateFailures.push({ endpoint: requestUrl.pathname, status: 503, location: 'focused note-save retry injection' })
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'deliberate focused note-save failure' }) })
      } else await route.continue()
    }
    await page.route('**/api/libraries/demo/items/**', failureRoute)
    const retryNotes = `${changedNotes}\n\nRecovered after a temporary save failure.`
    await page.getByRole('textbox', { name: 'Personal note' }).fill(retryNotes)
    await expect(page.getByRole('alert')).toContainText('Could not save note')
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(retryNotes)
    await page.unroute('**/api/libraries/demo/items/**', failureRoute)
    const retryPatch = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().includes(`/items/${mainId}`))
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    expect((await retryPatch).status()).toBe(200)
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${mainId}`)).json()).item.notes).toBe(retryNotes)
    await page.reload()
    await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue(retryNotes)

    const narrowGeometry: Array<Record<string, unknown>> = []
    for (const viewport of [{ width: 320, height: 700 }, { width: 700, height: 800 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`/books/${longId}`)
      await expect(page.getByRole('heading', { name: /An Incredibly Long Fictional Title/ })).toBeVisible()
      const measured = await page.evaluate(() => {
        const cover = document.querySelector<HTMLElement>('.cmd-detail-cover-column')!
        const title = document.querySelector<HTMLElement>('.cmd-detail-title')!
        return { viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.scrollWidth }, cover: (() => { const { x, y, width, height, right, bottom } = cover.getBoundingClientRect(); return { x, y, width, height, right, bottom } })(), title: (() => { const { x, y, width, height, right, bottom } = title.getBoundingClientRect(); return { x, y, width, height, right, bottom } })() }
      })
      expect(measured.viewport.documentWidth).toBe(viewport.width)
      expect(measured.cover.right).toBeLessThanOrEqual(measured.title.x)
      expect(measured.title.right).toBeLessThanOrEqual(viewport.width)
      narrowGeometry.push(measured)
      const screenshot = path.join(captureDir, `long-title-layout-${viewport.width}.png`)
      await page.screenshot({ path: screenshot, animations: 'disabled' })
      narrowGeometry[narrowGeometry.length - 1].screenshot = screenshot
    }

    const mainRecord = await request.get(`/api/libraries/demo/items/${mainId}`)
    expect(mainRecord.status()).toBe(200)
    expect(await mainRecord.json()).toMatchObject({ item: { title, year: 2017, status: 'in_progress', rating: 8, notes: retryNotes }, details: { currentPage: 72, totalPages: 288, currentChapter: 5, totalChapters: 20, description: synopsis } })
    await mkdir(captureDir, { recursive: true })
    const classifiedConsoleErrors = consoleErrors.filter(error => !(error.text.includes('status of 503') && deliberateFailures.some(failure => error.location.includes(failure.endpoint))))
    await writeFile(path.join(captureDir, 'evidence.json'), `${JSON.stringify({ fixture: { category: 'books', title, year: 2017, status: 'in_progress', rating: 8, originalNotes: notes, currentPage: 72, totalPages: 288, currentChapter: 5, totalChapters: 20, portraitCover: '/demo-covers/lantern-archive.svg', synopsis }, itemIds: { main: mainId, landscape: landscapeId, longTitle: longId }, matchedCaptures: captures, cueCaptures: { hoverCue, focusCue }, lightboxProof, pickerScreenshot, savedNoteCapture, notePatchBodies, deliberateFailures, failureRouteMatched, narrowGeometry, consoleErrors, classifiedConsoleErrors }, null, 2)}\n`)
    expect(failureRouteMatched).toBe(true)
    expect(deliberateFailures).toHaveLength(2)
    expect(deliberateFailures.every(failure => failure.endpoint === `/api/libraries/demo/items/${mainId}` && failure.status === 503 && failure.location === 'focused note-save retry injection')).toBe(true)
    expect(classifiedConsoleErrors).toEqual([])
})
