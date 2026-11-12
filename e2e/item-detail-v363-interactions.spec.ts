import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidence = process.env.SAGA_E2E_CAPTURE_DIR

test('notes autosave, retry the latest draft, and stay with their item while tracking changes', async ({ page, request }) => {
  const ids: string[] = []
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  let intercepted = false
  let fail = false
  const notesRequests: string[] = []
  const readbacks: unknown[] = []
  try {
    for (const title of ['V363 note A', 'V363 note B']) {
      const created = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title, status: 'watchlist', notes: title.endsWith('B') ? 'B only' : '' } })
      expect(created.status()).toBe(201)
      ids.push((await created.json()).item.id)
    }
    const [a, b] = ids
    const endpoint = `/api/libraries/demo/items/${a}`
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.goto(`/movies/${a}`)
    const note = page.getByRole('textbox', { name: 'Personal note' })
    const markdown = '# A thought\n\nA **bold** idea and [link](https://example.com).'
    await note.fill(markdown)
    await expect.poll(async () => (await (await request.get(endpoint)).json()).item.notes).toBe(markdown)
    await page.reload()
    await expect(note).toHaveValue(markdown)
    await page.route(`**${endpoint}`, async route => {
      if (route.request().method() === 'PATCH' && 'notes' in route.request().postDataJSON()) {
        notesRequests.push(route.request().postDataJSON().notes)
        if (!intercepted) { intercepted = true; await gate }
        if (fail) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"injected failure"}' })
      }
      await route.continue()
    })
    await note.fill('Pending first draft')
    await expect.poll(() => intercepted).toBe(true)
    await note.fill('Latest **draft**')
    await page.getByRole('button', { name: 'Set rating to 7 or 8' }).click({ position: { x: 5, y: 7 } })
    await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
    await page.getByRole('button', { name: 'Active', exact: true }).click()
    await page.getByRole('combobox', { name: 'Would watch again?' }).selectOption('yes')
    await expect.poll(async () => (await (await request.get(endpoint)).json()).item).toMatchObject({ rating: 7, status: 'in_progress', revisit: 1 })
    fail = true
    release()
    await expect(page.getByRole('alert')).toContainText('Could not save note')
    expect(notesRequests).toEqual(['Pending first draft', 'Pending first draft'])
    await expect(note).toHaveValue('Latest **draft**')
    await page.getByRole('button', { name: /^Back(?: to gallery)?$/ }).click()
    await page.getByRole('button', { name: /V363 note B/ }).click()
    await expect(note).toHaveValue('B only')
    await page.getByRole('button', { name: /^Back(?: to gallery)?$/ }).click()
    await page.getByRole('button', { name: /V363 note A/ }).click()
    await expect(note).toHaveValue('Latest **draft**')
    await expect(page.getByRole('alert')).toContainText('Could not save note')
    fail = false
    if (evidence) {
      await mkdir(evidence, { recursive: true })
      await page.screenshot({ path: path.join(evidence, 'retry-pointer-desktop.png'), animations: 'disabled' })
    }
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect.poll(async () => (await (await request.get(endpoint)).json()).item.notes).toBe('Latest **draft**')
    expect(notesRequests).toEqual(['Pending first draft', 'Pending first draft', 'Latest **draft**'])
    await page.reload()
    await expect(note).toHaveValue('Latest **draft**')
    readbacks.push(await (await request.get(endpoint)).json(), await (await request.get(`/api/libraries/demo/items/${b}`)).json())
    if (evidence) { await mkdir(evidence, { recursive: true }); await writeFile(path.join(evidence, 'note-readbacks.json'), JSON.stringify(readbacks, null, 2)) }
  } finally {
    release()
    for (const id of ids) expect((await request.delete(`/api/libraries/demo/items/${id}`)).status(), `cleanup ${id}`).toBe(200)
  }
})

test('drawer decisions, keyboard focus and removal failure then success', async ({ page, request }) => {
  let id = ''
  let removed = false
  try {
    const created = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title: 'V363 drawer fixture', notes: 'Owned note' } })
    expect(created.status()).toBe(201)
    id = (await created.json()).item.id
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto(`/movies/${id}`)
    const opener = page.getByRole('button', { name: 'Edit details' })
    await opener.click()
    const drawer = page.getByRole('dialog', { name: 'Edit details' })
    await expect(drawer.getByRole('button', { name: 'Other details' })).toHaveAttribute('aria-expanded', 'false')
    await drawer.getByLabel('Title', { exact: true }).fill('Unsaved title')
    await page.keyboard.press('Escape')
    await expect(drawer.getByText('Discard unsaved metadata changes?', { exact: false })).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Keep editing' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(drawer.getByRole('button', { name: 'Discard changes' })).toBeFocused()
    await drawer.getByRole('button', { name: 'Keep editing' }).click()
    await drawer.getByRole('button', { name: 'Cancel', exact: true }).click()
    await drawer.getByRole('button', { name: 'Discard changes' }).click()
    await expect(opener).toBeFocused()
    expect((await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.title).toBe('V363 drawer fixture')
    await opener.click()
    await drawer.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(drawer.getByRole('button', { name: 'Cancel' })).toBeFocused()
    const footer = drawer.locator('.saga-drawer-footer')
    await expect(footer.getByText(/notes, tracking and history/)).toBeVisible()
    const geometry = await footer.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, right: r.right, y: r.y, bottom: r.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth } })
    expect(geometry.x).toBeGreaterThanOrEqual(0)
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth)
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportHeight)
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth)
    if (evidence) { await mkdir(evidence, { recursive: true }); await page.screenshot({ path: path.join(evidence, 'drawer-remove-320.png'), animations: 'disabled' }); await writeFile(path.join(evidence, 'drawer-geometry.json'), JSON.stringify(geometry, null, 2)) }
    await page.keyboard.press('Escape')
    await expect(drawer.getByRole('button', { name: 'Remove', exact: true })).toBeFocused()
    await drawer.getByRole('button', { name: 'Remove', exact: true }).click()
    await drawer.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(drawer.getByRole('button', { name: 'Remove', exact: true })).toBeFocused()
    await page.route(`**/api/libraries/demo/items/${id}`, route => route.request().method() === 'DELETE' ? route.fulfill({ status: 503, body: 'injected removal failure' }) : route.continue())
    await drawer.getByRole('button', { name: 'Remove', exact: true }).click()
    await drawer.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(drawer.getByRole('alert')).toContainText('Could not remove item')
    expect((await request.get(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
    await page.unroute(`**/api/libraries/demo/items/${id}`)
    await drawer.getByRole('button', { name: 'Retry remove' }).click()
    await expect.poll(async () => (await request.get(`/api/libraries/demo/items/${id}`)).status()).toBe(404)
    removed = true
  } finally {
    if (id && !removed) expect((await request.delete(`/api/libraries/demo/items/${id}`)).status(), `cleanup ${id}`).toBe(200)
  }
})
