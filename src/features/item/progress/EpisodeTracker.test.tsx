import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useQuery } from 'convex/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { failNextCall, fakeAction, startBackend } from '@/test/backend'
import { useEpisodes, type Command } from './episodes'
import { EpisodeTracker as Tracker, NextEpisodeButton } from './EpisodeTracker'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
afterEach(cleanup)

/** TVmaze's guide for the linked series: two seasons, three episodes then two. */
const guide = {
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
}

/** The tracker and, as on phones, the strip's +1, both on one `useEpisodes`, on the stored item. */
function Page({ id, phone }: { id: Id<'items'>; phone: boolean }) {
  const item = useQuery(api.items.get, { id })
  return item ? <Episodes item={item} phone={phone} /> : null
}
function Episodes({
  item,
  phone,
}: {
  item: NonNullable<ReturnType<typeof useQuery<typeof api.items.get>>>
  phone: boolean
}) {
  const episodes = useEpisodes(item)
  if (!episodes) return null
  return (
    <>
      {phone && <NextEpisodeButton episodes={episodes} />}
      <Tracker episodes={episodes} phone={phone} />
    </>
  )
}

type Show =
  | { anime: number } // an anime with this many episodes
  | { series: 'tvmaze' | 'by hand' } // a series linked to TVmaze (with its guide), or added by hand
/** A show with the given episodes already marked (each a command, as the tracker sends them), on its page. */
async function tracking(show: Show, marked: Command[] = [], { phone = false } = {}) {
  const t = startBackend(fakeAction(api.providers.index.guide, async () => guide))
  const { id } =
    'anime' in show
      ? await t.mutation(api.items.create, {
          category: 'anime',
          title: 'Frieren',
          details: { category: 'anime', totalEpisodes: show.anime },
        })
      : await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  if ('series' in show && show.series === 'tvmaze')
    await t.mutation(api.items.link, {
      id,
      source: { provider: 'tvmaze', id: '1' },
      found: { title: 'Severance' },
      replace: [],
    })
  for (const command of marked) await t.mutation(api.progress.episodeCommand, { id, command })
  render(<Page id={id} phone={phone} />)
  // The stored viewing, then (for TVmaze) the guide, arrive.
  await waitFor(() => expect(screen.getAllByText(/Next episode|All caught up/).length).toBeGreaterThan(0))
  await act(async () => {})
  /** What is stored: per season, the episodes marked, as "from–to" ranges. */
  const stored = async () => {
    const viewing = await t.query(api.progress.viewing, { id })
    return {
      number: viewing?.number ?? 0,
      marks: Object.fromEntries(
        (viewing?.marks ?? []).map(({ season, ranges }) => [
          season,
          ranges.map(({ from, to }) => (from === to ? `${from}` : `${from}–${to}`)),
        ]),
      ),
    }
  }
  return { stored }
}
const through = (episode: number, season?: number): Command => ({ type: 'through', episode, season })
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element)
  })
}

describe('EpisodeTracker', () => {
  it('leads with the next anime episode and +1 marks it', async () => {
    const { stored } = await tracking({ anime: 12 }, [through(3)])
    expect(screen.getByText('Next episode')).toBeInTheDocument()
    expect(screen.getByText('E4')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark E4 watched' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1–4'] } })
    expect(await screen.findByText('E5')).toBeInTheDocument()
  })

  it('counts every quick click, before the first one is saved', async () => {
    const { stored } = await tracking({ anime: 12 }, [through(3)])
    // No wait in between: each click finds the episode after the last one.
    fireEvent.click(screen.getByRole('button', { name: 'Mark E4 watched' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark E5 watched' }))
    await waitFor(async () => expect(await stored()).toMatchObject({ marks: { 1: ['1–5'] } }))
    expect(await screen.findByText('E6')).toBeInTheDocument()
  })

  it('moves on to the next season when a quick second click follows the finale', async () => {
    const { stored } = await tracking({ series: 'tvmaze' }, [through(2, 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Mark S1 E3 watched' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark S2 E1 watched' }))
    await waitFor(async () => expect(await stored()).toMatchObject({ marks: { 1: ['1–3'], 2: ['1'] } }))
  })

  it('takes a mark back when it could not be saved', async () => {
    const { stored } = await tracking({ anime: 12 }, [through(3)])
    failNextCall(api.progress.episodeCommand)
    await click(screen.getByRole('button', { name: 'Mark E4 watched' }))
    expect(await screen.findByRole('button', { name: 'Mark E4 watched' })).toBeInTheDocument()
    expect(toast.error).toHaveBeenCalled()
    expect(await stored()).toMatchObject({ marks: { 1: ['1–3'] } })
  })

  it('goes quiet when an anime is caught up', async () => {
    await tracking({ anime: 12 }, [through(12)])
    expect(screen.getByText('All caught up')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /watched$/ })).not.toBeInTheDocument()
  })

  it('names the next episode from the guide, and +1 after a finale marks the next season E1', async () => {
    const { stored } = await tracking({ series: 'tvmaze' }, [through(3, 1)])
    expect(screen.getByText('Back')).toBeInTheDocument()
    expect(screen.getByText('S2 E1')).toBeInTheDocument()
    // The pips hold on the finished season until that +1.
    expect(screen.getByText('3/3')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark S2 E1 watched' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1–3'], 2: ['1'] } })
    expect(await screen.findByText('S2 E2')).toBeInTheDocument()
  })

  it('shows Undo only when there is something to undo, and Undo takes the last mark back', async () => {
    const { stored } = await tracking({ anime: 12 })
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark E1 watched' }))
    await click(await screen.findByRole('button', { name: 'Mark E2 watched' }))
    await click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1'] } })
    expect(await screen.findByText('E2')).toBeInTheDocument()
  })

  it('marks through a pip', async () => {
    const { stored } = await tracking({ anime: 12 }, [through(1)])
    await click(screen.getByRole('button', { name: 'Mark through E5' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1–5'] } })
    expect(await screen.findByText('E6')).toBeInTheDocument()
  })

  it('keeps the checklist folded, and asks before marking past gaps', async () => {
    const { stored } = await tracking({ series: 'tvmaze' }, [through(1, 1)])
    expect(screen.queryByRole('list', { name: 'Episodes in season 1' })).not.toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Episodes' }))
    await click(screen.getByRole('button', { name: /Three/ }))
    await click(screen.getByRole('button', { name: 'Just this one' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1', '3'] } })
    await click(await screen.findByRole('button', { name: /Pilot/ }))
    expect(await stored()).toMatchObject({ marks: { 1: ['3'] } })
  })

  it('is a plain counter without episode data, and Next season moves on by hand', async () => {
    const { stored } = await tracking({ series: 'by hand' }, [through(4, 1)])
    expect(screen.getByText('S1 E5')).toBeInTheDocument()
    await click(screen.getByRole('button', { name: 'Mark S1 E5 watched' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1–5'] } })
    await click(await screen.findByRole('button', { name: 'Next season' }))
    expect(await stored()).toMatchObject({ marks: { 1: ['1–5'], 2: ['1'] } })
    expect(await screen.findByText('S2 E2')).toBeInTheDocument()
  })

  it('asks before starting a new viewing', async () => {
    const { stored } = await tracking({ anime: 12 }, [through(2)])
    await click(screen.getByRole('button', { name: 'New viewing' }))
    expect(await stored()).toEqual({ number: 1, marks: { 1: ['1–2'] } })
    await click(screen.getByRole('button', { name: 'Start' }))
    expect(await stored()).toEqual({ number: 2, marks: {} })
    expect(await screen.findByText('E1')).toBeInTheDocument()
  })

  describe('on phones', () => {
    it('has one +1, beside Status, and it marks the next season E1 after a finale', async () => {
      const { stored } = await tracking({ series: 'tvmaze' }, [through(3, 1)], { phone: true })
      const plusOne = screen.getAllByRole('button', { name: /^Mark .* watched$/ })
      expect(plusOne).toHaveLength(1)
      expect(plusOne[0]).toHaveTextContent('S2 E1')
      await click(plusOne[0]!)
      expect(await stored()).toMatchObject({ marks: { 1: ['1–3'], 2: ['1'] } })
    })

    it('marks the next episode mid-season', async () => {
      const { stored } = await tracking({ series: 'tvmaze' }, [through(1, 1)], { phone: true })
      await click(screen.getByRole('button', { name: 'Mark S1 E2 watched' }))
      expect(await stored()).toMatchObject({ marks: { 1: ['1–2'] } })
    })

    it('has no +1 when all caught up, and counts in the right number', async () => {
      await tracking({ series: 'tvmaze' }, [through(3, 1), through(2, 2)], { phone: true })
      expect(screen.getByText('All caught up')).toBeInTheDocument()
      expect(screen.getByText('5 episodes')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /watched$/ })).not.toBeInTheDocument()
    })

    it('says "1 episode"', async () => {
      await tracking({ anime: 1 }, [through(1)], { phone: true })
      expect(screen.getByText('1 episode')).toBeInTheDocument()
    })

    it('shows long seasons as view-only pips', async () => {
      await tracking({ anime: 51 }, [through(3)], { phone: true })
      expect(screen.queryByRole('button', { name: /^Mark through/ })).not.toBeInTheDocument()
      expect(screen.getByRole('progressbar', { name: 'Episodes watched' })).toHaveAttribute('aria-valuenow', '3')
    })
  })
})
