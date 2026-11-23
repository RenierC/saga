import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
})
