import { expect, test } from '@playwright/test'

const fixtures = [
  { category: 'series', endpoint: 'series-progress', progress: { season: 3, episode: 7 } },
  { category: 'anime', endpoint: 'anime-progress', progress: { episode: 14 } },
  { category: 'books', endpoint: 'book-progress', progress: { currentChapter: 8, currentPage: 42, totalPages: 300, totalChapters: 20 } },
] as const

for (const fixture of fixtures) {
  test(`revisit preference preserves ${fixture.category} progress through save and reload`, async ({ page, request }) => {
    const title = `Revisit regression ${fixture.category} ${Date.now()}`
    const created = await request.post('/api/libraries/demo/items', {
      data: { category: fixture.category, title, status: 'in_progress' },
    })
    expect(created.status(), await created.text()).toBe(201)
    const id = (await created.json()).item.id as string
    const itemApi = `/api/libraries/demo/items/${id}`
    try {
      const seeded = await request.post(`${itemApi}/${fixture.endpoint}`, { data: fixture.progress })
      expect(seeded.status(), await seeded.text()).toBe(200)
      await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })
      await page.goto(`/${fixture.category}/${id}`)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      const progressWrites: string[] = []
      page.on('request', outgoing => {
        if (outgoing.method() === 'POST' && outgoing.url().includes(`/items/${id}/`) && outgoing.url().includes('-progress')) {
          progressWrites.push(outgoing.url())
        }
      })
      for (const [label, value] of [['Yes', 1], ['No', 0], ['Yes', 1], ['Undecided', null]] as const) {
        const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith(`/items/${id}`))
        await page.locator('.cmd-detail-revisit select').selectOption({ label })
        expect((await saved).status()).toBe(200)
        await expect(page.locator('.cmd-detail-revisit select')).toHaveValue(value === null ? 'unknown' : value === 1 ? 'yes' : 'no')
        const readback = await request.get(itemApi)
        expect(readback.status(), await readback.text()).toBe(200)
        const body = await readback.json()
        expect(body.item.revisit).toBe(value)
        expect(body.details).toMatchObject(fixture.progress)
      }
      await page.reload()
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      await expect(page.locator('.cmd-detail-revisit select')).toHaveValue('unknown')
      const afterReload = await request.get(itemApi)
      expect(afterReload.status(), await afterReload.text()).toBe(200)
      expect((await afterReload.json()).details).toMatchObject(fixture.progress)
      expect(progressWrites).toEqual([])
    } finally {
      const cleanup = await request.delete(itemApi)
      expect(cleanup.status(), await cleanup.text()).toBe(200)
    }
  })
}
