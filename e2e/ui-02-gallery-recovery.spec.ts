import { expect, test } from '@playwright/test'

const library = '/api/libraries/demo/items'

test('UI-02 distinguishes first-use empty, filtered empty, and retains sort when clearing', async ({ page, request }) => {
  const stamp = `UI02 empty ${Date.now()}`
  const ids: string[] = []
  try {
    const created = await request.post(library, { data: { category: 'anime', title: `${stamp} survivor`, status: 'watchlist' } })
    expect(created.status()).toBe(201)
    ids.push((await created.json()).item.id)
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.route('**/api/libraries/demo/items**', async route => {
      const url = new URL(route.request().url())
      if (route.request().method() === 'GET' && url.pathname.endsWith('/items')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) })
        return
      }
      await route.continue()
    })
    await page.goto('/movies')
    let gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
    await expect(gallery.getByText('No items yet')).toBeVisible()
    await gallery.getByRole('button', { name: 'Add item' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/manual/i)).toBeVisible()
    await page.keyboard.press('Escape')
    await page.unroute('**/api/libraries/demo/items**')

    await page.goto('/anime?sort=title&status=paused')
    gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
    await expect(gallery.getByText('No matching items')).toBeVisible()
    await expect(gallery.getByText('No items yet')).toHaveCount(0)
    await gallery.getByRole('button', { name: 'Clear filter' }).click()
    await expect(page).toHaveURL(/\/anime\?sort=title$/)
    await expect(gallery.getByRole('button', { name: new RegExp(stamp) })).toBeVisible()
  } finally {
    for (const id of ids) {
      const response = await request.delete(`${library}/${id}`)
      expect(response.status()).toBe(200)
    }
  }
})

test('UI-02 failure displays Retry; held list request remains skeleton until successful load', async ({ page, request }) => {
  const stamp = `UI02 retry ${Date.now()}`
  const ids: string[] = []
  let failures = 0
  let recovered = false
  const fixture503Urls: string[] = []
  const unexpectedConsoleErrors: string[] = []
  const pageErrors: string[] = []
  const listRequests: string[] = []
  page.on('request', outgoing => { if (outgoing.url().includes('/api/libraries/')) listRequests.push(`${outgoing.method()} ${outgoing.url()}`) })
  page.on('console', message => {
    if (message.type() !== 'error') return
    const url = message.location().url
    if (message.text().includes('503') && fixture503Urls.includes(url)) return
    unexpectedConsoleErrors.push(`${message.text()} @ ${url}`)
  })
  page.on('pageerror', error => pageErrors.push(error.message))
  try {
    const created = await request.post(library, { data: { category: 'anime', title: stamp, status: 'completed' } })
    expect(created.status()).toBe(201)
    ids.push((await created.json()).item.id)
    await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
    await page.route('**/api/libraries/demo/items**', async route => {
      const url = new URL(route.request().url())
      if (route.request().method() === 'GET' && url.pathname.endsWith('/items') && !recovered) {
        failures++
        fixture503Urls.push(route.request().url())
        await route.fulfill({ status: 503, contentType: 'text/plain', body: 'fixture unavailable' })
        return
      }
      await route.continue()
    })
    await page.goto('/anime')
    expect(failures, `fixture did not intercept: ${listRequests.join('\n')}`).toBeGreaterThan(0)
    expect(new URL(fixture503Urls[0]).pathname).toBe('/api/libraries/demo/items')
    let gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(gallery.getByText('Failed to load items')).toBeVisible()
    await expect(gallery.getByRole('button', { name: 'Retry' })).toBeVisible()
    expect(failures).toBeGreaterThanOrEqual(3)
    recovered = true
    await gallery.getByRole('button', { name: 'Retry' }).click()
    await expect(gallery.getByRole('button', { name: new RegExp(stamp) })).toBeVisible()
    expect(failures).toBeGreaterThanOrEqual(3)

    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    let hold = true
    await page.route('**/api/libraries/demo/items**', async route => {
      const url = new URL(route.request().url())
      if (hold && route.request().method() === 'GET' && url.pathname.endsWith('/items')) await held
      await route.continue()
    })
    await page.reload()
    gallery = page.getByRole('region', { name: 'Gallery results' })
    await expect(gallery).toHaveAttribute('data-gallery-ready', 'false')
    await expect(gallery.locator('.cmd-grid')).toBeVisible()
    expect(await gallery.locator('.cmd-grid').locator('button').count()).toBe(0)
    hold = false
    release()
    await expect(gallery).toHaveAttribute('data-gallery-ready', 'true')
    await expect(gallery.getByRole('button', { name: new RegExp(stamp) })).toBeVisible()
    expect(listRequests.filter(value => value.startsWith('GET ') && new URL(value.slice(4)).pathname === '/api/libraries/demo/items').length).toBeGreaterThanOrEqual(3)
    expect(unexpectedConsoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
  } finally {
    for (const id of ids) {
      const response = await request.delete(`${library}/${id}`)
      expect(response.status()).toBe(200)
    }
  }
})
