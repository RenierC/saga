import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({
  refs: { start: 'activity.start', status: 'activity.status', overview: 'activity.overview', titleRecords: 'activity.titleRecords', genreTitles: 'activity.genreTitles' },
  start: vi.fn(), useQuery: vi.fn(), useLibraryRuntime: vi.fn(), session: { library: 'demo', isCurrent: () => true }, visibleCategories: ['anime', 'movies', 'series', 'books', 'games'],
}))
vi.mock('../../../../convex/_generated/api', () => ({ api: { activityOverview: mocks.refs } }))
vi.mock('convex/react', () => ({ useMutation: () => mocks.start, useQuery: mocks.useQuery }))
vi.mock('@/lib/LibrarySession', () => ({ useLibrarySession: () => mocks.session }))
vi.mock('@/lib/CategoryPreferences', () => ({ useCategoryPreferences: () => ({ visibleCategories: mocks.visibleCategories }) }))
vi.mock('@/lib/libraryRuntime', () => ({ useLibraryRuntime: mocks.useLibraryRuntime }))
vi.mock('./BooksContext', () => ({ useBooksPort: () => ({ books: [] }) }))
vi.mock('./ConvexLayout', () => ({ ConvexLayout: ({ overrideContent }: { overrideContent: unknown }) => overrideContent }))

import { ActivityOverviewRoute } from './ActivityOverviewRoute'

afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.visibleCategories = ['anime', 'movies', 'series', 'books', 'games'] })

function envelope(page: string, items: unknown[], total = items.length) {
  return {
    status: 'ready', revision: 4,
    period: { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z', basis: 'recordedAt', category: null },
    totals: { progressRecords: 4, completionLogs: 2, completedStatusRecords: 1, episodeMarksAdded: 3, additions: 1 },
    appreciation: { ratedCount: 0, unratedCount: 0, meanRating: null },
    genreCoverage: { basis: 'retained episode marks, completion evidence, and positive recorded positions', eligibleTitleCount: 0, missingGenreTitleCount: 0 },
    page: { kind: page, total, items, hasMore: false, cursor: null },
  }
}

function queryFixtures() {
  mocks.useQuery.mockImplementation((ref: string, args: unknown) => {
    if (args === 'skip') return undefined
    if (ref === mocks.refs.status) return { status: 'ready', revision: 4, current: true, retryable: false }
    if (ref === mocks.refs.overview && typeof args === 'object' && args !== null) {
      const { page } = args as { page: string }
      if (page === 'journal') return envelope(page, [{ itemId: 'item-1', title: 'Saved title', category: 'books', coverImage: null, rating: 0, records: [], recordCount: 2, latestRecordedAt: null, firstRecordedAt: null, summary: 'Recorded activity', counts: {} }], 1)
      if (page === 'additions') {
        const items = ['Added one', 'Added two'].map((title, index) => ({ itemId: `addition-${index}`, title, category: 'books', coverImage: null, rating: null, records: [], recordCount: 0, latestRecordedAt: null, firstRecordedAt: null, summary: 'Added', counts: {} }))
        return envelope(page, items, items.length)
      }
      if (page === 'genres') return envelope(page, [{ key: 'drama', genre: 'Drama', titleCount: 1, appreciation: { ratedCount: 0, unratedCount: 1, meanRating: null } }], 1)
      return envelope(page, [], 0)
    }
    if (ref === mocks.refs.titleRecords) return { status: 'ready', itemId: 'item-1', total: 1, hasMore: false, cursor: null, records: [{ id: 'history-1', recordedAt: null, kind: 'progress', description: 'Recorded progress', context: {} }] }
    if (ref === mocks.refs.genreTitles) return { status: 'ready', genre: 'Drama', titleCount: 1, hasMore: false, cursor: null, titles: [{ itemId: 'genre-item-1', title: 'Genre book', category: 'books', coverImage: null, rating: null }] }
    return undefined
  })
}

describe('Convex Activity route', () => {
  beforeEach(() => {
    mocks.start.mockResolvedValue({ jobId: 'job-1', revision: 4, status: 'preparing' })
    mocks.useLibraryRuntime.mockImplementation(() => { throw new Error('legacy runtime must not be used') })
  })

  it('binds the accepted Activity controls to generated Convex references without legacy runtime', async () => {
    queryFixtures()
    render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    expect(await screen.findByText('Saved title')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Also added to library (2)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show records for Saved title' }))
    expect(await screen.findByText('Recorded progress')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View title' })).toHaveAttribute('href', '/books/item-1')
    fireEvent.click(screen.getByRole('button', { name: /Drama/ }))
    expect(await screen.findByText('Genre book')).toBeInTheDocument()
    expect(mocks.start).toHaveBeenCalledWith({ categories: ['anime', 'movies', 'series', 'books', 'games'], from: expect.any(String), to: expect.any(String) })
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(mocks.start).toHaveBeenLastCalledWith({ categories: ['anime', 'movies', 'series', 'books', 'games'], category: 'books', from: expect.any(String), to: expect.any(String) }))
    expect(mocks.useLibraryRuntime).not.toHaveBeenCalled()
  })

  it('removes hidden categories and masks the previous complete result while a narrower job starts', async () => {
    queryFixtures()
    mocks.start.mockResolvedValueOnce({ jobId: 'job-initial', revision: 4, status: 'ready' })
      .mockImplementationOnce(() => new Promise(() => {}))
    const view = render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    expect(await screen.findByText('Saved title')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(mocks.start).toHaveBeenLastCalledWith({ categories: ['anime', 'movies', 'series', 'books', 'games'], category: 'books', from: expect.any(String), to: expect.any(String) }))

    mocks.visibleCategories = ['anime', 'movies', 'series', 'games']
    view.rerender(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    await waitFor(() => expect(mocks.start).toHaveBeenLastCalledWith({ categories: ['anime', 'movies', 'series', 'games'], from: expect.any(String), to: expect.any(String) }))
    expect(screen.queryByRole('button', { name: 'Books' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Saved title')).not.toBeInTheDocument()
    expect(screen.queryByText('4')).not.toBeInTheDocument()
    expect(screen.getByText('Loading activity…')).toBeInTheDocument()

    mocks.visibleCategories = ['anime', 'movies', 'series', 'books', 'games']
    view.rerender(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    await waitFor(() => expect(mocks.start).toHaveBeenLastCalledWith({ categories: ['anime', 'movies', 'series', 'books', 'games'], from: expect.any(String), to: expect.any(String) }))
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('clears stale accumulated pages and starts a current job when status.current becomes false', async () => {
    let stale = false
    mocks.start.mockResolvedValueOnce({ jobId: 'job-stale', revision: 4, status: 'ready' })
      .mockResolvedValueOnce({ jobId: 'job-current', revision: 5, status: 'ready' })
    mocks.useQuery.mockImplementation((ref: string, args: unknown) => {
      if (args === 'skip') return undefined
      if (ref === mocks.refs.status) {
        const jobId = (args as { jobId: string }).jobId
        return jobId === 'job-stale' && stale
          ? { status: 'preparing', revision: 4, current: false, retryable: true }
          : { status: 'ready', revision: jobId === 'job-current' ? 5 : 4, current: true, retryable: false }
      }
      if (ref === mocks.refs.overview && typeof args === 'object' && args !== null) {
        const { page, jobId } = args as { page: string; jobId: string }
        if (page === 'journal') return { ...envelope(page, [{ itemId: 'item-1', title: jobId === 'job-stale' ? 'Old snapshot title' : 'Current snapshot title', category: 'books', coverImage: null, rating: 0, records: [], recordCount: 1, latestRecordedAt: null, firstRecordedAt: null, summary: 'Recorded activity', counts: {} }], 1), revision: jobId === 'job-current' ? 5 : 4 }
        if (page === 'additions') return { ...envelope(page, [], 0), revision: jobId === 'job-current' ? 5 : 4 }
        return { ...envelope(page, [], 0), revision: jobId === 'job-current' ? 5 : 4 }
      }
      return undefined
    })
    const view = render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    expect(await screen.findByText('Old snapshot title')).toBeInTheDocument()
    stale = true
    view.rerender(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Old snapshot title')).not.toBeInTheDocument()
    expect(await screen.findByText('Current snapshot title')).toBeInTheDocument()
    const requestedJobs = mocks.useQuery.mock.calls.flatMap(([, args]) => typeof args === 'object' && args !== null && 'jobId' in args ? [(args as { jobId: string }).jobId] : [])
    expect(requestedJobs).toContain('job-current')
  })

  it('accumulates journal pages using only the server-issued cursor for the current job', async () => {
    mocks.useQuery.mockImplementation((ref: string, args: unknown) => {
      if (args === 'skip') return undefined
      if (ref === mocks.refs.status) return { status: 'ready', revision: 4, current: true, retryable: false }
      if (ref === mocks.refs.overview && typeof args === 'object' && args !== null) {
        const { page, cursor } = args as { page: string; cursor?: string }
        if (page === 'journal') {
          const items = cursor === 'opaque-journal-next' ? [{ itemId: 'item-2', title: 'Second title', category: 'books', coverImage: null, rating: null, records: [], recordCount: 1, latestRecordedAt: null, firstRecordedAt: null, summary: 'Recorded activity', counts: {} }] : [{ itemId: 'item-1', title: 'First title', category: 'books', coverImage: null, rating: null, records: [], recordCount: 1, latestRecordedAt: null, firstRecordedAt: null, summary: 'Recorded activity', counts: {} }]
          return { ...envelope(page, items, 2), page: { kind: 'journal', total: 2, items, hasMore: !cursor, cursor: cursor ? null : 'opaque-journal-next' } }
        }
        return envelope(page, [], 0)
      }
      return undefined
    })
    render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    expect(await screen.findByText('First title')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 titles')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Second title')).toBeInTheDocument()
    expect(screen.getByText('2 of 2 titles')).toBeInTheDocument()
    expect(mocks.useQuery.mock.calls.some(([ref, args]) => ref === mocks.refs.overview && (args as { cursor?: string })?.cursor === 'opaque-journal-next')).toBe(true)
  })

  it('catches a thrown Convex query error and retries the Activity subtree', async () => {
    queryFixtures()
    const query = mocks.useQuery.getMockImplementation()!
    let fail = true
    mocks.useQuery.mockImplementation((ref: string, args: unknown) => {
      if (fail && ref === mocks.refs.overview && typeof args === 'object' && args !== null && (args as { page?: string }).page === 'journal') throw new Error('temporary query failure')
      return query(ref, args)
    })
    render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Activity data')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Saved title')).toBeInTheDocument()
    expect(mocks.useLibraryRuntime).not.toHaveBeenCalled()
  })

  it('ignores a late start from an obsolete filter generation', async () => {
    let resolveFirst!: (value: { jobId: string; revision: number; status: 'ready' }) => void
    mocks.start.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ jobId: 'job-books', revision: 4, status: 'ready' })
    queryFixtures()
    render(<MemoryRouter><ActivityOverviewRoute /></MemoryRouter>)
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(2))
    resolveFirst({ jobId: 'job-old', revision: 4, status: 'ready' })
    await waitFor(() => expect(screen.getByText('Saved title')).toBeInTheDocument())
    const usedJobIds = mocks.useQuery.mock.calls
      .filter(([, args]) => typeof args === 'object' && args !== null && 'jobId' in args)
      .map(([, args]) => (args as { jobId: string }).jobId)
    expect(usedJobIds).not.toContain('job-old')
    expect(usedJobIds).toContain('job-books')
  })
})
