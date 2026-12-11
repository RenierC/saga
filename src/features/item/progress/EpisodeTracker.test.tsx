import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '@convex/_generated/dataModel'
import type { ItemDoc } from '../facts'
import { useEpisodes } from './episodes'
import { EpisodeTracker as Tracker, NextEpisodeButton } from './EpisodeTracker'

type Viewing = {
  number: number
  season: number
  startedAt: number
  canUndo: boolean
  marks: { season: number; ranges: { from: number; to: number }[] }[]
} | null
const state = vi.hoisted(() => ({ viewing: null as unknown, send: vi.fn(), guide: vi.fn() }))
vi.mock('convex/react', () => ({
  useQuery: () => state.viewing,
  useMutation: () => state.send,
  useAction: () => state.guide,
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

/** The tracker and, as on phones, the strip's +1, both on one `useEpisodes`. */
function EpisodeTracker({ item, phone = false }: { item: ItemDoc; phone?: boolean }) {
  const episodes = useEpisodes(item)
  if (!episodes) return null
  return (
    <>
      {phone && <NextEpisodeButton episodes={episodes} />}
      <Tracker episodes={episodes} phone={phone} />
    </>
  )
}

const id = 'item-1' as Id<'items'>
const item = (category: 'series' | 'anime', details: object = {}, tvmaze = false) =>
  ({
    _id: id,
    category,
    details: { category, ...details },
    source: tvmaze ? { provider: 'tvmaze', id: '1' } : null,
  }) as unknown as ItemDoc
const watched = (marks: Record<number, [number, number][]>, extra: { canUndo?: boolean; season?: number } = {}) => {
  state.viewing = {
    number: 1,
    season: extra.season ?? 1,
    startedAt: 0,
    canUndo: extra.canUndo ?? false,
    marks: Object.entries(marks).map(([season, ranges]) => ({
      season: Number(season),
      ranges: ranges.map(([from, to]) => ({ from, to })),
    })),
  } satisfies Viewing
}
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element)
  })
}

beforeEach(() => {
  state.send.mockReset().mockResolvedValue(null)
  state.guide.mockReset().mockResolvedValue({
    seasons: [
      { season: 1, episodeOrder: 3 },
      { season: 2, episodeOrder: 2 },
    ],
    episodes: [
      { season: 1, number: 1, name: 'Pilot' },
      { season: 1, number: 2, name: 'Two' },
      { season: 1, number: 3, name: 'Three' },
      { season: 2, number: 1, name: 'Back' },
      { season: 2, number: 2, name: 'End' },
    ],
  })
})

describe('EpisodeTracker', () => {
  it('leads with the next anime episode and +1 marks it', async () => {
    watched({ 1: [[1, 3]] })
    render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    expect(screen.getByText('Next episode')).toBeInTheDocument()
    expect(screen.getByText('E4')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark E4 watched' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'next' } })
  })

  it('goes quiet when an anime is caught up', () => {
    watched({ 1: [[1, 12]] })
    render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    expect(screen.getByText('All caught up')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /watched$/ })).not.toBeInTheDocument()
  })

  it('names the next episode from the guide, and +1 after a finale marks the next season E1', async () => {
    watched({ 1: [[1, 3]] })
    render(<EpisodeTracker item={item('series', {}, true)} />)
    await act(async () => {})
    expect(screen.getByText('Back')).toBeInTheDocument()
    expect(screen.getByText('S2 E1')).toBeInTheDocument()
    // The pips hold on the finished season until that +1.
    expect(screen.getByText('3/3')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark S2 E1 watched' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'only', episode: 1, season: 2 } })
  })

  it('shows Undo only when there is something to undo', async () => {
    watched({ 1: [[1, 2]] })
    const { unmount } = render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    unmount()
    watched({ 1: [[1, 2]] }, { canUndo: true })
    render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    await click(screen.getByRole('button', { name: 'Undo' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'undo' } })
  })

  it('marks through a pip', async () => {
    watched({ 1: [[1, 1]] })
    render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    await click(screen.getByRole('button', { name: 'Mark through E5' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'through', episode: 5 } })
  })

  it('keeps the checklist folded, and asks before marking past gaps', async () => {
    watched({ 1: [[1, 1]] })
    render(<EpisodeTracker item={item('series', {}, true)} />)
    await act(async () => {})
    expect(screen.queryByRole('list', { name: 'Episodes in season 1' })).not.toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Episodes' }))
    await click(screen.getByRole('button', { name: /Three/ }))
    await click(screen.getByRole('button', { name: 'Just this one' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'only', episode: 3, season: 1 } })
    await click(screen.getByRole('button', { name: /Pilot/ }))
    expect(state.send).toHaveBeenLastCalledWith({ id, command: { type: 'unmark', episode: 1, season: 1 } })
  })

  it('is a plain counter without episode data, and Next season moves on by hand', async () => {
    watched({ 1: [[1, 4]] })
    render(<EpisodeTracker item={item('series')} />)
    expect(screen.getByText('S1 E5')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark S1 E5 watched' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'next' } })
    await click(screen.getByRole('button', { name: 'Next season' }))
    expect(state.send).toHaveBeenLastCalledWith({ id, command: { type: 'only', episode: 1, season: 2 } })
  })

  it('asks before starting a new viewing', async () => {
    watched({ 1: [[1, 2]] })
    render(<EpisodeTracker item={item('anime', { totalEpisodes: 12 })} />)
    await click(screen.getByRole('button', { name: 'New viewing' }))
    expect(state.send).not.toHaveBeenCalled()
    await click(screen.getByRole('button', { name: 'Start' }))
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'newViewing' } })
  })

  describe('on phones', () => {
    it('has one +1, beside Status, and it marks the next season E1 after a finale', async () => {
      watched({ 1: [[1, 3]] })
      render(<EpisodeTracker item={item('series', {}, true)} phone />)
      await act(async () => {})
      const plusOne = screen.getAllByRole('button', { name: /^Mark .* watched$/ })
      expect(plusOne).toHaveLength(1)
      expect(plusOne[0]).toHaveTextContent('S2 E1')
      await click(plusOne[0]!)
      expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'only', episode: 1, season: 2 } })
    })

    it('marks the next episode mid-season', async () => {
      watched({ 1: [[1, 1]], 2: [] }, { season: 1 })
      render(<EpisodeTracker item={item('series', {}, true)} phone />)
      await act(async () => {})
      await click(screen.getByRole('button', { name: 'Mark S1 E2 watched' }))
      expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'next' } })
    })

    it('has no +1 when all caught up, and counts in the right number', async () => {
      watched({ 1: [[1, 3]], 2: [[1, 2]] }, { season: 2 })
      render(<EpisodeTracker item={item('series', {}, true)} phone />)
      await act(async () => {})
      expect(screen.getByText('All caught up')).toBeInTheDocument()
      expect(screen.getByText('5 episodes')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /watched$/ })).not.toBeInTheDocument()
    })

    it('says "1 episode"', () => {
      watched({ 1: [[1, 1]] })
      render(<EpisodeTracker item={item('anime', { totalEpisodes: 1 })} phone />)
      expect(screen.getByText('1 episode')).toBeInTheDocument()
    })

    it('shows long seasons as view-only pips', () => {
      watched({ 1: [[1, 3]] })
      render(<EpisodeTracker item={item('anime', { totalEpisodes: 51 })} phone />)
      expect(screen.queryByRole('button', { name: /^Mark through/ })).not.toBeInTheDocument()
      expect(screen.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuenow', '3')
    })
  })
})
