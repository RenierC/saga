// The four choose-one menus as the person uses them, at both widths: open, choose with the mouse, the keyboard or a
// tap, dismiss, and where focus lands after. Desktop shows a menu by the control, phones a bottom sheet.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useQuery } from 'convex/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { ItemPageDesktop } from '@/features/item/ItemPageDesktop'
import { ItemPagePhone } from '@/features/item/ItemPagePhone'
import type { ItemActions } from '@/features/item/ItemParts'
import { ShelfHeaderPhone } from '@/features/library/ShelfHeader'
import { startBackend } from '@/test/backend'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)

beforeAll(() => {
  // What Radix's menus and popovers measure with, which jsdom lacks.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Object.assign(HTMLElement.prototype, {
    scrollIntoView() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  })
})
const desktopMatchMedia = window.matchMedia
afterEach(() => {
  cleanup()
  window.matchMedia = desktopMatchMedia
})

/** Below `md`, as `useIsPhone` reads it. */
function asPhone() {
  window.matchMedia = (query: string) =>
    ({ ...desktopMatchMedia(query), matches: query === '(max-width: 767px)' }) as MediaQueryList
}

const actions = (): ItemActions => ({
  logDate: vi.fn(),
  edit: vi.fn(),
  changeCover: vi.fn(),
  refresh: vi.fn(),
  find: vi.fn(),
  remove: vi.fn(),
})

/** The item page on the stored item, as `ItemDetail` renders it. */
async function itemPage(
  Page: typeof ItemPageDesktop,
  item: { category: 'series' | 'games'; status?: 'active' | 'queued' } = { category: 'series', status: 'active' },
  pageActions = actions(),
) {
  const t = startBackend()
  const { id } = await t.mutation(api.items.create, { title: 'A title', ...item })
  function Live({ id }: { id: Id<'items'> }) {
    const stored = useQuery(api.items.get, { id })
    return stored ? (
      <Page item={stored} back={{ to: '/', label: 'Series' }} actions={pageActions} saveNote={async () => {}} />
    ) : null
  }
  render(
    <MemoryRouter>
      <Live id={id} />
    </MemoryRouter>,
  )
  return { t, stored: async () => (await t.query(api.items.get, { id }))!, actions: pageActions }
}

const sheet = (name: string) => screen.getByRole('dialog', { name })

describe('the status on the desktop item page', () => {
  it('opens by the control, a click chooses, the menu closes and focus returns to the control', async () => {
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPageDesktop)
    const control = await screen.findByRole('button', { name: 'Status: Watching' })
    await user.click(control)
    await user.click(await screen.findByText('Paused'))
    await waitFor(async () => expect((await stored()).status).toBe('paused'))
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Status: Paused' })).toHaveFocus())
  })

  it('opens with s and with Enter; Enter chooses the focused status, Escape closes back onto the control', async () => {
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPageDesktop)
    const control = await screen.findByRole('button', { name: 'Status: Watching' })
    await user.keyboard('s')
    expect(await screen.findByText('Dropped')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('Dropped')).not.toBeInTheDocument())
    expect(control).toHaveFocus()
    await user.keyboard('{Enter}')
    await screen.findByText('Dropped')
    // The first status has focus: Enter takes it.
    await user.keyboard('{Enter}')
    await waitFor(async () => expect((await stored()).status).toBe('queued'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Status: Watchlist' })).toHaveFocus())
  })
})

describe('the status on the phone item page', () => {
  it('opens a Status sheet; a tap chooses and closes it, the current one is marked', async () => {
    asPhone()
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPagePhone)
    await user.click(await screen.findByRole('button', { name: 'Status: Watching. Change' }))
    const rows = within(sheet('Status'))
    expect(rows.getByRole('button', { name: 'Watching' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(rows.getByRole('button', { name: 'Completed' }))
    await waitFor(async () => expect((await stored()).status).toBe('completed'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('closes on Escape and on its Close button, back onto the control', async () => {
    asPhone()
    const user = userEvent.setup()
    await itemPage(ItemPagePhone)
    const control = await screen.findByRole('button', { name: 'Status: Watching. Change' })
    await user.click(control)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(control).toHaveFocus()
    await user.click(control)
    await user.click(within(sheet('Status')).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(control).toHaveFocus()
  })
})

describe('the ⋯ menu', () => {
  it('on desktop lists the rare actions with Delete last; a click runs one and focus returns to ⋯', async () => {
    const user = userEvent.setup()
    const { actions } = await itemPage(ItemPageDesktop)
    const more = await screen.findByRole('button', { name: 'More actions' })
    await user.click(more)
    const menu = screen.getByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => entry.textContent),
    ).toEqual(['Edit details', 'Change cover', 'Refresh details', 'Find on a provider', 'Delete'])
    await user.click(within(menu).getByRole('menuitem', { name: 'Refresh details' }))
    expect(actions.refresh).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(more).toHaveFocus()
  })

  it('on desktop opens with Enter, the arrows move, Enter runs, Escape closes back onto ⋯', async () => {
    const user = userEvent.setup()
    const { actions } = await itemPage(ItemPageDesktop)
    const more = await screen.findByRole('button', { name: 'More actions' })
    more.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(more).toHaveFocus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menu')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(actions.changeCover).toHaveBeenCalledOnce()
  })

  it('on phones is a More actions sheet with Delete set apart; a tap closes it and runs the action', async () => {
    asPhone()
    const user = userEvent.setup()
    const { actions } = await itemPage(ItemPagePhone)
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    const rows = within(sheet('More actions'))
    for (const name of ['Edit details', 'Change cover', 'Refresh details', 'Find on a provider', 'Delete'])
      expect(rows.getByRole('button', { name })).toBeInTheDocument()
    await user.click(rows.getByRole('button', { name: 'Delete' }))
    expect(actions.remove).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('the platform', () => {
  const game = { category: 'games', status: 'active' } as const

  it('on desktop offers a short list; a click saves it and focus returns to the chip', async () => {
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPageDesktop, game)
    const chip = await screen.findByRole('button', { name: 'Platform, change' })
    await user.click(chip)
    await user.click(await screen.findByText('PlayStation'))
    await waitFor(async () => expect((await stored()).progress).toMatchObject({ playedOn: 'PlayStation' }))
    await waitFor(() => expect(screen.queryByText('Another platform')).not.toBeInTheDocument())
    expect(chip).toHaveFocus()
  })

  it('searches every platform: Enter takes the top match, or keeps what you typed; Clear removes it', async () => {
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPageDesktop, game)
    const chip = await screen.findByRole('button', { name: 'Platform, change' })
    await user.click(chip)
    await user.click(await screen.findByText('Another platform'))
    await user.keyboard('switch{Enter}')
    await waitFor(async () => expect((await stored()).progress).toMatchObject({ playedOn: 'Nintendo Switch' }))
    await user.click(chip)
    await user.click(await screen.findByText('Another platform'))
    await user.keyboard('Amiga 500{Enter}')
    await waitFor(async () => expect((await stored()).progress).toMatchObject({ playedOn: 'Amiga 500' }))
    await user.click(chip)
    await user.click(await screen.findByText('Clear'))
    await waitFor(async () => expect((await stored()).progress).not.toHaveProperty('playedOn'))
  })

  it('on desktop closes on Escape back onto the chip, from the list and from the search', async () => {
    const user = userEvent.setup()
    await itemPage(ItemPageDesktop, game)
    const chip = await screen.findByRole('button', { name: 'Platform, change' })
    await user.click(chip)
    await screen.findByText('Another platform')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('Another platform')).not.toBeInTheDocument())
    expect(chip).toHaveFocus()
    await user.click(chip)
    await user.click(await screen.findByText('Another platform'))
    expect(screen.getByRole('textbox', { name: 'Search or type a platform' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Search or type a platform' })).not.toBeInTheDocument(),
    )
    expect(chip).toHaveFocus()
  })

  it('on phones is a Platform sheet; a tap saves and closes it', async () => {
    asPhone()
    const user = userEvent.setup()
    const { stored } = await itemPage(ItemPagePhone, game)
    await user.click(await screen.findByRole('button', { name: 'Platform, change' }))
    await user.click(within(sheet('Platform')).getByRole('button', { name: 'Xbox' }))
    await waitFor(async () => expect((await stored()).progress).toMatchObject({ playedOn: 'Xbox' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('the phone shelf’s sort', () => {
  function Url() {
    return <output aria-label="URL">{useLocation().search}</output>
  }

  it('lives in the Sort & filter sheet: a tap sorts, the sheet stays open with the new sort marked', async () => {
    asPhone()
    const user = userEvent.setup()
    startBackend()
    render(
      <MemoryRouter initialEntries={['/series']}>
        <ShelfHeaderPhone shelf="series" />
        <Url />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'Sort and filter' }))
    const rows = within(sheet('Sort & filter'))
    await user.click(rows.getByRole('button', { name: 'Title' }))
    expect(screen.getByRole('status', { name: 'URL', hidden: true })).toHaveTextContent('sort=title')
    expect(rows.getByRole('button', { name: 'Title' })).toHaveAttribute('aria-pressed', 'true')
    await act(() => user.keyboard('{Escape}'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Sort and filter' })).toHaveFocus()
  })
})
