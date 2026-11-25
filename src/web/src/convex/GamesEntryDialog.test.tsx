import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GamesEntryDialog } from './GamesEntryDialog'

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useAction: vi.fn(),
  useMutation: vi.fn(),
  search: vi.fn(),
  create: vi.fn(),
  localMatches: [] as Array<{ _id: string; title: string; year: number | null; status: string }>,
}))
vi.mock('convex/react', () => ({ useQuery: mocks.useQuery, useAction: mocks.useAction, useMutation: mocks.useMutation }))

const base = { open: true, onClose: vi.fn(), onManualEntry: vi.fn(), onCreated: vi.fn() }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.localMatches = []
  mocks.useQuery.mockImplementation((_ref: unknown, args: { text?: string } | 'skip') => args !== 'skip' && args.text ? mocks.localMatches : [])
  mocks.search.mockResolvedValue([])
  mocks.create.mockResolvedValue({ id: 'new-game', created: true })
  mocks.useAction.mockReturnValue(mocks.search)
  mocks.useMutation.mockReturnValue(mocks.create)
})

describe('GamesEntryDialog', () => {
  it('finds active-library games and opens an exact local result without provider search', () => {
    mocks.localMatches = [{ _id: 'existing-game', title: 'Local Quest', year: 2020, status: 'in_progress' }]
    render(<GamesEntryDialog {...base} mode="find" />)
    fireEvent.change(screen.getByLabelText('Find a title in your library'), { target: { value: 'Local' } })
    expect(screen.getByText('Local Quest')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Local Quest'))
    expect(base.onCreated).toHaveBeenCalledWith('existing-game')
    expect(mocks.search).not.toHaveBeenCalled()
  })

  it('keeps manual entry available from the Steam search mode after no result or provider failure', async () => {
    mocks.search.mockRejectedValue(new Error('offline'))
    render(<GamesEntryDialog {...base} mode="provider" />)
    fireEvent.change(screen.getByLabelText('Search Steam Store', { selector: 'input' }), { target: { value: 'Unknown title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You can retry or add the game manually.')
    fireEvent.click(screen.getByRole('button', { name: 'Enter manually' }))
    expect(base.onManualEntry).toHaveBeenCalledOnce()
  })

  it('saves a manual personal note independently of provider text', async () => {
    render(<GamesEntryDialog {...base} mode="manual" />)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Manual game' } })
    fireEvent.change(screen.getByLabelText('Personal note'), { target: { value: 'My private note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add game' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Manual game', note: 'My private note', status: 'watchlist' })))
  })

  it('does not navigate when a pending write completes after its dialog is retired', async () => {
    let finish!: (value: { id: string; created: boolean }) => void
    mocks.create.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const onCreated = vi.fn()
    const view = render(<GamesEntryDialog {...base} onCreated={onCreated} mode="manual" />)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Pending game' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add game' }))
    view.unmount()
    await act(async () => finish({ id: 'saved-game', created: true }))
    expect(onCreated).not.toHaveBeenCalled()
  })

  it('ignores a provider response after switching to manual entry', async () => {
    let finish!: (value: unknown[]) => void
    mocks.search.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const view = render(<GamesEntryDialog {...base} mode="provider" />)
    fireEvent.change(screen.getByLabelText('Search Steam Store', { selector: 'input' }), { target: { value: 'Late game' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    view.rerender(<GamesEntryDialog {...base} mode="manual" />)
    await act(async () => finish([{ id: '123', title: 'Late game' }]))
    expect(screen.queryByText('Late game')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('')
  })

  it('retries the selected Steam identity with the same intent and keeps provider text out of personal notes', async () => {
    mocks.search.mockResolvedValue([{ id: '42', title: 'Selected game', year: 2020, canonicalUrl: 'https://store.steampowered.com/app/42/', platform: 'PC', description: 'Provider description', genres: ['Adventure'] }])
    mocks.create.mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({ id: 'saved-game', created: false })
    render(<GamesEntryDialog {...base} mode="provider" />)
    fireEvent.change(screen.getByLabelText('Search Steam Store', { selector: 'input' }), { target: { value: 'Selected' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await screen.findByText('Selected game'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText('Selected game').closest('button')).toBeEnabled())
    fireEvent.click(screen.getByText('Selected game'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2))
    const first = mocks.create.mock.calls[0][0]
    expect(mocks.create.mock.calls[1][0]).toEqual(first)
    expect(first).toMatchObject({ title: 'Selected game', provider: { id: '42', description: 'Provider description' } })
    expect(first.note).toBeUndefined()
    expect(base.onCreated).toHaveBeenCalledWith('saved-game')
  })
})
