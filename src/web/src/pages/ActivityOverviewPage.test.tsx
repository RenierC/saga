import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ActivityOverviewContent, type ActivityOverviewDataAdapter, type ActivityOverviewQueryState, type ActivityOverviewFilters } from './ActivityOverviewPage'
import { ActivityOverviewTitleRecordsSchema, type ActivityOverview } from '@/lib/activityOverviewSchema'

const identity = { itemId: 'one', title: 'A title', category: 'books' as const, coverImage: null, rating: 0, recordsEndpoint: '/ignored' }
const appreciation = { meanRating: 0, ratedCount: 1, unratedCount: 0, distribution: [{ rating: 0, count: 1 }] }
const page = { total: 1, offset: 0, limit: 10, hasMore: false, titles: [{ ...identity, records: [], recordCount: 1, firstRecordedAt: null, latestRecordedAt: null, summary: 'Recorded progress', counts: {} }] }
const overview = { period: { from: null, to: null, basis: 'recordedAt' as const, category: null }, totals: { progressRecords: 42, completionLogs: 2, completedStatusRecords: 3, episodeMarksAdded: 4, additions: 1 }, appreciation, genreCoverage: { basis: 'retained episode marks, completion evidence, and positive recorded positions' as const, eligibleTitleCount: 1, missingGenreTitleCount: 0, genres: [{ genre: 'Drama', titleCount: 1, appreciation, titles: [identity] }] }, journal: page, additions: page }

afterEach(() => { cleanup(); vi.restoreAllMocks() })
describe('Activity injected data adapter', () => {
  it('uses supplied bindings for shared filters and separate exact-history scopes without a legacy runtime', async () => {
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({
      pages: [page], isPending: false, isError: false, isFetchNextPageError: false,
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
    })
    const recordPage = ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 1, offset: 0, limit: 25, hasMore: false, records: [{ id: 'record', recordedAt: null, kind: 'progress', description: 'Adapter history' }] })
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state(overview as ActivityOverview)),
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn((_filters, enabled, headers = []) => state(enabled ? headers : [])),
      useGenreTitles: vi.fn((genre, _filters, enabled) => state(enabled ? genre.titles ?? [] : [])),
      useRecords: vi.fn(() => state(recordPage)),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    expect(await screen.findByText('42')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(adapter.useOverview).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'books', from: expect.any(String), to: expect.any(String) })))

    fireEvent.click(screen.getByRole('button', { name: 'Show records for A title' }))
    expect(await screen.findByText('Adapter history')).toBeInTheDocument()
    expect(adapter.useRecords).toHaveBeenCalledWith('one', expect.objectContaining({ category: 'books' }), 'activity')

    fireEvent.click(screen.getByRole('button', { name: /Also added to library/ }))
    const additions = document.querySelector('.activity-additions') as HTMLElement
    fireEvent.click(await within(additions).findByRole('button', { name: 'Show records for A title' }))
    await waitFor(() => expect(adapter.useRecords).toHaveBeenCalledWith('one', expect.objectContaining({ category: 'books' }), 'additions'))
    expect(adapter.useAdditions).toHaveBeenCalledWith(expect.objectContaining({ category: 'books' }), true)
  })

  it('filters category controls to the visible subset and resets a hidden selected category to All', async () => {
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({ pages: [page], isPending: false, isError: false, isFetchNextPageError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() })
    const useOverview = vi.fn((_filters: ActivityOverviewFilters) => state(overview as ActivityOverview))
    const adapter: ActivityOverviewDataAdapter = {
      useOverview,
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn((_filters, enabled, headers = []) => state(enabled ? headers : [])),
      useGenreTitles: vi.fn((genre, _filters, enabled) => state(enabled ? genre.titles ?? [] : [])),
      useRecords: vi.fn(() => state(ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] }))),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} selection={{ mode: 'all', dateKey: '2026-11-01', category: 'books' }} visibleCategories={['anime']} /></MemoryRouter>)
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Anime' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Books' })).not.toBeInTheDocument()
    await waitFor(() => expect(useOverview.mock.calls[useOverview.mock.calls.length - 1]?.[0]).not.toHaveProperty('category'))
  })

  it('dispatches paginated genre-header and supporting-title controls to the supplied adapter', async () => {
    const state = <T,>(pages: T[], extra: Partial<ActivityOverviewQueryState<T>> = {}): ActivityOverviewQueryState<T> => ({
      pages, isPending: false, isError: false, isFetchNextPageError: false,
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(), ...extra,
    })
    const titles = Array.from({ length: 11 }, (_, index) => ({ ...identity, itemId: `book-${index}`, title: `Book ${index}` }))
    const genre = { ...overview.genreCoverage.genres[0]!, titleCount: titles.length, titles }
    const loadGenres = vi.fn()
    const loadTitles = vi.fn()
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state([overview as ActivityOverview])),
      useAdditions: vi.fn(() => state([overview.additions])),
      useGenreHeaders: vi.fn(() => state([[genre]], { hasNextPage: true, fetchNextPage: loadGenres })),
      useGenreTitles: vi.fn((_genre, _filters, enabled) => state(enabled ? [titles.slice(0, 10)] : [], { hasNextPage: enabled, fetchNextPage: loadTitles })),
      useRecords: vi.fn(() => state([ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] })])),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Load more genres' }))
    expect(loadGenres).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: /^Drama/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Show more titles' }))
    expect(adapter.useGenreTitles).toHaveBeenCalledWith(expect.objectContaining({ genre: 'Drama' }), expect.objectContaining({ from: expect.any(String), to: expect.any(String) }), true)
    expect(loadTitles).toHaveBeenCalledOnce()
  })

  it('shows genre-title first-page pending and failure recovery states when a genre is opened', async () => {
    const state = <T,>(pages: T[], extra: Partial<ActivityOverviewQueryState<T>> = {}): ActivityOverviewQueryState<T> => ({
      pages, isPending: false, isError: false, isFetchNextPageError: false,
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(), ...extra,
    })
    const retry = vi.fn()
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state([overview as ActivityOverview])),
      useAdditions: vi.fn(() => state([overview.additions])),
      useGenreHeaders: vi.fn((_filters, enabled, headers = []) => state(enabled ? [headers] : [])),
      useGenreTitles: vi.fn((_genre, _filters, enabled) => enabled ? state([], { isError: true, refetch: retry }) : state([])),
      useRecords: vi.fn(() => state([ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] })])),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /^Drama/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load titles for this genre')
    fireEvent.click(screen.getByRole('button', { name: 'Retry titles' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('resets open title disclosures when the selected filter scope changes', async () => {
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({
      pages: [page], isPending: false, isError: false, isFetchNextPageError: false,
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
    })
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state(overview as ActivityOverview)),
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn((_filters, enabled, headers = []) => state(enabled ? headers : [])),
      useGenreTitles: vi.fn((genre, _filters, enabled) => state(enabled ? genre.titles ?? [] : [])),
      useRecords: vi.fn(() => state(ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 1, offset: 0, limit: 25, hasMore: false, records: [{ id: 'record', recordedAt: null, kind: 'progress', description: 'Scoped history' }] }))),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Show records for A title' }))
    expect(await screen.findByText('Scoped history')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /records for A title/ })).toHaveAttribute('aria-expanded', 'false'))
    expect(screen.queryByText('Scoped history')).not.toBeInTheDocument()
  })

  it('shows pending genre headers when the first header page has not arrived', async () => {
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({ pages: [page], isPending: false, isError: false, isFetchNextPageError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() })
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state(overview as ActivityOverview)),
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn(() => ({ ...state([]), pages: [], isPending: true })),
      useGenreTitles: vi.fn((_genre, _filters, enabled) => state(enabled ? [] : [])),
      useRecords: vi.fn(() => state(ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] }))),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    expect(await screen.findByText('Loading genres…')).toBeInTheDocument()
  })

  it('offers a first-page genre-header retry instead of showing a false empty state', async () => {
    const retry = vi.fn()
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({ pages: [page], isPending: false, isError: false, isFetchNextPageError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() })
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => state(overview as ActivityOverview)),
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn(() => ({ ...state([]), pages: [], isError: true, refetch: retry })),
      useGenreTitles: vi.fn((_genre, _filters, enabled) => state(enabled ? [] : [])),
      useRecords: vi.fn(() => state(ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] }))),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry genres' }))
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.queryByText(/No genre breakdown for these filters yet/)).not.toBeInTheDocument()
  })

  it('keeps the controls visible and hides unpublished totals while the adapter prepares a revision', () => {
    const state = <T,>(page: T): ActivityOverviewQueryState<T> => ({
      pages: [page], isPending: false, isError: false, isFetchNextPageError: false,
      hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
    })
    const adapter: ActivityOverviewDataAdapter = {
      useOverview: vi.fn(() => ({ ...state(overview as ActivityOverview), isPreparing: true })),
      useAdditions: vi.fn(() => state(overview.additions)),
      useGenreHeaders: vi.fn((_filters, enabled, headers = []) => state(enabled ? headers : [])),
      useGenreTitles: vi.fn((genre, _filters, enabled) => state(enabled ? genre.titles ?? [] : [])),
      useRecords: vi.fn(() => state(ActivityOverviewTitleRecordsSchema.parse({ itemId: 'one', total: 0, offset: 0, limit: 25, hasMore: false, records: [] }))),
    }
    render(<MemoryRouter><ActivityOverviewContent adapter={adapter} /></MemoryRouter>)
    expect(screen.getByRole('button', { name: 'Books' })).toBeInTheDocument()
    expect(screen.getByText('Preparing activity…')).toBeInTheDocument()
    expect(screen.queryByText('42')).not.toBeInTheDocument()
  })
})
