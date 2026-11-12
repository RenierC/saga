import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const dir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/ui-03-owner-feedback/notes-review-fix')
const title = 'Notes concurrency proof'

for (const outcome of ['success', 'failure'] as const) {
  test(`pending note ${outcome} survives a rating mutation`, async ({ page, request }) => {
    let id = ''
    let release = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    let matched = false
    let failures = 0
    const errors: { text: string; url: string }[] = []
    page.on('console', m => { if (m.type() === 'error') errors.push({ text: m.text(), url: m.location().url }) })
    page.on('pageerror', e => errors.push({ text: e.message, url: 'pageerror' }))
    try {
      const created = await request.post('/api/libraries/demo/items', { data: { title, category: 'books' } })
      expect(created.status()).toBe(201)
      id = (await created.json()).item.id
      if (outcome === 'failure') await page.setViewportSize({ width: 390, height: 844 })
      await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
      await page.goto(`/books/${id}`)
      await page.route(`**/api/libraries/demo/items/${id}`, async route => {
        const req = route.request()
        if (!matched && req.method() === 'PATCH' && 'notes' in req.postDataJSON()) {
          matched = true
          await gate
          if (outcome === 'failure') { failures++; await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"intentional notes failure"}' }) }
          else await route.continue()
        } else if (outcome === 'failure' && failures < 2 && req.method() === 'PATCH' && 'notes' in req.postDataJSON()) {
          failures++
          await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"intentional notes failure"}' })
        } else await route.continue()
      })

      const note = page.getByRole('textbox', { name: 'Personal note' })
      await note.fill('First private draft')
      await expect(page.getByTitle('Bold (wrap selection in **)')).toBeVisible()
      await page.getByRole('button', { name: 'Set rating to 7 or 8' }).click({ position: { x: 5, y: 7 } })
      await expect(page.getByTitle('Bold (wrap selection in **)')).toHaveCount(0)
      await expect.poll(() => matched).toBe(true)
      await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.rating).toBe(7)
      release()
      if (outcome === 'failure') {
        await expect(page.getByRole('alert')).toContainText('Could not save note')
        expect(failures).toBe(2)
        await expect(note).toHaveValue('First private draft')
        const retry = page.getByRole('button', { name: 'Retry', exact: true })
        await retry.focus()
        await expect(retry).toBeFocused()
        await expect(page.getByTitle('Bold (wrap selection in **)')).toHaveCount(0)
        await mkdir(dir, { recursive: true })
        await retry.scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(dir, 'retry-keyboard-mobile.png'), animations: 'disabled' })
        await page.keyboard.press('Enter')
      }
      await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('First private draft')
      await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item).toMatchObject({ notes: 'First private draft', rating: 7 })
      await page.reload()
      await expect(page.getByRole('textbox', { name: 'Personal note' })).toHaveValue('First private draft')
      await expect(page.getByText('7', { exact: true })).toBeVisible()
      if (outcome === 'success') {
        await page.getByRole('button', { name: 'Set rating to 7 or 8' }).click({ position: { x: 16, y: 7 } })
        await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.rating).toBe(8)
      }
      const unexpected = errors.filter(e => !(outcome === 'failure' && e.text.includes('status of 503') && new URL(e.url).pathname === `/api/libraries/demo/items/${id}`))
      expect(unexpected).toEqual([])
    } finally {
      release()
      if (id) { const deleted = await request.delete(`/api/libraries/demo/items/${id}`); expect(deleted.status()).toBe(200) }
    }
  })
}

test('delayed autosave preserves later external focus', async ({ page, request }) => {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(`${m.location().url}: ${m.text()}`) })
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  let id = ''
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  let matched = false
  try {
    const created = await request.post('/api/libraries/demo/items', { data: { title, category: 'books' } })
    expect(created.status()).toBe(201)
    id = (await created.json()).item.id
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.goto(`/books/${id}`)
    await page.route(`**/api/libraries/demo/items/${id}`, async route => {
      if (route.request().method() === 'PATCH' && 'notes' in route.request().postDataJSON()) { matched = true; await gate }
      await route.continue()
    })

    await page.getByRole('textbox', { name: 'Personal note' }).fill('Focus remains elsewhere')
    await expect.poll(() => matched).toBe(true)
    const target = page.getByRole('button', { name: '+ Log read' })
    await target.focus()
    release()
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.notes).toBe('Focus remains elsewhere')
    await expect(target).toBeFocused()
    expect(errors).toEqual([])
  } finally {
    release()
    if (id) expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`long note grows and shrinks at ${viewport.width}`, async ({ page, request }) => {
    let id = ''
    const longNote = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}: A fictional reading note with enough words to wrap across a narrow screen.`).join('\n\n')
    const errors: { text: string; url: string }[] = []
    page.on('console', m => { if (m.type() === 'error') errors.push({ text: m.text(), url: m.location().url }) })
    page.on('pageerror', e => errors.push({ text: e.message, url: 'pageerror' }))
    try {
      const created = await request.post('/api/libraries/demo/items', { data: { title, category: 'books', notes: longNote } })
      expect(created.status()).toBe(201)
      id = (await created.json()).item.id
      await page.setViewportSize(viewport)
      await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
      await page.goto(`/books/${id}`)

      const note = page.getByRole('textbox', { name: 'Personal note' })
      const measure = () => note.evaluate((el: HTMLTextAreaElement) => ({ client: el.clientHeight, scroll: el.scrollHeight, height: el.getBoundingClientRect().height, value: el.value }))
      const loaded = await measure()
      expect(loaded.value).toBe(longNote)
      expect(loaded.scroll).toBeLessThanOrEqual(loaded.client + 2)
      await note.fill('Short draft')
      const short = await measure()
      expect(short.height).toBeLessThan(loaded.height)
      let injected = 0
      await page.route(`**/api/libraries/demo/items/${id}`, async route => {
        if (injected < 2 && route.request().method() === 'PATCH' && 'notes' in route.request().postDataJSON()) {
          injected++
          await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"intentional notes failure"}' })
        } else await route.continue()
      })
      await note.fill(`${longNote}\n\nOne extra paragraph.`)
      const grown = await measure()
      expect(grown.height).toBeGreaterThan(short.height)
      expect(grown.scroll).toBeLessThanOrEqual(grown.client + 2)
      await expect(page.getByRole('alert')).toContainText('Could not save note')
      const failed = await measure()
      expect(failed.value).toBe(`${longNote}\n\nOne extra paragraph.`)
      expect(failed.scroll).toBeLessThanOrEqual(failed.client + 2)
      await mkdir(dir, { recursive: true })
      await note.scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(dir, `long-note-editor-${viewport.width}.png`), animations: 'disabled' })
      await writeFile(path.join(dir, `long-note-geometry-${viewport.width}.json`), JSON.stringify({ viewport, loaded, short, grown, failed }, null, 2))
      expect(injected).toBe(2)
      expect(errors.filter(e => !(e.text.includes('status of 503') && e.url.includes(`/api/libraries/demo/items/${id}`)))).toEqual([])
    } finally {
      if (id) expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
    }
  })
}

test('a newer draft survives pending save and tracking, then saves', async ({ page, request }) => {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(`${m.location().url}: ${m.text()}`) })
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  let id = ''
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  let matched = false
  try {
    const created = await request.post('/api/libraries/demo/items', { data: { title, category: 'books' } })
    expect(created.status()).toBe(201)
    id = (await created.json()).item.id
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.goto(`/books/${id}`)
    await page.route(`**/api/libraries/demo/items/${id}`, async route => {
      if (!matched && route.request().method() === 'PATCH' && 'notes' in route.request().postDataJSON()) { matched = true; await gate }
      await route.continue()
    })

    const note = page.getByRole('textbox', { name: 'Personal note' })
    await note.fill('First private draft')
    await expect.poll(() => matched).toBe(true)
    await note.fill('Newer private draft')
    await page.getByRole('button', { name: 'Set rating to 7 or 8' }).click({ position: { x: 5, y: 7 } })
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.rating).toBe(7)
    release()
    await expect(note).toHaveValue('Newer private draft')
    const surface = page.getByRole('textbox', { name: 'Personal note' })
    await expect(surface).toHaveValue('Newer private draft')
    await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item).toMatchObject({ notes: 'Newer private draft', rating: 7 })
    await page.reload()
    await expect(surface).toHaveValue('Newer private draft')
    expect(errors).toEqual([])
  } finally {
    release()
    if (id) expect((await request.delete(`/api/libraries/demo/items/${id}`)).status()).toBe(200)
  }
})
