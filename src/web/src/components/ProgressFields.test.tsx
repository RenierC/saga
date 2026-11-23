import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render as rtlRender, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnimeProgressField, BookProgressField } from './ProgressFields'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'

const { mutateAsync } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
}))

vi.mock('@/lib/queryhooks', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/queryhooks')>(),
  useProgressUpdate: () => ({ mutateAsync }),
}))

const runtime = createLibraryRuntime('demo')
const tvMazeEpisodes = vi.spyOn(runtime.api, 'tvMazeEpisodes')
const tvMazeSearchEpisodes = vi.spyOn(runtime.api, 'tvMazeSearchEpisodes')
const tvMazeSeasons = vi.spyOn(runtime.api, 'tvMazeSeasons')
const getTracking = vi.spyOn(runtime.api, 'getTracking')
const executeTrackingCommand = vi.spyOn(runtime.api, 'executeTrackingCommand')

function animeProjection(legacyEpisode: number, actionId?: string) {
  const watched = actionId !== undefined
  const action = watched ? { id: 'receipt-1', actionId, type: 'mark_next', revision: 1, recordedAt: '2026-01-01T00:00:00.000Z', occurredAt: null, payload: { seasonKey: 'anime:main', episode: 1, additions: [1], removals: [] }, reversesActionId: null } : null
  return {
    tracked: watched, category: 'anime' as const, revision: watched ? 1 : 0,
    activeRun: watched ? { id: 'run-1', sequence: 1, startedAt: '2026-01-01', activeSeasonKey: 'anime:main' } : null,
    runs: watched ? [{ id: 'run-1', sequence: 1, startedAt: '2026-01-01', endedAt: null, active: true }] : [], marks: watched ? [{ seasonKey: 'anime:main', episodeNumber: 1 }] : [],
    watchedCount: watched ? 1 : 0, frontier: watched ? 1 : 0,
    legacyPosition: { season: null, episode: legacyEpisode }, completionCount: 0,
    explicitCompletionCount: 0, actions: action ? [action] : [],
  }
}

function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: ({ children }) => (
    <StrictMode><LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider></StrictMode>
  ) })
}

beforeEach(() => {
  runtime.queryClient.clear()
  mutateAsync.mockReset().mockResolvedValue({})
  tvMazeEpisodes.mockReset().mockResolvedValue({ episodes: [] })
  tvMazeSearchEpisodes.mockReset()
  tvMazeSeasons.mockReset()
  getTracking.mockReset().mockResolvedValue(animeProjection(3))
  executeTrackingCommand.mockReset()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('BookProgressField', () => {
  it('opens a direct page editor and saves only changed page progress', async () => {
    const user = userEvent.setup()
    render(<BookProgressField itemId="book-1" details={{ currentPage: 42, totalPages: 300, currentChapter: 3, totalChapters: 12 }} />)
    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    expect(input).toHaveValue('42')
    await user.clear(input)
    await user.type(input, '148{Enter}')
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ itemId: 'book-1', category: 'books', currentPage: 148 }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit current page, 148 of 300' })).toBeInTheDocument())
    expect(mutateAsync).toHaveBeenCalledOnce()
  })

  it('allows unknown totals and Escape discards an edit without a write', async () => {
    const user = userEvent.setup()
    render(<BookProgressField itemId="book-1" details={{ currentPage: 4, totalPages: null }} />)
    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    await user.clear(input); await user.type(input, '0{Escape}')
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('does not save an unchanged page, including the displayed fallback for an unknown saved page', async () => {
    const user = userEvent.setup()
    render(<BookProgressField itemId="book-unknown" details={{ currentPage: null, totalPages: null }} />)

    await user.click(screen.getByRole('button', { name: 'Edit current page, 0' }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    expect(input).toHaveValue('0')
    await user.keyboard('{Enter}')

    expect(mutateAsync).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Edit current page, 0' })).toHaveFocus()
  })

  it.each(['resolve', 'reject'] as const)('ignores a deferred %s after switching to another item', async outcome => {
    const user = userEvent.setup()
    const save = deferred<unknown>()
    mutateAsync.mockReturnValueOnce(save.promise)
    const view = render(<BookProgressField itemId="book-old" details={{ currentPage: 2, totalPages: null }} />)

    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    await user.clear(input)
    await user.type(input, '9{Enter}')
    expect(mutateAsync).toHaveBeenCalledWith({ itemId: 'book-old', category: 'books', currentPage: 9 })

    view.rerender(<BookProgressField itemId="book-current" details={{ currentPage: 17, totalPages: 240 }} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit current page, 17 of 240' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const currentInput = screen.getByRole('textbox', { name: 'Current page' })
    expect(currentInput).toHaveValue('17')

    await act(async () => {
      if (outcome === 'resolve') save.resolve({})
      else save.reject(new Error('stale failure'))
      await save.promise.catch(() => undefined)
    })

    expect(screen.getByRole('textbox', { name: 'Current page' })).toHaveValue('17')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mutateAsync).toHaveBeenCalledOnce()
  })

  it('keeps a newer draft when the current item save resolves', async () => {
    const user = userEvent.setup()
    const save = deferred<unknown>()
    mutateAsync.mockReturnValueOnce(save.promise)
    render(<BookProgressField itemId="book-1" details={{ currentPage: 10, totalPages: null }} />)

    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    await user.clear(input)
    await user.type(input, '20{Enter}')
    expect(mutateAsync).toHaveBeenCalledOnce()

    await user.clear(input)
    await user.type(input, '30')
    await act(async () => {
      save.resolve({})
      await save.promise
    })

    expect(screen.getByRole('textbox', { name: 'Current page' })).toHaveValue('30')
    expect(screen.getByRole('textbox', { name: 'Current page' })).toBeInTheDocument()
  })

  it('invalidates a pending save when the presentation unmounts', async () => {
    const user = userEvent.setup()
    const save = deferred<unknown>()
    mutateAsync.mockReturnValueOnce(save.promise)
    const view = render(<BookProgressField itemId="book-1" details={{ currentPage: 1, totalPages: null }} />)

    await user.click(screen.getByRole('button', { name: /Edit current page/ }))
    const input = screen.getByRole('textbox', { name: 'Current page' })
    await user.clear(input)
    await user.type(input, '2{Enter}')
    expect(mutateAsync).toHaveBeenCalledOnce()

    view.unmount()
    await act(async () => {
      save.resolve({})
      await save.promise
    })
    expect(mutateAsync).toHaveBeenCalledOnce()
  })
})

describe('AnimeProgressField', () => {
  it('makes no provider request for providerless anime, including StrictMode effect replay', async () => {
    render(<AnimeProgressField itemId="fictional" details={{ episode: 3, totalEpisodes: 12 }} itemTitle="A fictional title" />)
    expect(await screen.findByText('Episode 0 of 12')).toBeInTheDocument()
    expect(screen.getByText('Saved position · E3 (legacy)')).toBeInTheDocument()
    expect(executeTrackingCommand).not.toHaveBeenCalled()
    expect(mutateAsync).not.toHaveBeenCalled()
    expect(tvMazeSearchEpisodes).not.toHaveBeenCalled()
    expect(tvMazeEpisodes).not.toHaveBeenCalled()
    expect(tvMazeSeasons).not.toHaveBeenCalled()
  })

  it('keeps local episode progress independent of legacy AniList IDs', async () => {
    const user = userEvent.setup()
    getTracking.mockResolvedValue(animeProjection(3))
    executeTrackingCommand.mockImplementation(async (_id, command) => {
      const projection = animeProjection(3, command.actionId)
      return { projection, action: projection.actions[0]!, replayed: false }
    })
    render(<AnimeProgressField itemId="anime-1" details={{ episode: 3, totalEpisodes: 1 }} externalIds={[{ source: 'anilist', externalId: '7' }]} />)

    expect(await screen.findByText('Episode 0 of 1')).toBeInTheDocument()
    expect(screen.getByText('Saved position · E3 (legacy)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Episodes' }))
    expect(executeTrackingCommand).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Mark episode 1 watched' }))
    await waitFor(() => expect(executeTrackingCommand).toHaveBeenCalledOnce())
    expect(executeTrackingCommand).toHaveBeenCalledWith('anime-1', expect.objectContaining({ type: 'mark_next', expectedRevision: 0, actionId: expect.any(String) }))
    expect(await screen.findByText('Episode 1 of 1')).toBeInTheDocument()
    expect(screen.getByText('Saved position · E3 (legacy)')).toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
    expect(tvMazeEpisodes).not.toHaveBeenCalled()
    expect(tvMazeSearchEpisodes).not.toHaveBeenCalled()
    expect(tvMazeSeasons).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Mark episode 2 watched' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Mark episode 2 watched' }))
    expect(executeTrackingCommand).toHaveBeenCalledOnce()
  })
})
