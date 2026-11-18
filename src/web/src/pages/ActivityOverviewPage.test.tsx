import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'
import { ActivityOverviewPage } from './ActivityOverviewPage'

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
