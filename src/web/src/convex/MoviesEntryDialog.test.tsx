import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getFunctionName } from 'convex/server'
import { MoviesEntryDialog } from './MoviesEntryDialog'

const mocks = vi.hoisted(() => ({
  query: vi.fn(), create: vi.fn(), providerSearch: vi.fn(), artwork: vi.fn(), saveCustom: vi.fn(),
}))

vi.mock('react-router-dom', () => ({ useLocation: () => ({ key: 'route-1', pathname: '/movies', search: '?status=watchlist', hash: '' }) }))

vi.mock('convex/react', () => ({
  useQuery: (reference: Parameters<typeof getFunctionName>[0], args: unknown) => mocks.query(getFunctionName(reference), args),
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) => getFunctionName(reference) === 'movies:create'
    ? mocks.create : mocks.artwork,
  useAction: (reference: Parameters<typeof getFunctionName>[0]) => getFunctionName(reference) === 'movieProvider:search'
    ? mocks.providerSearch : mocks.saveCustom,
}))

function open(mode: 'find' | 'provider' | 'manual', onCreated = vi.fn(), onManualEntry = vi.fn()) {
  render(<MoviesEntryDialog open mode={mode} onClose={vi.fn()} onManualEntry={onManualEntry} onCreated={onCreated} />)
  return onCreated
}

beforeEach(() => {
  mocks.query.mockReset(); mocks.create.mockReset(); mocks.providerSearch.mockReset(); mocks.artwork.mockReset(); mocks.saveCustom.mockReset()
  mocks.query.mockImplementation((name: string) => {
    if (name === 'movies:search') return []
    if (name === 'movies:providerMatches') return []
    if (name === 'movies:get') return { _id: 'movie-created', title: 'Arrival', details: {}, coverRevision: 2 }
    return undefined
  })
  mocks.create.mockResolvedValue({ id: 'movie-created', created: true })
  mocks.providerSearch.mockResolvedValue([])
})

describe('MoviesEntryDialog', () => {
  it('keeps library title find separate and opens a local result without writing', () => {
    mocks.query.mockImplementation((name: string, args: { text?: string }) => name === 'movies:search' && args?.text
      ? [{ _id: 'movie-local', title: 'Arrival', details: { year: 2016 }, status: 'completed' }]
      : name === 'movies:search' ? [] : [])
    const onCreated = open('find')
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a title in your library' }), { target: { value: 'Arrival' } })
    fireEvent.click(screen.getByRole('button', { name: /Arrival/ }))
    expect(onCreated).toHaveBeenCalledWith('movie-local')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('marks exact provider identity as in-library and opens it without a mutation', async () => {
    mocks.providerSearch.mockResolvedValue([{ id: 'tt1234567', title: 'Arrival', year: 2016 }])
    mocks.query.mockImplementation((name: string) => name === 'movies:providerMatches' ? [{ id: 'tt1234567', itemId: 'movie-existing' }] : [])
    const onCreated = open('provider')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search movies' }), { target: { value: 'Arrival' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const result = await screen.findByRole('button', { name: /Arrival/ })
    expect(result).toHaveTextContent('In your library')
    fireEvent.click(result)
    expect(onCreated).toHaveBeenCalledWith('movie-existing')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('opens a stale provider result when the atomic create reports an existing match, without saying Added', async () => {
    mocks.providerSearch.mockResolvedValue([{ id: 'tt1234567', title: 'Arrival', year: 2016 }])
    mocks.create.mockResolvedValue({ id: 'movie-raced', created: false })
    const onCreated = open('provider')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search movies' }), { target: { value: 'Arrival' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await screen.findByRole('button', { name: /Arrival/ }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('movie-raced'))
    expect(screen.queryByText(/Added/)).not.toBeInTheDocument()
  })

  it('keeps manual fields and the same create intent available after a failed write', async () => {
    mocks.create.mockRejectedValueOnce(new Error('Temporary failure')).mockResolvedValueOnce({ id: 'movie-created', created: true })
    open('manual')
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Arrival' } })
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2016' } })
    fireEvent.change(screen.getByLabelText('Personal note'), { target: { value: 'Watch again' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add movie' }))
    await screen.findByText('Could not add the movie. Check the details and retry.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry add' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(mocks.create.mock.calls[1][0]).toEqual(mocks.create.mock.calls[0][0])
    expect(mocks.create.mock.calls[1][0]).toMatchObject({ title: 'Arrival', year: 2016, note: 'Watch again', status: 'watchlist' })
  })

  it('switches to manual entry and seeds an untouched title from the provider query', () => {
    const onManualEntry = vi.fn()
    const { rerender } = render(<MoviesEntryDialog open mode="provider" onClose={vi.fn()} onManualEntry={onManualEntry} onCreated={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Search movies' }), { target: { value: 'Arrival 2016' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter manually' }))
    expect(onManualEntry).toHaveBeenCalledOnce()
    rerender(<MoviesEntryDialog open mode="manual" onClose={vi.fn()} onManualEntry={onManualEntry} onCreated={vi.fn()} />)
    expect(screen.getByLabelText('Title')).toHaveValue('Arrival 2016')
  })

  it('keeps a provider retry bound to the original payload when a later search changes the result', async () => {
    mocks.providerSearch.mockResolvedValueOnce([{ id: 'tt1234567', title: 'Original title', year: 2001, posterUrl: 'https://art.test/old.jpg' }])
      .mockResolvedValueOnce([{ id: 'tt1234567', title: 'Changed title', year: 2002, posterUrl: 'https://art.test/new.jpg' }])
    mocks.create.mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce({ id: 'movie-created', created: true })
    open('provider')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search movies' }), { target: { value: 'Original' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await screen.findByRole('button', { name: /Original title/ }))
    await screen.findByRole('alert')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search movies' }), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await screen.findByRole('button', { name: /Changed title/ }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    expect(mocks.create.mock.calls[1][0]).toEqual(mocks.create.mock.calls[0][0])
    expect(mocks.create.mock.calls[1][0]).toMatchObject({ title: 'Original title', year: 2001, provider: { id: 'tt1234567', posterUrl: 'https://art.test/old.jpg' } })
  })

  it('rejects out-of-range manual years before writing', () => {
    open('manual')
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Arrival' } })
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1799' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add movie' }))
    expect(screen.getByRole('alert')).toHaveTextContent('1800 to 2100')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('auto-attaches artwork after creation and retries the same revision and intent without recreating', async () => {
    mocks.artwork.mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce(null)
    open('manual')
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Arrival' } })
    fireEvent.change(screen.getByLabelText('Cover URL (HTTPS)'), { target: { value: 'https://art.test/poster.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add movie' }))
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: 'Add movie' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue to movie' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry artwork attachment' }))
    await waitFor(() => expect(mocks.artwork).toHaveBeenCalledTimes(2))
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.artwork.mock.calls[1][0]).toEqual(mocks.artwork.mock.calls[0][0])
    expect(mocks.artwork.mock.calls[0][0]).toMatchObject({ expectedRevision: 2, choice: { kind: 'remote', url: 'https://art.test/poster.jpg' } })
  })
})
