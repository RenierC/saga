import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const dir = process.env.SAGA_E2E_CAPTURE_DIR ? path.resolve(process.env.SAGA_E2E_CAPTURE_DIR) : ''
const selectors = ['.cmd-detail-title', '.cmd-detail-meta', '.cmd-detail-rating', '.cmd-detail-rating > div:first-child', '.cmd-detail-rating > div:last-child', '.cmd-status-popover-trigger', ...[1, 3, 5, 7, 9].map(n => `.cmd-detail-rating [aria-label="Set rating to ${n} or ${n + 1}"]`)]

function activityText(event: { eventType: string; payload: Record<string, unknown> | null }) {
  const p = event.payload ?? {}
  switch (event.eventType) {
    case 'rated': return `Rated★ ${p.rating}/10`
    case 'rating_cleared': return 'Rating cleared'
    case 'revisit_toggled': return `Revisit toggled${p.prevRevisit ?? 'unset'} → ${p.revisit}`
    case 'status_changed': return `Status changed${p.from ?? '?'} → ${p.to ?? '?'}`
    case 'started': return `Started${p.category}`
    case 'added_to_queue': return 'Added to queue'
    default: throw new Error(`Unexpected fixture event: ${event.eventType}`)
  }
}

test('detail header hover geometry, notes and history', async ({ page, request }) => {
  test.setTimeout(120_000)
  if (dir) await mkdir(dir, { recursive: true })
  const owned: string[] = [], measurements: unknown[] = [], cleanup: unknown[] = []
  const checked = async (response: import('@playwright/test').APIResponse, status: number) => { expect(response.status(), await response.text()).toBe(status); return response }
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); sessionStorage.setItem('e2e-library-selected', '1') })
  try {
    const created = await checked(await request.post('/api/libraries/demo/items', { data: { category: 'movies', title: 'Touchups fixture lantern', status: 'watchlist' } }), 201)
    const id = (await created.json()).item.id as string; owned.push(id)
    const ratingWrites: unknown[] = []
    page.on('request', outgoing => {
      if (outgoing.method() !== 'PATCH' || new URL(outgoing.url()).pathname !== `/api/libraries/demo/items/${id}`) return
      const body = outgoing.postDataJSON() as Record<string, unknown>
      if ('rating' in body) ratingWrites.push(body)
    })
    for (const update of [{ status: 'in_progress' }, { rating: 2 }, { rating: 4 }, { rating: 6 }, { rating: 7 }, { revisit: true }]) await checked(await request.patch(`/api/libraries/demo/items/${id}`, { data: update }), 200)
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 700 })
      for (const rating of [null, 7]) {
        await checked(await request.patch(`/api/libraries/demo/items/${id}`, { data: { rating } }), 200)
        await page.goto(`/movies/${id}`)
        await expect(page.locator('.cmd-detail-title')).toHaveText('Touchups fixture lantern')
        await page.evaluate(async () => { await document.fonts.ready; await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))) })
        const group = page.locator('.cmd-detail-rating'), stars = group.locator('[role=button]')
        const sample = async (name: string) => {
          const result = await page.evaluate((selectors) => {
            const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
            const textarea = document.querySelector('.detail-notes textarea')!
            const style = (pseudo?: string) => { const s = getComputedStyle(textarea, pseudo); return { fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight } }
            return { boxes: Object.fromEntries(selectors.map(s => [s, document.querySelector(s) ? box(document.querySelector(s)!) : null])), textarea: style(), placeholder: style('::placeholder') }
          }, selectors)
          measurements.push({ width, rating, name, ...result }); return result
        }
        await page.mouse.move(1, 1); await page.waitForTimeout(250)
        const initial = await sample('rest')
        const assertStable = (next: typeof initial, label: string) => {
          for (const selector of selectors) {
            const a = initial.boxes[selector], b = next.boxes[selector]
            expect(a, `missing initial ${selector}`).not.toBeNull()
            expect(b, `missing ${label} ${selector}`).not.toBeNull()
            for (const dimension of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a![dimension] - b![dimension]), `${width} ${rating} ${label} ${selector} ${dimension}`).toBeLessThan(.1)
          }
        }
        assertStable(initial, 'rest')
        expect(Math.abs(initial.boxes['.cmd-status-popover-trigger']!.x - initial.boxes['.cmd-detail-title']!.x)).toBeLessThan(1)
        expect(parseFloat(initial.placeholder.fontSize)).toBeLessThan(parseFloat(initial.textarea.fontSize))
        expect(Number(initial.placeholder.fontWeight)).toBeLessThan(Number(initial.textarea.fontWeight))
        for (const [name, index, fraction] of [['zero', -1, 0], ['one', 0, .25], ['seven', 3, .25], ['ten', 4, .75]] as const) {
          const target = index < 0 ? group.locator('div').nth(1) : stars.nth(index)
          const box = (await target.boundingBox())!
          await page.mouse.move(box.x + box.width * fraction + (index < 0 ? 1 : 0), box.y + box.height / 2)
          const immediate = await sample(`${name}-immediate`); await page.waitForTimeout(80); const transition = await sample(`${name}-transition`); await page.waitForTimeout(180)
          const settled = await sample(`${name}-settled`)
          for (const [phase, value] of [['immediate', immediate], ['transition', transition], ['settled', settled]] as const) assertStable(value, `${name}-${phase}`)
          if (dir && name === 'ten' && rating === 7) await page.screenshot({ path: path.join(dir, `touchups-hover-${width}.png`), animations: 'disabled' })
        }
        await page.mouse.move(1, 1); await page.waitForTimeout(250); assertStable(await sample('leave'), 'leave')
        expect(ratingWrites).toEqual([])
        const stored = await (await checked(await request.get(`/api/libraries/demo/items/${id}`), 200)).json(); expect(stored.item.rating).toBe(rating)
        if (rating === 7) {
          if (dir) await page.screenshot({ path: path.join(dir, `touchups-header-${width}.png`), animations: 'disabled', fullPage: true })
          const history = page.locator('.cmd-detail-activity')
          const activity = await (await checked(await request.get(`/api/libraries/demo/activity-log?item_id=${id}&limit=50`), 200)).json()
          await expect(history.locator('.cmd-activity-event')).toHaveCount(5)
          const rows = await history.locator('.cmd-activity-event').locator('..').allTextContents()
          expect(rows.map((row, index) => row?.startsWith(activityText(activity.events[index])))).toEqual([true, true, true, true, true])
          await history.scrollIntoViewIfNeeded()
          if (dir) await page.screenshot({ path: path.join(dir, `touchups-history-${width}.png`), animations: 'disabled' })
          await history.getByRole('button', { name: 'View all' }).click(); const expanded = await history.locator('.cmd-activity-event').count(); expect(expanded).toBeGreaterThan(5)
          await history.getByRole('button', { name: 'Show less' }).click(); await expect(history.locator('.cmd-activity-event')).toHaveCount(5)
          measurements.push({ width, history: { previewEvents: activity.events.slice(0, 5), rows, expanded } })
        }
      }
    }
    {
      await page.setViewportSize({ width: 1440, height: 1000 })
      const star = page.getByRole('button', { name: 'Set rating to 7 or 8' }); await star.scrollIntoViewIfNeeded(); const b = (await star.boundingBox())!
      await page.mouse.click(b.x + b.width * .25, b.y + b.height / 2)
      await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.rating).toBe(0)
      await star.focus(); await page.keyboard.press('Enter')
      await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.rating).toBe(8)
      await page.locator('.cmd-status-popover-trigger').click(); await page.getByRole('button', { name: 'Completed', exact: true }).click()
      await expect.poll(async () => (await (await request.get(`/api/libraries/demo/items/${id}`)).json()).item.status).toBe('completed')
      const note = page.getByRole('textbox', { name: 'Personal note' })
      const textStyle = () => note.evaluate(el => { const s = getComputedStyle(el); return { fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight } })
      const emptyStyle = await textStyle()
      await note.fill('Entered text')
      expect(await textStyle()).toEqual(emptyStyle)
      await note.blur()
      await expect.poll(async () => (await (await checked(await request.get(`/api/libraries/demo/items/${id}`), 200)).json()).item.notes).toBe('Entered text')
      await note.fill('')
      await note.blur()
      await expect.poll(async () => (await (await checked(await request.get(`/api/libraries/demo/items/${id}`), 200)).json()).item.notes).toBe('')
    }
  } finally {
    for (const id of owned) { const response = await request.delete(`/api/libraries/demo/items/${id}`); cleanup.push({ id, status: response.status(), body: await response.text() }) }
    if (dir) await writeFile(path.join(dir, 'touchups-after-readback.json'), JSON.stringify({ measurements, cleanup }, null, 2))
    expect(cleanup.every((entry: any) => entry.status === 200), JSON.stringify(cleanup)).toBe(true)
  }
})
