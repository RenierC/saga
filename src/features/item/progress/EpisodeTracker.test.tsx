import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '@convex/_generated/dataModel'
import { EpisodeTracker } from './EpisodeTracker'

type Viewing = {
  number: number
  season: number
  startedAt: number
  marks: { season: number; ranges: { from: number; to: number }[] }[]
} | null
const state = vi.hoisted(() => ({ viewing: null as unknown, send: vi.fn(), guide: vi.fn() }))
vi.mock('convex/react', () => ({
  useQuery: () => state.viewing,
  useMutation: () => state.send,
  useAction: () => state.guide,
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const id = 'item-1' as Id<'items'>
const watched = (viewing: Viewing) => {
  state.viewing = viewing
}
const plusOne = () => screen.getByRole('button', { name: 'Mark next episode watched' })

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
  it('reads out the anime position and marks the next episode', async () => {
    watched({ number: 1, season: 1, startedAt: 0, marks: [{ season: 1, ranges: [{ from: 1, to: 3 }] }] })
    render(<EpisodeTracker id={id} category="anime" source={null} totalEpisodes={12} />)
    expect(screen.getByText('Episode 3 of 12')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuenow', '3')
    await act(async () => {
      fireEvent.click(plusOne())
    })
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'next' } })
  })

  it('stops +1 once every episode is marked', () => {
    watched({ number: 1, season: 1, startedAt: 0, marks: [{ season: 1, ranges: [{ from: 1, to: 12 }] }] })
    render(<EpisodeTracker id={id} category="anime" source={null} totalEpisodes={12} />)
    expect(plusOne()).toBeDisabled()
  })

  it('marks through an episode in the season being browsed, with names from the guide', async () => {
    watched({ number: 1, season: 1, startedAt: 0, marks: [{ season: 1, ranges: [{ from: 1, to: 3 }] }] })
    render(<EpisodeTracker id={id} category="series" source={{ provider: 'tvmaze', id: '1' }} totalSeasons={2} />)
    await act(async () => {})
    expect(screen.getByText('S1 · Episode 3 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /S1 · Episode 3/ }))
    fireEvent.click(screen.getByRole('button', { name: 'S2' }))
    fireEvent.click(screen.getByRole('button', { name: /End/ }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mark through here' }))
    })
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'through', episode: 2, season: 2 } })
  })

  it('asks before starting a new viewing', async () => {
    watched({ number: 1, season: 1, startedAt: 0, marks: [{ season: 1, ranges: [{ from: 1, to: 2 }] }] })
    render(<EpisodeTracker id={id} category="anime" source={null} totalEpisodes={12} />)
    fireEvent.click(screen.getByRole('button', { name: 'New viewing' }))
    expect(state.send).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start new viewing' }))
    })
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'newViewing' } })
  })

  it('undoes the last change', async () => {
    watched({ number: 1, season: 1, startedAt: 0, marks: [{ season: 1, ranges: [{ from: 1, to: 2 }] }] })
    render(<EpisodeTracker id={id} category="anime" source={null} totalEpisodes={12} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    })
    expect(state.send).toHaveBeenCalledWith({ id, command: { type: 'undo' } })
  })
})
