import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRow } from '@/components/saga/HistoryRows'
import type { ItemDoc } from './facts'
import { ItemPageDesktop } from './ItemPageDesktop'
import { ItemPagePhone } from './ItemPagePhone'

// Both layouts render the same personal rows (`personalRows`); these check each one lays them out.
const history = vi.hoisted(() => ({ rows: [] as unknown[] }))
vi.mock('convex/react', () => ({
  useQuery: () => undefined,
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(() => new Promise(() => {})),
  usePaginatedQuery: () => ({ results: history.rows, status: 'Exhausted', loadMore: vi.fn() }),
}))
afterEach(cleanup)

const item = (patch: Partial<ItemDoc>) =>
  ({
    _id: 'item',
    title: 'A title',
    year: 2020,
    description: null,
    genres: [],
    providerRating: null,
    note: '',
    rating: null,
    revisit: null,
    coverUrl: null,
    source: null,
    status: 'active',
    completions: 0,
    ...patch,
  }) as ItemDoc
const finish = (count: number, year: number): HistoryRow => ({
  _id: `finish-${year}`,
  at: new Date(year, 5, 1, 12).getTime(),
  precision: 'year',
  change: { type: 'completed', count },
})
const noActions = { logDate() {}, edit() {}, changeCover() {}, refresh() {}, find() {}, remove() {} }

describe.each([
  ['desktop', ItemPageDesktop],
  ['phone', ItemPagePhone],
])('the %s item page', (_, Page) => {
  const yourState = (doc: ItemDoc, rows: HistoryRow[] = []) => {
    history.rows = rows
    render(
      <MemoryRouter>
        <Page item={doc} back={{ to: '/', label: 'Series' }} actions={noActions} saveNote={async () => {}} />
      </MemoryRouter>,
    )
    return within(screen.getByLabelText('Your state'))
  }

  it('shows no "Watched 0×" on a show you are halfway through', () => {
    const state = yourState(item({ category: 'series', details: { category: 'series' }, progress: { kind: 'none' } }))
    expect(state.getByText('Rewatch')).toBeInTheDocument()
    expect(state.queryByText('Watched')).not.toBeInTheDocument()
    expect(state.queryByRole('button', { name: /Watched 0 times/ })).not.toBeInTheDocument()
  })

  it('shows a finished game’s play log, its count and when it was last finished', () => {
    const state = yourState(
      item({
        category: 'games',
        details: { category: 'games' },
        status: 'completed',
        completions: 2,
        progress: { kind: 'play', playtimeMinutes: 90 },
      }),
      [finish(2, 2024), finish(1, 2021)],
    )
    for (const label of ['Replay', 'Platform', 'Playtime', 'Finished'])
      expect(state.getByText(label)).toBeInTheDocument()
    expect(state.getByRole('button', { name: 'Finished 2 times. Type a number' })).toBeInTheDocument()
    expect(state.getByText(/last finished/i)).toBeInTheDocument()
    expect(state.getByText(/2024/)).toBeInTheDocument()
  })

  it('shows a book’s page once you are reading it', () => {
    const state = yourState(
      item({ category: 'books', details: { category: 'books' }, progress: { kind: 'page', page: 40 } }),
    )
    expect(state.getByText('Reread')).toBeInTheDocument()
    expect(state.getByRole('button', { name: 'Page 40. Type a number' })).toBeInTheDocument()
    expect(state.queryByText('Read')).not.toBeInTheDocument()
  })
})
