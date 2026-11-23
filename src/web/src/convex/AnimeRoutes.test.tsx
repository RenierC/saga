import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { getFunctionName } from 'convex/server'
import type { ReactNode } from 'react'
import { AnimeRoute } from './AnimeRoutes'

const mocks = vi.hoisted(() => ({ send: vi.fn(), select: vi.fn(), tracking: vi.fn() }))

vi.mock('convex/react', () => ({
  useMutation: () => mocks.send,
  usePaginatedQuery: (reference: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(reference)
    if (name === 'anime:list' || name === 'anime:activityFor') return { results: [], status: 'Exhausted', loadMore: vi.fn() }
    throw new Error(`Unexpected paginated query ${name}`)
  },
  useQuery: (reference: Parameters<typeof getFunctionName>[0], args: { id?: string }) => {
    const name = getFunctionName(reference)
    if (name === 'anime:get') return { title: args.id, year: null, totalEpisodes: 12 }
    if (name === 'anime:activityFor') return { page: [] }
    if (name === 'anime:tracking') return mocks.tracking(args.id) ?? {
      revision: args.id === 'anime-a' ? 7 : 0,
      frontier: 0, marks: [], actions: [], completionCount: 0, explicitCompletionCount: 0,
      activeRun: { id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', activeSeasonKey: 'run-1:season:1' },
      runs: [{ id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', endedAt: null, active: true }],
    }
    throw new Error(`Unexpected query ${name}`)
  },
}))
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

beforeEach(() => { mocks.send.mockReset(); mocks.select.mockReset(); mocks.tracking.mockReset() })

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

  it('keeps completion Undo visible after a completed run', () => {
    mocks.tracking.mockReturnValue({ revision: 1, frontier: 0, marks: [], actions: [{ actionId: 'completed', type: 'log_completion', revision: 1 }], completionCount: 1, explicitCompletionCount: 1,
      activeRun: { id: 'run-1', sequence: 1, startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-02T00:00:00.000Z', activeSeasonKey: 'anime:main' }, runs: [] })
    mount()
    expect(screen.getByRole('button', { name: 'Undo completion' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'New viewing' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Mark episode 1 watched' })).toBeDisabled()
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
