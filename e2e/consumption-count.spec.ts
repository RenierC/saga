import { expect, test, type APIRequestContext } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

let createdItemId: string | null = null

async function deleteCreatedItem(request: APIRequestContext) {
  if (!createdItemId) return
  const response = await request.delete(`/api/libraries/demo/items/${createdItemId}`)
  expect(response.ok(), `cleanup of item ${createdItemId} returned ${response.status()}`).toBeTruthy()
  createdItemId = null
}

test.afterEach(async ({ request }) => {
  await deleteCreatedItem(request)
})

test('increments total consumption through PATCH and keeps series progress independent after reload', async ({ page, request }) => {
  const title = `Consumption Count Fixture ${Date.now()}`
  const create = await request.post('/api/libraries/demo/items', { data: { category: 'series', title } })
  expect(create.status()).toBe(201)
  const { item } = await create.json() as { item: { id: string } }
  createdItemId = item.id

  const count = await request.patch(`/api/libraries/demo/items/${item.id}`, { data: { consumptionCount: 2 } })
  expect(count.ok()).toBeTruthy()
  const progress = await request.post(`/api/libraries/demo/items/${item.id}/series-progress`, { data: { season: 3, episode: 7 } })
  expect(progress.ok()).toBeTruthy()

  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
  })
  await page.goto(`/series/${item.id}`)
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.getByText('Saved position S3 · E7 (legacy)')).toBeVisible()

  const patchRequestPromise = page.waitForRequest(outgoing =>
    outgoing.method() === 'PATCH' && outgoing.url().includes(`/api/libraries/demo/items/${item.id}`))
  await page.getByRole('button', { name: '+ Log completion' }).click()
  const patchRequest = await patchRequestPromise
  expect(patchRequest.postDataJSON()).toEqual({ consumptionCount: 3 })
  const total = page.locator('.cmd-detail-history')
  await expect(total).toContainText('Watched 3 times')
  await expect(total.getByRole('button', { name: '+ Log completion' })).toBeVisible()
  await expect(total.getByRole('button', { name: 'Correct completion count' })).toContainText('Watched 3 times')

  await page.reload()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(total).toContainText('Watched 3 times')
  await expect(page.getByText('Saved position S3 · E7 (legacy)')).toBeVisible()
  const readback = await request.get(`/api/libraries/demo/items/${item.id}`)
  expect(readback.ok()).toBeTruthy()
  expect(await readback.json()).toMatchObject({
    item: { id: item.id, consumptionCount: 3 },
    details: { season: 3, episode: 7 },
  })

  const captureDir = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
  await mkdir(captureDir, { recursive: true })
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    const counter = page.locator('.cmd-detail-history')
    await counter.scrollIntoViewIfNeeded()
    await expect(counter).toContainText('Watched 3 times')
    await page.screenshot({ path: path.join(captureDir, `consumption-count-${viewport.width}.png`), animations: 'disabled' })
  }
})
