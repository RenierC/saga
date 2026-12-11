import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConvexError } from 'convex/values'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { fakeAction, startBackend, type Backend } from '@/test/backend'
import { FindOnProviderDrawer } from './FindOnProviderDrawer'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)
afterEach(cleanup)

type Hit = FunctionReturnType<typeof api.providers.index.search>[number]
const arrival: Hit = {
  provider: 'cinemeta',
  id: 'tt2543164',
  title: 'Arrival',
  year: 2016,
  coverUrl: 'https://img.test/arrival.jpg',
  url: 'https://www.imdb.com/title/tt2543164/',
}
const lookalike: Hit = { ...arrival, id: 'tt0115571', title: 'The Arrival', year: 1996, url: null, coverUrl: null }
const arrivalDetails = {
  year: 2016,
  description: 'A linguist is recruited to talk to the visitors.',
  genres: ['Drama', 'Sci-Fi'],
  details: { category: 'movies' as const, director: 'Denis Villeneuve', runtime: 116 },
}
type Lookup = typeof arrivalDetails | null

/** An unlinked "Arrival" the user added by hand (with the year wrong), and the drawer open on it. */
async function findFor({
  lookup = async (): Promise<Lookup> => arrivalDetails,
  search = async (): Promise<Hit[]> => [arrival],
} = {}) {
  const t = startBackend(fakeAction(api.providers.index.search, search), fakeAction(api.providers.index.lookup, lookup))
  const { id } = await t.mutation(api.items.create, {
    category: 'movies',
    title: 'Arrival',
    year: 2015,
    status: 'completed',
    note: 'Saw it twice.',
  })
  const item = await t.query(api.items.get, { id })
  const onClose = vi.fn()
  render(<FindOnProviderDrawer item={item!} onClose={onClose} />)
  return { t, id, onClose }
}
const stored = (t: Backend, id: Id<'items'>) => t.query(api.items.get, { id })

describe('Find on a provider', () => {
  it('searches the title, previews the pick and links it: empty fields fill, yours stay, personal is untouched', async () => {
    const { t, id, onClose } = await findFor()
    expect(screen.getByRole('searchbox', { name: 'Search IMDb' })).toHaveValue('Arrival')
    fireEvent.click(await screen.findByRole('button', { name: /Arrival/ }))

    const takes = within(await screen.findByRole('region', { name: 'What to take' }))
    expect(takes.getByText(arrivalDetails.description)).toBeInTheDocument()
    expect(takes.getByRole('switch', { name: 'Replace Year' })).not.toBeChecked()
    expect(takes.getByText('Director')).toBeInTheDocument()
    expect(takes.getByText('Denis Villeneuve')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Link to IMDb' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await stored(t, id)).toMatchObject({
      source: { provider: 'cinemeta', id: 'tt2543164', url: arrival.url },
      year: 2015,
      description: arrivalDetails.description,
      genres: ['Drama', 'Sci-Fi'],
      coverUrl: arrival.coverUrl,
      details: { category: 'movies', director: 'Denis Villeneuve', runtime: 116 },
      status: 'completed',
      note: 'Saw it twice.',
    })
  })

  it('replaces a field of yours only when its switch is on', async () => {
    const { t, id, onClose } = await findFor()
    fireEvent.click(await screen.findByRole('button', { name: /Arrival/ }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Replace Year' }))
    fireEvent.click(screen.getByRole('button', { name: 'Link to IMDb' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await stored(t, id)).toMatchObject({ year: 2016 })
  })

  it('picks with the arrows and Enter, and Back returns to the same results', async () => {
    await findFor({ search: async () => [lookalike, arrival] })
    const field = screen.getByRole('searchbox', { name: 'Search IMDb' })
    await screen.findByRole('button', { name: /The Arrival/ })
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(await screen.findByRole('heading', { name: 'Arrival' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: /The Arrival/ })).toBeInTheDocument()
  })

  it('says when a result is already another item, and does not open it', async () => {
    const { t } = await findFor()
    const other = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival (another copy)' })
    await t.mutation(api.items.link, {
      id: other.id,
      source: { provider: arrival.provider, id: arrival.id },
      found: { title: arrival.title },
      replace: [],
    })
    // The row says what the other item is: on your Watchlist.
    fireEvent.click(await screen.findByRole('button', { name: /Arrival.*Watchlist/ }))
    expect(await screen.findByText('Already another item in your library.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Link to IMDb' })).not.toBeInTheDocument()
  })

  it('shows the server’s sentence when another item takes the source while the preview is open', async () => {
    const { t, id, onClose } = await findFor()
    fireEvent.click(await screen.findByRole('button', { name: /Arrival/ }))
    await screen.findByRole('region', { name: 'What to take' })
    // Linked elsewhere (another tab, the agent CLI) after the preview opened.
    const other = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival (another copy)' })
    await t.mutation(api.items.link, {
      id: other.id,
      source: { provider: arrival.provider, id: arrival.id },
      found: { title: arrival.title },
      replace: [],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Link to IMDb' }))
    expect(await screen.findByText('“Arrival (another copy)” already has this source')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(await stored(t, id)).toMatchObject({ source: null })
  })

  it('says when the provider no longer lists the pick, and cannot link it', async () => {
    const { t, id } = await findFor({ lookup: async () => null })
    fireEvent.click(await screen.findByRole('button', { name: /Arrival/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('IMDb no longer lists this. Go back and pick another.')
    expect(screen.getByRole('button', { name: 'Link to IMDb' })).toBeDisabled()
    expect(await stored(t, id)).toMatchObject({ source: null })
  })

  it('shows a failed search plainly, and Retry searches again', async () => {
    let calls = 0
    await findFor({
      search: async () => {
        if (++calls === 1) throw new ConvexError('Search could not complete')
        return [arrival]
      },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t search IMDb.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: /Arrival/ })).toBeInTheDocument()
  })
})
