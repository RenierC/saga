import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { getFunctionName } from 'convex/server'
import type { ReactNode } from 'react'
import { AnimeRoute } from './AnimeRoutes'

const mocks = vi.hoisted(() => ({ send: vi.fn(), personal: vi.fn(), select: vi.fn(), tracking: vi.fn(), item: vi.fn(), action: vi.fn() }))

vi.mock('convex/react', () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) => getFunctionName(reference) === 'anime:updatePersonal' ? mocks.personal : mocks.send,
  useAction: () => mocks.action,
  usePaginatedQuery: (reference: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(reference)
    if (name === 'anime:list' || name === 'anime:activityFor' || name === 'runtime:categoryCountPage') return { results: [], status: 'Exhausted', loadMore: vi.fn() }
    throw new Error(`Unexpected paginated query ${name}`)
  },
  useQuery: (reference: Parameters<typeof getFunctionName>[0], args: { id?: string }) => {
    const name = getFunctionName(reference)
    if (name === 'runtime:categoryHasItems') return false
    if (name === 'runtime:resolveSelection') return args.id
    if (name === 'anime:get') return mocks.item(args.id) ?? { _id: args.id, title: args.id, year: null, totalEpisodes: 12, details: {}, detailsRevision: 0, source: null, coverUrl: null, rating: null, status: 'watchlist', note: '', revisit: null }
    if (name === 'anime:activityFor') return { page: [] }
    if (name === 'anime:search') return undefined
    if (name === 'anime:tracking') return mocks.tracking(args.id) ?? {
      tracked: true, revision: args.id === 'anime-a' ? 7 : 0,
      frontier: 0, marks: [], actions: [], completionCount: 0, explicitCompletionCount: 0,
      activeRun: { id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', activeSeasonKey: 'run-1:season:1' },
      runs: [{ id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', endedAt: null, active: true }],
    }
    throw new Error(`Unexpected query ${name}`)
  },
}))
vi.mock('@/components/CommandPalette/useCommandPalette', () => ({ useCommandPalette: () => ({ openCmdK: vi.fn() }), CommandPaletteProvider: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ setSelectedItemId: mocks.select, selectedItemId: null, viewMode: 'grid' }) }))
vi.mock('@/components/Layout', () => ({ Layout: ({ detailContent }: { detailContent: ReactNode }) => <>{detailContent}</> }))
vi.mock('@/components/GalleryPresentation', () => ({ GalleryResultsView: () => null }))
vi.mock('@/pages/BookDetailPresentation', () => ({ DetailPageFrame: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/ui/ActivityTimelineView', () => ({ ActivityTimelineView: () => null }))

function Fixture() {
  const navigate = useNavigate()
  return <><button onClick={() => navigate('/anime/anime-b')}>Open another anime</button><AnimeRoute /></>
}

function mount() {
  return render(<MemoryRouter initialEntries={['/anime/anime-a']}><Routes>
    <Route path="/anime/:id" element={<Fixture />} />
  </Routes></MemoryRouter>)
}

function advance() {
  fireEvent.click(screen.getByRole('button', { name: 'Mark episode 1 watched' }))
}

function accepted(send: Mock) {
  return send.mock.calls.map(([args]) => args as { id: string; command: { actionId: string; expectedRevision: number } })
}

beforeEach(() => { mocks.send.mockReset(); mocks.personal.mockReset(); mocks.select.mockReset(); mocks.tracking.mockReset(); mocks.item.mockReset(); mocks.action.mockReset() })

describe('Convex anime command lifecycle', () => {
  it('renders ready episode controls before tracking exists and sends the stable sequence', async () => {
    mocks.tracking.mockReturnValue({ revision: 0, frontier: 0, marks: [], actions: [], completionCount: 0, explicitCompletionCount: 0, activeRun: null, runs: [] })
    mocks.send.mockResolvedValue({ revision: 1 })
    mount()
    expect(screen.queryByRole('button', { name: 'Start watching' })).not.toBeInTheDocument()
    advance()
    await waitFor(() => expect(mocks.send).toHaveBeenCalledOnce())
    expect(accepted(mocks.send)[0]).toMatchObject({ command: { expectedRevision: 0, seasonKey: 'anime:main' } })
  })

  it('does not offer contextual Undo for a completion from an earlier visit', () => {
    mocks.tracking.mockReturnValue({ tracked: true, revision: 1, frontier: 0, marks: [], actions: [{ actionId: 'completed', type: 'log_completion', revision: 1 }], completionCount: 1, explicitCompletionCount: 1,
      activeRun: { id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', endedAt: null, activeSeasonKey: 'anime:main' }, runs: [] })
    mount()
    expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New viewing' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark episode 1 watched' })).toBeEnabled()
  })
  it('queues only one completion Undo when activated twice before a render', async () => {
    const projection = { tracked: true, revision: 0, frontier: 0, marks: [], actions: [] as Array<{actionId: string; type: string; revision: number}>, completionCount: 0, explicitCompletionCount: 0,
      activeRun: { id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', endedAt: null, activeSeasonKey: 'anime:main' }, runs: [] }
    mocks.tracking.mockReturnValue(projection)
    mocks.send.mockImplementation(({ command }) => {
      if (command.type === 'log_completion') {
        projection.actions.push({ actionId: command.actionId, type: command.type, revision: 1 })
        return Promise.resolve({ revision: 1 })
      }
      return new Promise(() => {})
    })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Log completion' }))
    const undo = await screen.findByRole('button', { name: 'Undo completion' })
    act(() => { undo.click(); undo.click() })
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2))
    expect(mocks.send.mock.calls.filter(([value]) => value.command.type === 'undo')).toHaveLength(1)
  })

  it('queues distinct rapid advances with distinct IDs and the last accepted revision', async () => {
    mocks.send.mockResolvedValueOnce({ revision: 8 }).mockResolvedValueOnce({ revision: 9 })
    mount()
    advance()
    advance()
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2))
    const [first, second] = accepted(mocks.send)
    expect(first.id).toBe('anime-a')
    expect(first.command.expectedRevision).toBe(7)
    expect(second.command.expectedRevision).toBe(8)
    expect(second.command.actionId).not.toBe(first.command.actionId)
  })

  it('retries the same failed intent without generating another action ID', async () => {
    mocks.send.mockRejectedValueOnce(new Error('Temporary write failure')).mockResolvedValueOnce({ revision: 8 })
    mount()
    advance()
    fireEvent.click(await screen.findByRole('button', { name: 'Retry last action' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2))
    expect(accepted(mocks.send)[1]).toEqual(accepted(mocks.send)[0])
  })

  it('isolates another anime from an outstanding write and its revision', async () => {
    let resolveFirst!: (value: { revision: number }) => void
    mocks.send.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ revision: 1 }).mockResolvedValueOnce({ revision: 2 })
    mount()
    advance()
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Open another anime' }))
    advance()
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2))
    expect(accepted(mocks.send)[1]).toMatchObject({ id: 'anime-b', command: { expectedRevision: 0 } })
    await act(async () => { resolveFirst({ revision: 8 }) })
    advance()
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3))
    expect(accepted(mocks.send)[2]).toMatchObject({ id: 'anime-b', command: { expectedRevision: 1 } })
  })
})


describe('Convex anime personal details', () => {
  it('allocates a fresh intent when a successful personal change is later repeated', async () => {
    const item = { _id: 'anime-a', title: 'Anime', year: null, totalEpisodes: 12, details: {}, detailsRevision: 0, source: null, coverUrl: null, rating: null, status: 'watchlist', note: '', revisit: null as boolean | null }
    mocks.item.mockReturnValue(item); mocks.personal.mockResolvedValue({})
    const view = mount(); const select = screen.getByLabelText('Would watch again?')
    fireEvent.change(select, { target: { value: 'yes' } })
    await waitFor(() => expect(mocks.personal).toHaveBeenCalledTimes(1))
    item.revisit = true; view.rerender(<MemoryRouter initialEntries={['/anime/anime-a']}><Routes><Route path="/anime/:id" element={<Fixture />} /></Routes></MemoryRouter>)
    fireEvent.change(select, { target: { value: 'unknown' } })
    await waitFor(() => expect(mocks.personal).toHaveBeenCalledTimes(2))
    item.revisit = null; view.rerender(<MemoryRouter initialEntries={['/anime/anime-a']}><Routes><Route path="/anime/:id" element={<Fixture />} /></Routes></MemoryRouter>)
    fireEvent.change(select, { target: { value: 'yes' } })
    await waitFor(() => expect(mocks.personal).toHaveBeenCalledTimes(3))
    expect(mocks.personal.mock.calls[0][0].change).toEqual(mocks.personal.mock.calls[2][0].change)
    expect(mocks.personal.mock.calls[0][0].intentId).not.toBe(mocks.personal.mock.calls[2][0].intentId)
  })
  it('uses watch logging rather than episode controls for an anime movie', async () => {
    mocks.item.mockReturnValue({ _id: 'anime-a', title: 'Movie', year: null, totalEpisodes: 1, details: { animeType: 'movie' }, detailsRevision: 0, source: null, coverUrl: null, rating: null, status: 'watchlist', note: '', revisit: null })
    mocks.send.mockResolvedValue({ revision: 8 }); mount()
    expect(screen.queryByRole('button', { name: /Mark episode/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Log watch' }))
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ command: expect.objectContaining({ type: 'log_completion' }) })))
  })
})
