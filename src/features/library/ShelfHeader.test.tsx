// The phone shelf's Sort & filter sheet as the person uses it.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startBackend } from '@/test/backend'
import { ShelfHeaderPhone } from './ShelfHeader'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)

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

/** A finger on the element: a touch press and release, as on a phone. */
const tap = (user: ReturnType<typeof userEvent.setup>, target: Element) => user.pointer({ keys: '[TouchA]', target })

const sheet = (name: string) => screen.getByRole('dialog', { name })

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
    await tap(user, screen.getByRole('button', { name: 'Sort and filter' }))
    const rows = within(sheet('Sort & filter'))
    await tap(user, rows.getByRole('button', { name: 'Title' }))
    expect(screen.getByRole('status', { name: 'URL', hidden: true })).toHaveTextContent('sort=title')
    expect(rows.getByRole('button', { name: 'Title' })).toHaveAttribute('aria-pressed', 'true')
    await act(() => user.keyboard('{Escape}'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Sort and filter' })).toHaveFocus()
  })
})
