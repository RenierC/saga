import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const evidenceDir = process.env.SAGA_E2E_CAPTURE_DIR
  ? path.resolve(process.env.SAGA_E2E_CAPTURE_DIR)
  : path.resolve('test-results/public-ui-corrections')
const viewports = [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
  { width: 700, height: 900 },
]
const checks: Array<Record<string, unknown>> = []

async function waitForLayoutSettled(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)))
  })
}

async function setSidebarState(page: Page, open: boolean) {
  await waitForLayoutSettled(page)
  const closeButton = page.getByRole('button', { name: 'Close sidebar' })
  const currentlyOpen = await closeButton.evaluate(button => button.getBoundingClientRect().x >= 0).catch(() => false)
  if (open && !currentlyOpen) await page.getByRole('button', { name: 'Open sidebar' }).click()
  if (!open && currentlyOpen) await closeButton.click()
  await waitForLayoutSettled(page)
}

async function verifyIdentity(page: Page, viewport: { width: number; height: number }, state: string) {
  await waitForLayoutSettled(page)
  const geometry = await page.evaluate(() => {
    const withinViewport = (rect: DOMRect) => rect.width > 0 && rect.height > 0
      && rect.left < innerWidth && rect.right > 0 && rect.top < innerHeight && rect.bottom > 0
    const visible = (element: Element) => {
      const style = getComputedStyle(element)
      return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0
    }
    const sidebars = [...document.querySelectorAll('aside')]
      .map(element => {
        const rect = element.getBoundingClientRect()
        return { x: rect.x, width: rect.width, transform: getComputedStyle(element).transform }
      })
      .filter(sidebar => sidebar.width > 0)
    const markers = [...document.querySelectorAll('[aria-label="Demo library"]')]
      .filter(element => visible(element) && withinViewport(element.getBoundingClientRect()))
      .map(element => {
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, hitTarget: hit !== null && element.contains(hit) }
      })
    const brands = [...document.querySelectorAll('.cmd-sidebar-logo')]
      .filter(element => visible(element) && withinViewport(element.getBoundingClientRect()))
      .map(element => {
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return { text: element.textContent?.trim(), x: rect.x, y: rect.y, width: rect.width, height: rect.height, hitTarget: hit !== null && element.contains(hit) }
      })
    const headerControls = [...document.querySelectorAll('.cmd-topfilter button, .cmd-topfilter select, .cmd-topfilter-mobile button, .cmd-topfilter-count')]
      .filter(element => {
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return visible(element) && withinViewport(rect) && hit !== null && (hit === element || element.contains(hit))
      })
      .map(element => {
        const rect = element.getBoundingClientRect()
        return { label: element.getAttribute('aria-label') ?? element.getAttribute('title') ?? element.textContent?.trim(), x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      })
    const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
    const identityBoxes = [...brands, ...markers]
    const overlaps = identityBoxes.flatMap(identity => headerControls.filter(control => intersects(identity, control)).map(control => ({ identity, control })))
    return { viewport: { width: innerWidth, height: innerHeight }, sidebars, markers, brands, headerControls, overlaps, documentScrollWidth: document.documentElement.scrollWidth }
  })
  expect(geometry.sidebars, `${viewport.width}px ${state}: one visible sidebar`).toHaveLength(1)
  if (viewport.width >= 768) {
    expect(geometry.sidebars[0].width, `${viewport.width}px ${state}: settled desktop sidebar width`).toBe(state.includes('collapsed') ? 48 : 220)
  } else {
    expect(geometry.sidebars[0].width, `${viewport.width}px ${state}: mobile drawer width`).toBe(200)
    expect(geometry.sidebars[0].x, `${viewport.width}px ${state}: settled mobile drawer position`).toBe(state.includes('drawer open') ? 0 : -200)
  }
  expect(geometry.markers, `${viewport.width}px ${state}: exactly one intersecting Demo badge`).toHaveLength(1)
  expect(geometry.markers[0].hitTarget, `${viewport.width}px ${state}: Demo badge is hit-testable`).toBe(true)
  expect(geometry.brands, `${viewport.width}px ${state}: exactly one intersecting Saga brand`).toHaveLength(1)
  expect(geometry.brands[0].hitTarget, `${viewport.width}px ${state}: Saga brand is hit-testable`).toBe(true)
  if (!state.includes('drawer open')) expect(geometry.overlaps, `${viewport.width}px ${state}: identity does not overlap header controls`).toEqual([])
  expect(geometry.documentScrollWidth, `${viewport.width}px ${state}: no horizontal overflow`).toBe(viewport.width)
  const record = { viewport, state, url: page.url(), ...geometry }
  checks.push(record)
  return record
}

async function capture(page: Page, name: string, viewport: { width: number; height: number }, state: string) {
  const identity = await verifyIdentity(page, viewport, state)
  const screenshot = path.join(evidenceDir, `${name}.png`)
  await page.screenshot({ path: screenshot })
  return { ...identity, screenshot }
}

test('Saga and Demo identity stays visible with closed or collapsed sidebars', async ({ page }) => {
  const errors: string[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  await mkdir(evidenceDir, { recursive: true })
  await page.addInitScript(() => {
    localStorage.setItem('saga.library', 'demo')
    sessionStorage.setItem('e2e-library-selected', '1')
  })

  const captures: Array<Record<string, unknown>> = []
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await page.goto('/movies')
    await expect(page.getByText(/loading/i)).toHaveCount(0)
    const mobile = viewport.width < 768
    if (mobile) {
      await setSidebarState(page, false)
      captures.push(await capture(page, `gallery-${viewport.width}-drawer-closed`, viewport, 'gallery, drawer closed'))
      await setSidebarState(page, true)
      captures.push(await capture(page, `gallery-${viewport.width}-drawer-open`, viewport, 'gallery, drawer open'))
      await setSidebarState(page, false)
    } else {
      captures.push(await capture(page, 'gallery-1440-sidebar-expanded', viewport, 'gallery, sidebar expanded'))
      await page.getByRole('button', { name: 'Hide sidebar' }).click()
      await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible()
      await waitForLayoutSettled(page)
      captures.push(await capture(page, 'gallery-1440-sidebar-collapsed', viewport, 'gallery, sidebar collapsed'))
    }

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(page.locator('.cmd-topfilter button:visible')).toHaveCount(0)
    if (mobile) {
      await setSidebarState(page, false)
      captures.push(await capture(page, `settings-${viewport.width}-drawer-closed`, viewport, 'Settings, drawer closed'))
      await setSidebarState(page, true)
      captures.push(await capture(page, `settings-${viewport.width}-drawer-open`, viewport, 'Settings, drawer open'))
      await setSidebarState(page, false)
    } else {
      const hideSidebar = page.getByRole('button', { name: 'Hide sidebar' })
      if (await hideSidebar.isVisible().catch(() => false)) await hideSidebar.click()
      await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible()
      await waitForLayoutSettled(page)
      captures.push(await capture(page, 'settings-1440-sidebar-collapsed', viewport, 'Settings, sidebar collapsed'))
    }

    await page.goto('/analytics')
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
    await expect(page.locator('.cmd-topfilter button:visible')).toHaveCount(0)
    if (mobile) {
      await setSidebarState(page, false)
      captures.push(await capture(page, `analytics-${viewport.width}-drawer-closed`, viewport, 'Analytics, drawer closed'))
    } else {
      const hideSidebar = page.getByRole('button', { name: 'Hide sidebar' })
      if (await hideSidebar.isVisible().catch(() => false)) await hideSidebar.click()
      await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible()
      await waitForLayoutSettled(page)
      captures.push(await capture(page, 'analytics-1440-sidebar-collapsed', viewport, 'Analytics, sidebar collapsed'))
    }
  }

  expect(errors).toEqual([])
  const report = { checks, captures, consoleErrors: errors }
  await writeFile(path.join(evidenceDir, 'checks.json'), `${JSON.stringify(report, null, 2)}\n`)
})
