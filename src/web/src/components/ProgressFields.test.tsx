import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render as rtlRender, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnimeProgressField, BookProgressField, SeriesProgressField } from './ProgressFields'
import { createLibraryRuntime, LibraryRuntimeProvider } from '@/lib/libraryRuntime'

const { mutateAsync } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
}))

vi.mock('@/lib/queryhooks', () => ({
  useProgressUpdate: () => ({ mutateAsync }),
}))

const runtime = createLibraryRuntime('demo')
const tvMazeEpisodes = vi.spyOn(runtime.api, 'tvMazeEpisodes')
const tvMazeSearchEpisodes = vi.spyOn(runtime.api, 'tvMazeSearchEpisodes')

function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: ({ children }) => (
    <StrictMode><LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider></StrictMode>
  ) })
}

beforeEach(() => {
  mutateAsync.mockReset().mockResolvedValue({})
  tvMazeEpisodes.mockReset().mockResolvedValue({ episodes: [] })
  tvMazeSearchEpisodes.mockReset()
})

describe('BookProgressField', () => {
  it('keeps the chapter guide behind compact disclosure and marks the current choice', async () => {
    const user = userEvent.setup()
    render(<BookProgressField itemId="book-1" details={{ currentChapter: 3, totalChapters: 12, currentPage: 42, totalPages: 300 }} />)

    expect(screen.getByText('Chapter')).toBeInTheDocument()
    expect(screen.getByText('3 / 12')).toBeInTheDocument()
    expect(screen.queryByText(/Chapters/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Chapter\s*3\s*\/\s*12/ }))

    expect(screen.getByText(/Chapters/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '3', pressed: true })).toHaveAttribute('aria-current', 'step')
  })

  it('persists the exact book payload and disables both known boundaries', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<BookProgressField itemId="book-1" details={{ currentChapter: 1, totalChapters: 12 }} />)

    expect(screen.getByRole('button', { name: 'Decrease chapter' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Increase chapter' }))
    expect(mutateAsync).toHaveBeenCalledWith({
      itemId: 'book-1', category: 'books', currentPage: 0, currentChapter: 2, totalChapters: 12,
    })

    mutateAsync.mockClear()
    rerender(<BookProgressField itemId="book-1" details={{ currentChapter: 12, totalChapters: 12 }} />)
    expect(screen.getByRole('button', { name: 'Increase chapter' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Increase chapter' }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })
})

describe('SeriesProgressField', () => {
  const providerEpisodes = {
    episodes: [
      { id: 1, airdate: null, season: 1, number: 1, name: 'Pilot' },
      { id: 2, airdate: null, season: 1, number: 2, name: 'Second' },
      { id: 3, airdate: null, season: 2, number: 1, name: 'Return' },
      { id: 4, airdate: null, season: 2, number: 2, name: 'Finale' },
    ],
  }

  it('uses compact disclosure, unions provider and detail seasons, and persists tab changes', async () => {
    tvMazeEpisodes.mockResolvedValue(providerEpisodes)
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 1, totalSeasons: 4, totalEpisodes: 99 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)

    expect(screen.queryByText('Episodes')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Episode · S1/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'S4' })).toBeInTheDocument())
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.queryByText(/1 \/ 99/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'S2 2eps' }))
    expect(mutateAsync).toHaveBeenCalledWith({ itemId: 'series-1', category: 'series', season: 2, episode: 1 })
  })

  it('moves forward and backward across known season boundaries', async () => {
    tvMazeEpisodes.mockResolvedValue(providerEpisodes)
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 2 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)
    await user.click(screen.getByRole('button', { name: /Episode · S1/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Increase episode/ })).toBeEnabled())

    await user.click(screen.getByRole('button', { name: /Increase episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 2, episode: 1 })
    await user.click(screen.getByRole('button', { name: /Decrease episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 2 })
  })

  it('steps through non-contiguous provider episode numbers and indexes the guide by position', async () => {
    tvMazeEpisodes.mockResolvedValue({
      episodes: [
        { id: 1, airdate: null, season: 1, number: 1, name: 'Pilot' },
        { id: 5, airdate: null, season: 1, number: 3, name: 'Special' },
        { id: 6, airdate: null, season: 1, number: 7, name: 'Finale' },
      ],
    })
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 1 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)
    await user.click(screen.getByRole('button', { name: /Episode · S1/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Increase episode/ })).toBeEnabled())

    await user.click(screen.getByRole('button', { name: /Increase episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 3 })
    expect(screen.getByRole('button', { name: '3', pressed: true })).toHaveAttribute('aria-current', 'step')

    await user.click(screen.getByRole('button', { name: /Increase episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 7 })
    await user.click(screen.getByRole('button', { name: /Decrease episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 3 })
  })

  it('uses adjacent known episodes for off-guide values and stops at the final known episode', async () => {
    tvMazeEpisodes.mockResolvedValue({
      episodes: [
        { id: 1, airdate: null, season: 1, number: 1, name: 'Pilot' },
        { id: 5, airdate: null, season: 1, number: 3, name: 'Special' },
      ],
    })
    const user = userEvent.setup()
    const { rerender } = render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 2 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)
    await user.click(screen.getByRole('button', { name: /Episode · S1/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Decrease episode/ })).toBeEnabled())

    await user.click(screen.getByRole('button', { name: /Decrease episode/ }))
    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 1 })

    mutateAsync.mockClear()
    rerender(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 4 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Increase episode/ })).toBeDisabled())
    await user.click(screen.getByRole('button', { name: /Increase episode/ }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('marks known earlier episodes watched when progress is off the guide', async () => {
    tvMazeEpisodes.mockResolvedValue({
      episodes: [
        { id: 1, airdate: null, season: 1, number: 1, name: 'Pilot' },
        { id: 5, airdate: null, season: 1, number: 3, name: 'Special' },
        { id: 6, airdate: null, season: 1, number: 7, name: 'Finale' },
      ],
    })
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 4 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)

    await user.click(screen.getByRole('button', { name: /Episode · S1/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument())

    expect(screen.getByRole('button', { name: '1' })).toHaveClass('bg-primary/60')
    expect(screen.getByRole('button', { name: '3' })).toHaveClass('bg-primary/60')
    expect(screen.getByRole('button', { name: '7' })).toHaveClass('bg-secondary/40')
  })

  it('includes the current season and decrements from an unGuided season to the prior known boundary', async () => {
    tvMazeEpisodes.mockResolvedValue({ episodes: providerEpisodes.episodes.slice(0, 2) })
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 2, episode: 1, totalSeasons: 2 }} externalIds={[{ source: 'tvmaze', externalId: 'show-1' }]} />)

    await user.click(screen.getByRole('button', { name: /Episode · S2/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'S2' })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Decrease episode/ })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /Decrease episode/ }))

    expect(mutateAsync).toHaveBeenLastCalledWith({ itemId: 'series-1', category: 'series', season: 1, episode: 2 })
  })

  it('uses the single-season detail total to disable the final episode boundary', async () => {
    const user = userEvent.setup()
    render(<SeriesProgressField itemId="series-1" details={{ season: 1, episode: 3, totalSeasons: 1, totalEpisodes: 3 }} />)

    expect(screen.getByText('3 / 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Increase episode/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Increase episode/ }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })
})

describe('AnimeProgressField', () => {
  it('makes no provider request for providerless anime, including StrictMode effect replay', async () => {
    render(<AnimeProgressField itemId="fictional" details={{ episode: 3, totalEpisodes: 12 }} itemTitle="A fictional title" />)
    await waitFor(() => expect(screen.getByText('3 / 12')).toBeInTheDocument())
    expect(tvMazeSearchEpisodes).not.toHaveBeenCalled()
    expect(tvMazeEpisodes).not.toHaveBeenCalled()
  })

  it('keeps local episode progress independent of legacy AniList IDs', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<AnimeProgressField itemId="anime-1" details={{ episode: 1, totalEpisodes: 3 }} externalIds={[{ source: 'anilist', externalId: '7' }]} />)

    expect(screen.queryByText(/Episode guide/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decrease episode' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Increase episode' }))
    expect(mutateAsync).toHaveBeenCalledWith({ itemId: 'anime-1', category: 'anime', episode: 2 })
    expect(tvMazeEpisodes).not.toHaveBeenCalled()
    expect(tvMazeSearchEpisodes).not.toHaveBeenCalled()

    mutateAsync.mockClear()
    rerender(<AnimeProgressField itemId="anime-1" details={{ episode: 3, totalEpisodes: 3 }} externalIds={[{ source: 'anilist', externalId: '7' }]} />)
    expect(screen.getByRole('button', { name: 'Increase episode' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Increase episode' }))
    expect(mutateAsync).not.toHaveBeenCalled()
  })
})
