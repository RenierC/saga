import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'
import { ActivityOverviewContent, ActivityOverviewPage, type ActivityOverviewDataAdapter, type ActivityOverviewQueryState, type ActivityOverviewFilters } from './ActivityOverviewPage'
import { ActivityOverviewTitleRecordsSchema, type ActivityOverview } from '@saga/shared/types'

const identity = { itemId: 'one', title: 'A title', category: 'books' as const, coverImage: null, rating: 0, recordsEndpoint: '/ignored' }
const appreciation = { meanRating: 0, ratedCount: 1, unratedCount: 0, distribution: [{ rating: 0, count: 1 }] }
const page = { total: 1, offset: 0, limit: 10, hasMore: false, titles: [{ ...identity, records: [], recordCount: 1, firstRecordedAt: null, latestRecordedAt: null, summary: 'Recorded progress', counts: {} }] }
const overview = { period: { from: null, to: null, basis: 'recordedAt' as const, category: null }, totals: { progressRecords: 42, completionLogs: 2, completedStatusRecords: 3, episodeMarksAdded: 4, additions: 1 }, appreciation, genreCoverage: { basis: 'retained episode marks, completion evidence, and positive recorded positions' as const, eligibleTitleCount: 1, missingGenreTitleCount: 0, genres: [{ genre: 'Drama', titleCount: 1, appreciation, titles: [identity] }] }, journal: page, additions: page }

afterEach(() => { cleanup(); vi.restoreAllMocks() })
function setup() {
  const runtime = createLibraryRuntime('demo')
  runtime.queryClient.setDefaultOptions({ queries: { retry: false } })
  const get = vi.spyOn(runtime.api, 'getActivityOverview').mockResolvedValue(overview)
  const records = vi.spyOn(runtime.api, 'getActivityOverviewRecords').mockResolvedValue({ itemId: 'one', total: 1, offset: 0, limit: 25, hasMore: false, records: [{ id: 'record', recordedAt: null, kind: 'progress', description: 'Recorded position' }] })
  render(<MemoryRouter><LibraryRuntimeProvider runtime={runtime}><ActivityOverviewPage /></LibraryRuntimeProvider></MemoryRouter>)
  return { get, records }
}

describe('Activity', () => {
  it('uses backend totals, propagates shared filters, and preserves zero ratings', async () => {
    const { get, records } = setup()
    expect(await screen.findByText('42')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Drama/  }))
    expect(screen.getByText(/Saved rating 0\/10/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'books', from: expect.any(String), to: expect.any(String) })))
    fireEvent.click(screen.getByRole('button', { name: 'All time' }))
    await waitFor(() => expect(get).toHaveBeenLastCalledWith({ category: 'books', offset: '0', limit: '10' }))
    expect(screen.queryByRole('button', { name: 'Previous period' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show records for A title' }))
    expect(await screen.findByText('Recorded position')).toBeInTheDocument()
    expect(records).toHaveBeenCalledWith('one', { category: 'books', scope: 'activity', offset: '0', limit: '25' })
    expect(screen.getAllByText('Unknown date').length).toBeGreaterThan(0)
  })
  it('shows only the latest selected-period action in the collapsed row', async () => {
    const runtime = createLibraryRuntime('demo')
    const selected = { ...page.titles[0], recordCount: 2, latestRecordedAt: '2024-06-25T12:00:00Z', firstRecordedAt: '2024-06-01T12:00:00Z', records: [
      { id: 'latest', kind: 'progress' as const, description: 'Latest selected action', recordedAt: '2024-06-25T12:00:00Z' },
      { id: 'older', kind: 'progress' as const, description: 'Older selected action', recordedAt: '2024-06-01T12:00:00Z' },
    ] }
    vi.spyOn(runtime.api, 'getActivityOverview').mockResolvedValue({ ...overview, journal: { ...page, titles: [selected] } })
    render(<MemoryRouter><LibraryRuntimeProvider runtime={runtime}><ActivityOverviewPage /></LibraryRuntimeProvider></MemoryRouter>)
    const row = await screen.findByRole('button', { name: 'Show records for A title' })
    expect(row).toHaveTextContent('Latest selected action')
    expect(row).toHaveTextContent('2 records')
    expect(row).toHaveTextContent('Jun 25, 2024')
    expect(row).not.toHaveTextContent('Older selected action')
  })
  it('keeps journal and additions record queries separate for the same title', async () => {
    const { records } = setup()
    await screen.findByText('42')
    fireEvent.click(screen.getByRole('button', { name: 'Show records for A title' }))
    await screen.findByText('Recorded position')
    fireEvent.click(screen.getByRole('button', { name: /Also added to library/ }))
    const additions = document.querySelector('.activity-additions') as HTMLElement
    fireEvent.click(await within(additions).findByRole('button', { name: 'Show records for A title' }))
    await waitFor(() => expect(records).toHaveBeenCalledWith('one', expect.objectContaining({ scope: 'additions' })))
    expect(records).toHaveBeenCalledWith('one', expect.objectContaining({ scope: 'activity' }))
    expect(records).toHaveBeenCalledTimes(2)
  })
  it('browses the picker without committing until selection, and dismisses', async () => {
    const { get } = setup()
    await screen.findByText('42')
    expect(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByRole('group', { name: 'Media category' })).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    const trigger = screen.getByRole('button', { name: /^Choose month:/ })
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Choose month' })
    const calls = get.mock.calls.length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next calendar page' }))
    expect(get).toHaveBeenCalledTimes(calls)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    fireEvent.click(trigger)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Jan' }))
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(calls))
  })
})

describe('Activity recovery', () => {
  it('offers retry after a failed overview', async () => {
    const runtime = createLibraryRuntime('personal')
    runtime.queryClient.setDefaultOptions({ queries: { retry: false } })
    const get = vi.spyOn(runtime.api, 'getActivityOverview').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(overview)
    render(<MemoryRouter><LibraryRuntimeProvider runtime={runtime}><ActivityOverviewPage /></LibraryRuntimeProvider></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load activity')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('42')).toBeInTheDocument()
    expect(get).toHaveBeenCalledTimes(2)
  })
  it('explains an empty period without inventing figures', async () => {
    const runtime = createLibraryRuntime('demo')
    vi.spyOn(runtime.api, 'getActivityOverview').mockResolvedValue({ ...overview, journal: { ...page, total: 0, titles: [] }, genreCoverage: { ...overview.genreCoverage, eligibleTitleCount: 0, genres: [] } })
    render(<MemoryRouter><LibraryRuntimeProvider runtime={runtime}><ActivityOverviewPage /></LibraryRuntimeProvider></MemoryRouter>)
    expect(await screen.findByText(/No records for these filters/)).toBeInTheDocument()
    expect(screen.getByText(/No genre breakdown for these filters yet/)).toBeInTheDocument()
  })
})

describe('Activity continuation', () => {
  it('loads all exact records separately from the bounded preview', async () => {
    const runtime = createLibraryRuntime('demo')
    vi.spyOn(runtime.api, 'getActivityOverview').mockResolvedValue(overview)
    const records = vi.spyOn(runtime.api, 'getActivityOverviewRecords')
      .mockResolvedValueOnce({ itemId: 'one', total: 2, offset: 0, limit: 25, hasMore: true, records: [{ id: 'first', recordedAt: null, kind: 'progress', description: 'First exact record' }] })
      .mockResolvedValueOnce({ itemId: 'one', total: 2, offset: 1, limit: 25, hasMore: false, records: [{ id: 'second', recordedAt: null, kind: 'completion', description: 'Second exact record' }] })
    render(<MemoryRouter><LibraryRuntimeProvider runtime={runtime}><ActivityOverviewPage /></LibraryRuntimeProvider></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Show records for A title' }))
    expect(await screen.findByText('First exact record')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more records' }))
    expect(await screen.findByText('Second exact record')).toBeInTheDocument()
    expect(records).toHaveBeenLastCalledWith('one', expect.objectContaining({ offset: '1' }))
  })
})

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
