import { cleanup, render, screen, within } from '@testing-library/react'
import { useQuery } from 'convex/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { startBackend } from '@/test/backend'
import { ItemPageDesktop } from './ItemPageDesktop'
import { ItemPagePhone } from './ItemPagePhone'

// Both layouts render the same personal rows (`personalRows`); these check each one lays them out, on an item made
// and changed through the app's own mutations.
vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
afterEach(cleanup)

const noActions = { logDate() {}, edit() {}, changeCover() {}, refresh() {}, find() {}, remove() {} }

describe.each([
  ['desktop', ItemPageDesktop],
  ['phone', ItemPagePhone],
])('the %s item page', (_, Page) => {
  /** The page on the stored item, as `ItemDetail` renders it; resolves to its "Your state" section once shown. */
  async function yourState(id: Id<'items'>) {
    function Live() {
      const stored = useQuery(api.items.get, { id })
      return stored ? (
        <Page item={stored} back={{ to: '/', label: 'Library' }} actions={noActions} saveNote={async () => {}} />
      ) : null
    }
    render(
      <MemoryRouter>
        <Live />
      </MemoryRouter>,
    )
    return within(await screen.findByLabelText('Your state'))
  }

  it('shows no "Watched 0×" on a show you are halfway through', async () => {
    const t = startBackend()
    const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance', status: 'active' })
    const state = await yourState(id)
    expect(state.getByText('Rewatch')).toBeInTheDocument()
    expect(state.queryByText('Watched')).not.toBeInTheDocument()
    expect(state.queryByRole('button', { name: /Watched 0 times/ })).not.toBeInTheDocument()
  })

  it('shows a finished game’s play log, its count and when it was last finished', async () => {
    const t = startBackend()
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hades', status: 'active' })
    await t.mutation(api.progress.logPlay, { id, playtimeMinutes: 90, playedOn: null })
    await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2021' })
    await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2024' })
    const state = await yourState(id)
    for (const label of ['Replay', 'Platform', 'Playtime', 'Finished'])
      expect(state.getByText(label)).toBeInTheDocument()
    expect(state.getByRole('button', { name: 'Finished 2 times. Type a number' })).toBeInTheDocument()
    expect(await state.findByText(/last finished/i)).toBeInTheDocument()
    expect(state.getByText(/2024/)).toBeInTheDocument()
  })

  it('shows a book’s page once you are reading it', async () => {
    const t = startBackend()
    const { id } = await t.mutation(api.items.create, { category: 'books', title: 'Dune', status: 'active' })
    await t.mutation(api.progress.setPage, { id, page: 40 })
    const state = await yourState(id)
    expect(state.getByText('Reread')).toBeInTheDocument()
    expect(state.getByRole('button', { name: 'Page 40. Type a number' })).toBeInTheDocument()
    expect(state.queryByText('Read')).not.toBeInTheDocument()
  })
})
