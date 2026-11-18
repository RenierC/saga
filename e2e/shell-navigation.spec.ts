import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const captures = path.resolve(process.env.SAGA_E2E_CAPTURE_DIR ?? 'test-results/visual-evidence')
async function capture(page: Page, name: string) {
  await mkdir(captures, { recursive: true })
  await page.waitForTimeout(350)
  const geometry = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, dialog: (() => { const r = document.querySelector('[role="dialog"]')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null })() }))
  expect(geometry.scrollWidth).toBeLessThanOrEqual(page.viewportSize()!.width)
  if (geometry.dialog) {
    expect(geometry.dialog.x).toBeGreaterThanOrEqual(0)
    expect(geometry.dialog.y).toBeGreaterThanOrEqual(0)
    expect(geometry.dialog.x + geometry.dialog.width).toBeLessThanOrEqual(geometry.width)
    expect(geometry.dialog.y + geometry.dialog.height).toBeLessThanOrEqual(geometry.height)
  }
  await writeFile(path.join(captures, `${name}.json`), JSON.stringify(geometry, null, 2))
  await page.screenshot({ path: path.join(captures, `${name}.png`) })
}

test('desktop rail and mobile shell keep navigation, filters, palette and identity usable', async ({ page, request }) => {
  await mkdir(captures, { recursive: true })
  const title = `Shell fixture ${Date.now()}`
  const created = await request.post('/api/libraries/demo/items', { data: { category: 'movies', title } })
  expect(created.status()).toBe(201)
  const { item } = await created.json() as { item: { id: string } }
  try {
    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); localStorage.setItem('saga-theme', 'tokyo-night') })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/movies')
    await expect(page.getByRole('button', { name: title })).toBeVisible()
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '220px')
    await page.getByRole('button', { name: 'Search your library' }).hover()
    await expect(page.getByRole('tooltip').filter({ hasText: 'Search your library' })).toBeVisible()
    await page.getByRole('button', { name: 'Quick add' }).hover()
    await expect(page.getByRole('tooltip').filter({ hasText: 'Quick add' })).toBeVisible()
    await capture(page, 'desktop-expanded')
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveCount(1)
    await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '68px')
    const books = page.getByRole('link', { name: 'Books', exact: true })
    await books.focus()
    await expect(page.locator('.cmd-rail-label', { hasText: 'Books' })).toBeVisible()
    await capture(page, 'desktop-rail')
    await books.click()
    await expect(page).toHaveURL(/\/books/)
    await page.goto(`/movies/${item.id}`)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await capture(page, 'desktop-detail-identity')
    await page.goto('/activity')
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible()
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await capture(page, 'desktop-activityOverview-identity')
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await capture(page, 'desktop-settings-identity')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/movies')
    await expect(page.getByRole('button', { name: title })).toBeVisible()
    const trigger = page.getByRole('button', { name: 'Filter & sort' })
    await expect(trigger).toHaveAccessibleDescription('Default filters and sort')
    await expect(trigger.locator('.cmd-topfilter-mobile-active-dot')).toHaveCount(0)
    for (const width of [320, 390, 700]) {
      await page.setViewportSize({ width, height: 844 })
      const geometry = await page.evaluate(() => {
        const rect = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect()
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, centerY: r.y + r.height / 2 }
        }
        return { menu: rect('.cmd-topfilter-mobile-menu'), title: rect('.cmd-shell-mobile-title h1'), count: rect('.cmd-shell-mobile-title .cmd-topfilter-count'), filter: rect('.cmd-topfilter-mobile-trigger'), marker: rect('.cmd-demo-strip strong'), switch: rect('.cmd-demo-switch') }
      })
      expect(Math.abs(geometry.menu.centerY - geometry.filter.centerY)).toBeLessThan(1)
      expect(geometry.title.right).toBeLessThanOrEqual(geometry.count.left)
      expect(geometry.count.right).toBeLessThanOrEqual(geometry.filter.left)
      expect(Math.abs(geometry.marker.centerY - geometry.switch.centerY)).toBeLessThan(2)
      expect(geometry.marker.right).toBeLessThan(geometry.switch.left)
      expect(geometry.switch.right).toBeLessThanOrEqual(width)
      await writeFile(path.join(captures, `mobile-${width}-layout.json`), JSON.stringify(geometry, null, 2))
      await capture(page, `mobile-${width}-default`)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await capture(page, 'mobile-closed')
    const opener = page.getByRole('button', { name: 'Open sidebar' })
    await opener.click()
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible()
    await capture(page, 'mobile-drawer')
    const navigation = page.getByRole('dialog', { name: 'Navigation' })
    const navOpeningAnimation = await navigation.evaluate(element => getComputedStyle(element).animationName)
    await navigation.evaluate(element => {
      element.addEventListener('animationstart', event => {
        if (element.getAttribute('data-state') === 'closed') document.body.dataset.shellNavClosingAnimation = (event as AnimationEvent).animationName
      })
    })
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
    await expect(navigation).toHaveCount(0)
    const navClosingAnimation = await page.locator('body').getAttribute('data-shell-nav-closing-animation')
    expect(navOpeningAnimation).not.toBe('none')
    expect(navClosingAnimation).toBeTruthy()
    await writeFile(path.join(captures, 'navigation-normal-motion.json'), JSON.stringify({ navOpeningAnimation, navClosingAnimation }, null, 2))
    await opener.click()
    await page.mouse.click(350, 400)
    await expect(opener).toBeFocused()
    await opener.click()
    await page.getByRole('dialog', { name: 'Navigation' }).getByRole('link', { name: /Books/ }).click()
    await expect(page).toHaveURL(/\/books/)
    await page.goto('/movies')
    await page.getByRole('button', { name: 'Filter & sort' }).click()
    const sheet = page.getByRole('dialog', { name: 'Movies filters' })
    await expect(sheet).toBeVisible()
    const sheetGeometry = await sheet.evaluate(element => {
      const title = element.querySelector('[data-slot="dialog-title"]')!.getBoundingClientRect()
      const close = element.querySelector('[data-slot="dialog-close"]')!.getBoundingClientRect()
      const chip = element.querySelector('.cmd-shell-sheet-status button')!.getBoundingClientRect()
      return { titleCenter: title.y + title.height / 2, closeCenter: close.y + close.height / 2, chipHeight: chip.height }
    })
    expect(Math.abs(sheetGeometry.titleCenter - sheetGeometry.closeCenter)).toBeLessThan(1)
    expect(sheetGeometry.chipHeight).toBeGreaterThanOrEqual(28)
    expect(sheetGeometry.chipHeight).toBeLessThanOrEqual(32)
    await writeFile(path.join(captures, 'mobile-filter-layout.json'), JSON.stringify(sheetGeometry, null, 2))
    await sheet.getByLabel('Sort by').selectOption('title')
    await sheet.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(trigger).toHaveAccessibleDescription('Filters or sort active')
    await expect(trigger.locator('.cmd-topfilter-mobile-active-dot')).toBeVisible()
    await trigger.click()
    await sheet.getByRole('button', { name: 'Watchlist' }).focus()
    await page.keyboard.press('Enter')
    await expect(sheet.getByRole('button', { name: 'Watchlist' })).toHaveAttribute('aria-pressed', 'true')
    await sheet.getByLabel('Sort by').selectOption('title')
    await capture(page, 'mobile-filter')
    const openingAnimation = await sheet.evaluate(element => getComputedStyle(element).animationName)
    await sheet.evaluate(element => {
      element.addEventListener('animationstart', event => {
        if (element.getAttribute('data-state') === 'closed') document.body.dataset.shellClosingAnimation = (event as AnimationEvent).animationName
      })
    })
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    const closingAnimation = await page.locator('body').getAttribute('data-shell-closing-animation')
    expect(openingAnimation).not.toBe('none')
    expect(closingAnimation).toBeTruthy()
    await writeFile(path.join(captures, 'normal-motion.json'), JSON.stringify({ openingAnimation, closingAnimation }, null, 2))
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAccessibleDescription('Filters or sort active')
    await expect(trigger.locator('.cmd-topfilter-mobile-active-dot')).toBeVisible()
    await capture(page, 'mobile-active-filter')
    await page.getByRole('button', { name: 'Open actions' }).click()
    await capture(page, 'mobile-actions')
    await page.mouse.click(10, 400)
    await expect(page.getByRole('button', { name: 'Open actions' })).toHaveAttribute('aria-expanded', 'false')
    await page.getByRole('button', { name: 'Open actions' }).click()
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
    await capture(page, 'mobile-search-palette')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Open actions' })).toBeFocused()
    await page.getByRole('button', { name: 'Open actions' }).click()
    await page.getByRole('button', { name: 'Add title' }).click()
    await expect(page.getByRole('tab', { name: 'Add' })).toHaveAttribute('aria-selected', 'true')
    await capture(page, 'mobile-add-palette')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Open actions' })).toBeFocused()
    await opener.click()
    await page.setViewportSize({ width: 800, height: 900 })
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Search your library' })).toBeEnabled()
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await capture(page, 'desktop-800-resize')
    await page.setViewportSize({ width: 700, height: 844 })
    await capture(page, 'mobile-700')
    await page.getByRole('button', { name: 'Filter & sort' }).click()
    await page.setViewportSize({ width: 800, height: 900 })
    await expect(page.getByRole('dialog', { name: 'Movies filters' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Search your library' })).toBeEnabled()
    await page.getByRole('button', { name: 'Search your library' }).click()
    await expect(page.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 700, height: 844 })
    await page.goto('/activity')
    await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Filter & sort' })).toHaveCount(0)
    await page.goto('/movies')
    await page.getByRole('button', { name: 'Open my library' }).click()
    await expect(page.getByLabel('Demo library')).toHaveCount(0)
    await expect(page.getByRole('button', { name: title })).toHaveCount(0)
    await capture(page, 'personal-mobile')
  } finally {
    const deleted = await request.delete(`/api/libraries/demo/items/${item.id}`)
    expect(deleted.ok()).toBeTruthy()
  }
})

test('reduced motion closes the mobile filter and returns focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => localStorage.setItem('saga.library', 'demo'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/movies')
  const trigger = page.getByRole('button', { name: 'Filter & sort' })
  await trigger.click()
  await expect(page.getByRole('dialog', { name: 'Movies filters' })).toBeVisible()
  await capture(page, 'mobile-filter-reduced-motion')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('desktop launchers keep category context, remembered shortcuts and focus across resize', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo'); localStorage.setItem('saga.palette.addCategory', 'games') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/books')
  const search = page.getByRole('button', { name: 'Search your library' })
  const add = page.getByRole('button', { name: 'Quick add' })
  const searchBox = (await search.boundingBox())!
  const addBox = (await add.boundingBox())!
  expect(Math.abs(searchBox.y + searchBox.height / 2 - addBox.y - addBox.height / 2)).toBeLessThan(1)
  expect(addBox.x - searchBox.x - searchBox.width).toBeGreaterThanOrEqual(4)
  expect(addBox.x - searchBox.x - searchBox.width).toBeLessThanOrEqual(8)
  expect(Math.abs(addBox.width - addBox.height)).toBeLessThan(1)
  expect(searchBox.width).toBeGreaterThan(addBox.width)
  const firstCategory = page.getByRole('navigation', { name: 'Categories' }).getByRole('link').first()
  const categoryBox = (await firstCategory.boundingBox())!
  expect(Math.abs(searchBox.x - categoryBox.x)).toBeLessThan(1)
  expect(Math.abs(addBox.x + addBox.width - categoryBox.x - categoryBox.width)).toBeLessThan(1)
  for (const selector of ['svg', '.sidebar-label']) {
    const actionColumn = (await search.locator(selector).boundingBox())!
    const categoryColumn = (await firstCategory.locator(selector).boundingBox())!
    expect(Math.abs(actionColumn.x - categoryColumn.x)).toBeLessThan(1)
  }
  await expect(search).toHaveCSS('border-top-width', '1px')
  await expect(add).toHaveCSS('border-top-width', '1px')
  const surfaces = await page.evaluate(() => {
    const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
    const add = style('[aria-label="Quick add"]')
    return {
      search: style('[aria-label="Search your library"]').backgroundColor,
      add: add.backgroundColor,
      addForeground: add.color,
      selected: style('.cmd-sidebar-nav [aria-current="page"]').backgroundColor,
    }
  })
  expect(surfaces.add).not.toBe(surfaces.search)
  expect(surfaces.add).not.toBe(surfaces.selected)
  expect(surfaces.search).not.toBe(surfaces.selected)
  expect(surfaces.addForeground).not.toBe(surfaces.add)
  await search.click()
  await expect(page.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await add.click()
  const categories = page.getByRole('radiogroup', { name: 'Choose one category' })
  await expect(categories.getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  await categories.getByRole('radio', { name: 'Movies' }).click()
  await expect(categories.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '68px')
  const railSearchBox = (await search.boundingBox())!
  const railAddBox = (await add.boundingBox())!
  expect(Math.abs(railSearchBox.x - railAddBox.x)).toBeLessThan(1)
  expect(railAddBox.y - railSearchBox.y - railSearchBox.height).toBeGreaterThanOrEqual(0)
  expect(railAddBox.y - railSearchBox.y - railSearchBox.height).toBeLessThanOrEqual(4)
  await add.click()
  await expect(categories.getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  await page.setViewportSize({ width: 700, height: 844 })
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open actions' })).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('+')
  await expect(categories.getByRole('radio', { name: 'Movies' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
})

test('desktop gallery toolbar keeps views and sort usable under space pressure', async ({ page, request }) => {
  const titles = [
    { title: `Toolbar Trial Alpha ${Date.now()}`, status: 'watchlist' },
    { title: `Toolbar Trial Zulu ${Date.now()}`, status: 'completed' },
  ] as const
  const ids: string[] = []
  try {
    for (const item of titles) {
      const response = await request.post('/api/libraries/demo/items', { data: { category: 'movies', ...item } })
      expect(response.status()).toBe(201)
      ids.push(((await response.json()) as { item: { id: string } }).item.id)
    }

    await page.addInitScript(() => { localStorage.setItem('saga.library', 'demo') })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/movies')
    await expect(page.getByLabel('Demo library')).toBeVisible()
    await expect(page.locator('.cmd-card-title', { hasText: titles[0].title })).toBeVisible()
    await expect(page.locator('.cmd-card-title', { hasText: titles[1].title })).toBeVisible()

    for (const width of [1440, 1000, 800, 768]) {
      const categoryResponse = await request.get('/api/libraries/demo/items?category=movies')
      expect(categoryResponse.ok()).toBeTruthy()
      const { items: categoryItems } = await categoryResponse.json() as { items: Array<{ id: string }> }
      const totalCount = `${categoryItems.length} ${categoryItems.length === 1 ? 'item' : 'items'}`
      await expect(page.locator('.cmd-gallery-views').getByRole('button', { name: 'All', exact: true }).locator('.cmd-gallery-count')).toHaveText(totalCount)
      await page.setViewportSize({ width, height: 900 })
      await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', width === 1440 ? '220px' : '68px')
      const layout = await page.evaluate(() => {
        const toolbar = document.querySelector<HTMLElement>('.cmd-shell-toolbar')!.getBoundingClientRect()
        const views = document.querySelector<HTMLElement>('.cmd-gallery-views')!.getBoundingClientRect()
        const sort = document.querySelector<HTMLElement>('.cmd-gallery-sort')!.getBoundingClientRect()
        return { scrollWidth: document.documentElement.scrollWidth, toolbar: { top: toolbar.top, bottom: toolbar.bottom }, views: { right: views.right, top: views.top, bottom: views.bottom }, sort: { left: sort.left, right: sort.right } }
      })
      expect(layout.scrollWidth).toBeLessThanOrEqual(width)
      expect(layout.views.right).toBeLessThanOrEqual(layout.sort.left)
      expect(layout.sort.right).toBeLessThanOrEqual(width)
      expect(layout.views.top).toBeGreaterThanOrEqual(layout.toolbar.top)
      expect(layout.views.bottom).toBeLessThanOrEqual(layout.toolbar.bottom)
      await capture(page, `desktop-${width}-composition`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '220px')
    const headerTop = await page.locator('.cmd-shell-toolbar').evaluate(element => element.getBoundingClientRect().bottom)
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(page.locator('.cmd-gallery-title')).toHaveText('Movies')
    expect(await page.locator('.cmd-shell-toolbar').evaluate(element => element.getBoundingClientRect().bottom)).toBe(headerTop)
    await page.setViewportSize({ width: 800, height: 900 })
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '220px')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('.cmd-shell-sidebar')).toHaveCSS('width', '68px')
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    // Constrain the actual toolbar container independently of the viewport.
    await page.locator('.cmd-shell-toolbar').evaluate(element => { element.style.width = '400px' })
    const more = page.getByRole('button', { name: 'More', exact: true })
    await expect(more).toBeVisible()
    await expect(page.locator('.cmd-gallery-sort')).toHaveClass(/compact/)
    await page.getByLabel('Sort by').selectOption('title')
    await expect(page.getByLabel('Sort by')).toHaveAttribute('title', 'Sort by: A-Z')
    await more.focus()
    await page.keyboard.press('Enter')
    const option = page.getByRole('menuitem').first()
    const selected = await option.textContent()
    await capture(page, 'desktop-constrained-more-open')
    await expect(option).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.cmd-gallery-views').getByRole('button', { name: selected!, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await capture(page, 'desktop-constrained-overflow')
    await page.locator('.cmd-shell-toolbar').evaluate(element => { element.style.width = '' })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/movies?example=retained')
    await page.getByRole('button', { name: 'Completed', exact: true }).click()
    await expect(page).toHaveURL(/status=completed/)
    await expect(page.locator('.cmd-card-title', { hasText: titles[1].title })).toBeVisible()
    await expect(page.locator('.cmd-card-title', { hasText: titles[0].title })).toHaveCount(0)
    const categoryResponse = await request.get('/api/libraries/demo/items?category=movies')
    expect(categoryResponse.ok()).toBeTruthy()
    const { items: categoryItems } = await categoryResponse.json() as { items: Array<{ id: string }> }
    const totalCount = `${categoryItems.length} ${categoryItems.length === 1 ? 'item' : 'items'}`
    const allCount = page.locator('.cmd-gallery-views').getByRole('button', { name: 'All', exact: true }).locator('.cmd-gallery-count')
    await expect(allCount).toHaveText(totalCount)
    await page.getByLabel('Sort by').selectOption('title')
    await expect(page).toHaveURL(/status=completed.*sort=title|sort=title.*status=completed/)
    await expect(page).toHaveURL(/example=retained/)
    await page.getByRole('button', { name: 'All', exact: true }).click()
    await expect(page).toHaveURL(/sort=title/)
    await expect(page.locator('.cmd-card-title', { hasText: titles[0].title })).toBeVisible()
    await expect(page.locator('.cmd-card-title', { hasText: titles[1].title })).toBeVisible()
    const orderedTitles = await page.locator('.cmd-card-title').allTextContents()
    await expect(allCount).toHaveText(totalCount)
    expect(orderedTitles.indexOf(titles[0].title)).toBeLessThan(orderedTitles.indexOf(titles[1].title))
  } finally {
    const cleanupResponses = await Promise.all(ids.map(id => request.delete(`/api/libraries/demo/items/${id}`)))
    for (const deleted of cleanupResponses) expect(deleted.ok()).toBeTruthy()
  }
})
