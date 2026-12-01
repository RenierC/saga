import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CommandPaletteProvider } from '@/components/CommandPalette/useCommandPalette'
import { ConvexPalette } from './ConvexPalette'
import { CategoryPreferencesProvider } from '@/lib/CategoryPreferences'

const state = vi.hoisted(() => ({ navigate: vi.fn(), selected: vi.fn(), search: vi.fn().mockResolvedValue([]), create: vi.fn(), match: vi.fn(), query: vi.fn() }))
vi.mock('convex/react', () => ({ useQuery: (_ref: unknown, args: unknown) => { state.query(args); return [{ id: 'saved-id', category: 'books', title: 'Stored book', created: 1, year: null, status: 'queued', rating: null, coverImage: null }] } }))
vi.mock('./usePaletteProviders', () => ({ usePaletteProviders: () => ({ search: state.search, create: state.create, match: state.match }) }))
vi.mock('react-router-dom', async importOriginal => ({ ...(await importOriginal<typeof import('react-router-dom')>()), useNavigate: () => state.navigate }))
vi.mock('./usePaletteManual', () => ({ usePaletteManual: () => vi.fn(), validatePaletteManual: vi.fn() }))
vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ setSelectedItemId: state.selected, setDetailLayout: vi.fn() }) }))
vi.mock('@/components/ui/command', () => ({ CommandDialog: ({ children, open }: { children: React.ReactNode; open: boolean }) => open ? <div>{children}</div> : null }))

beforeEach(() => { localStorage.clear(); state.query.mockClear() })

describe('Convex palette binding', () => {
  it('queries library caches with only currently visible categories', async () => {
    localStorage.setItem('saga-category-preferences', JSON.stringify({ version: 1, categoryOrder: ['books', 'movies', 'anime', 'series', 'games'], visibleCategories: ['books'] }))
    render(<MemoryRouter><CategoryPreferencesProvider><CommandPaletteProvider><ConvexPalette /></CommandPaletteProvider></CategoryPreferencesProvider></MemoryRouter>)
    await waitFor(() => expect(state.query).toHaveBeenCalledWith({ text: '', categories: ['books'] }))
    expect(state.query).not.toHaveBeenCalledWith(expect.objectContaining({ categories: [] }))
  })

  it('opens with the keyboard and navigates to a scoped library result', async () => {
    render(<MemoryRouter><CommandPaletteProvider><ConvexPalette /></CommandPaletteProvider></MemoryRouter>)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const input = screen.getByPlaceholderText('Search your library…')
    fireEvent.change(input, { target: { value: 'Stored' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(state.navigate).toHaveBeenCalledWith('/books/saved-id'))
    expect(state.selected).toHaveBeenCalledWith('saved-id')
  })
  it('passes the exact selected provider row and retry intent through the mounted palette', async () => {
    const selection = { category: 'movies', provider: 'cinemeta', id: 'tt1234567', title: 'Controlled movie', year: 2020, coverUrl: null, url: null }
    state.search.mockResolvedValue([selection])
    state.create.mockRejectedValueOnce(new Error('controlled failure')).mockResolvedValueOnce({ id: 'created-id', created: true })
    render(<MemoryRouter><CommandPaletteProvider><ConvexPalette /></CommandPaletteProvider></MemoryRouter>)
    fireEvent.keyDown(window, { key: '+' })
    fireEvent.change(screen.getByPlaceholderText(/Search movies/), { target: { value: 'Controlled' } })
    fireEvent.click(await screen.findByText('Controlled movie'))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(2))
    expect(state.create.mock.calls[0][0]).toEqual(selection)
    expect(state.create.mock.calls[1][0]).toEqual(selection)
    expect(state.navigate).toHaveBeenCalledWith('/movies/created-id')
  })
  it('keeps a manual draft when the Convex wrapper rerenders', () => {
    const tree = <MemoryRouter><CommandPaletteProvider><ConvexPalette /></CommandPaletteProvider></MemoryRouter>
    const view = render(tree)
    fireEvent.keyDown(window, { key: '+' })
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Draft survives' } })
    view.rerender(<MemoryRouter><CommandPaletteProvider><ConvexPalette /></CommandPaletteProvider></MemoryRouter>)
    expect(screen.getByLabelText(/Title/)).toHaveValue('Draft survives')
  })
})
