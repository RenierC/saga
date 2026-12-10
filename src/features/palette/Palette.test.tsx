import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/categoryPreferences'
import { PaletteProvider, useCommandPalette } from '@/lib/palette'
import { Palette } from './Palette'
import type { ResultItem } from '@/components/saga/ResultRow'
import type { Id } from '@convex/_generated/dataModel'
import type { ProviderHit } from '@/lib/providerSearch'

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  library: vi.fn(),
  providerSearch: vi.fn(),
  fromProvider: vi.fn(),
  manual: vi.fn(),
  matches: new Map<string, { itemId: Id<'items'>; status: 'queued'; rating: null }>(),
}))
vi.mock('./usePaletteData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./usePaletteData')>()),
  useLibrarySearch: (text: string, categories: string[]) => state.library(text, categories),
  useLibraryMatches: () => state.matches,
  useAddItem: () => ({ fromProvider: state.fromProvider, manual: state.manual }),
}))
vi.mock('@/lib/providerSearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/providerSearch')>()),
  useProviderSearch: () => state.providerSearch,
}))
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => state.navigate,
}))
vi.mock('@/components/ui/command', () => ({
  CommandDialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div>{children}</div> : null,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('./RowStatus', () => ({ RowStatus: () => <button>Status</button> }))

const book: ResultItem = {
  key: 'saved-id',
  itemId: 'saved-id' as Id<'items'>,
  category: 'books',
  title: 'Stored book',
  year: null,
  coverUrl: null,
  status: 'queued',
  rating: null,
}
const dune: ProviderHit = {
  category: 'movies',
  provider: 'cinemeta',
  id: 'tt1160419',
  title: 'Dune',
  year: 2021,
  coverUrl: 'https://img.test/dune.jpg',
  url: 'https://www.imdb.com/title/tt1160419/',
}

function Open({ mode }: { mode: 'default' | 'add' }) {
  const { openCmdK } = useCommandPalette()
  return <button onClick={() => openCmdK({ mode })}>open {mode}</button>
}
function renderPalette(mode: 'default' | 'add') {
  render(
    <MemoryRouter>
      <CategoryPreferencesProvider>
        <PaletteProvider>
          <Open mode={mode} />
          <Palette />
        </PaletteProvider>
      </CategoryPreferencesProvider>
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: `open ${mode}` }))
}
const typeQuery = (text: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: /Search/ }), { target: { value: text } })

beforeEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  state.navigate.mockReset()
  state.library.mockReset().mockReturnValue([book])
  state.providerSearch.mockReset().mockResolvedValue([dune])
  state.fromProvider.mockReset().mockResolvedValue('new-id')
  state.manual.mockReset().mockResolvedValue('manual-id')
  state.matches = new Map()
})

describe('palette Search', () => {
  it('searches only visible categories and opens the chosen item with Enter', () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({
        categoryOrder: ['books', 'movies', 'anime', 'series', 'games'],
        visibleCategories: ['books', 'movies'],
      }),
    )
    renderPalette('default')
    expect(state.library).toHaveBeenLastCalledWith('', ['books', 'movies'])
    typeQuery('stored')
    expect(state.library).toHaveBeenLastCalledWith('stored', ['books', 'movies'])
    fireEvent.keyDown(screen.getByRole('searchbox', { name: /Search/ }), { key: 'Enter' })
    expect(state.navigate).toHaveBeenCalledWith('/books/saved-id')
  })
})

describe('palette Search keys', () => {
  it('Tab steps the scope (All, then each category) and ArrowDown still moves the selection', () => {
    const second: ResultItem = { ...book, key: 'second-id', itemId: 'second-id' as Id<'items'>, title: 'Another book' }
    state.library.mockReset().mockReturnValue([book, second])
    renderPalette('default')
    const field = screen.getByRole('searchbox', { name: /Search/ })
    field.focus()
    const group = screen.getByRole('group', { name: 'Search in' })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(field, { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(group.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1)
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field, { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(field, { key: 'Tab' })
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(state.navigate).toHaveBeenCalledWith('/books/second-id')
  })
})

describe('palette on a phone', () => {
  it('switches mode while open (the bottom bar) and keeps what was typed', () => {
    render(
      <MemoryRouter>
        <CategoryPreferencesProvider>
          <PaletteProvider>
            <Open mode="default" />
            <Open mode="add" />
            <Palette />
          </PaletteProvider>
        </CategoryPreferencesProvider>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'open default' }))
    typeQuery('stored')
    fireEvent.click(screen.getByRole('button', { name: 'open add' }))
    expect(screen.getByRole('searchbox', { name: 'Search to add' })).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'open default' }))
    expect(screen.getByRole('searchbox', { name: 'Search your library' })).toHaveValue('stored')
  })

  it('on touch, highlights nothing and Enter only closes the keyboard: it never adds the first hit', async () => {
    const matchMedia = window.matchMedia
    window.matchMedia = (query: string) =>
      ({ ...matchMedia(query), matches: query === '(pointer: coarse)' }) as MediaQueryList
    try {
      renderPalette('add')
      typeQuery('dune')
      const row = await screen.findByRole('button', { name: /Dune/ })
      expect(row).not.toHaveAttribute('data-selected')
      const field = screen.getByRole('searchbox', { name: /Search/ })
      expect(field).toHaveAttribute('enterkeyhint', 'done')
      field.focus()
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(document.activeElement).not.toBe(field)
      expect(state.fromProvider).not.toHaveBeenCalled()
    } finally {
      window.matchMedia = matchMedia
    }
  })
})

describe('palette Add', () => {
  it('adds the picked result and stays; Shift+Enter adds and opens it', async () => {
    renderPalette('add')
    typeQuery('dune')
    await screen.findByRole('button', { name: /Dune/ })
    expect(state.providerSearch).toHaveBeenCalledWith('movies', 'dune')
    fireEvent.click(screen.getByRole('button', { name: /Dune/ }))
    await waitFor(() => expect(state.fromProvider).toHaveBeenCalledExactlyOnceWith(dune))
    expect(state.navigate).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('searchbox', { name: /Search/ }), { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(state.navigate).toHaveBeenCalledWith('/movies/new-id'))
  })

  it('Tab and Shift+Tab cycle the category and focus stays in the field', () => {
    renderPalette('add')
    const field = screen.getByRole('searchbox', { name: /Search/ })
    field.focus()
    const picked = () => screen.getByRole('radio', { checked: true }).textContent?.trim()
    const first = picked()
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(false)
    const second = picked()
    expect(second).not.toBe(first)
    expect(fireEvent.keyDown(field, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(picked()).toBe(first)
    expect(document.activeElement).toBe(field)
  })

  it('switches mode when / or + is typed into an empty field', () => {
    renderPalette('default')
    fireEvent.keyDown(screen.getByRole('searchbox', { name: /Search/ }), { key: '+' })
    expect(screen.getByRole('button', { name: /^Add$/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens a result that is already in the library instead of adding it again', async () => {
    state.matches = new Map([
      ['movies:cinemeta:tt1160419', { itemId: 'existing-id' as Id<'items'>, status: 'queued', rating: null }],
    ])
    renderPalette('add')
    typeQuery('dune')
    fireEvent.click(await screen.findByRole('button', { name: /Dune.*Added/ }))
    expect(state.navigate).toHaveBeenCalledWith('/movies/existing-id')
    expect(state.fromProvider).not.toHaveBeenCalled()
  })

  it('offers Retry when adding fails, and retries the same result', async () => {
    state.fromProvider.mockRejectedValueOnce(new Error('Provider timed out'))
    renderPalette('add')
    typeQuery('dune')
    fireEvent.click(await screen.findByRole('button', { name: /Dune/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t add Dune.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(state.fromProvider).toHaveBeenCalledTimes(2))
    expect(state.fromProvider).toHaveBeenLastCalledWith(dune)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('shows a failed search plainly with Retry and keeps manual entry available', async () => {
    state.providerSearch.mockRejectedValueOnce(new Error('Search could not complete'))
    renderPalette('add')
    typeQuery('dune')
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t search IMDb. Try again.')
    expect(screen.getByRole('button', { name: /Add manually/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByRole('button', { name: /Dune/ })
  })

  it('adds by hand with the typed title, without any provider', async () => {
    renderPalette('add')
    typeQuery('Pokémon Yellow')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Games' }))
    expect(screen.getByLabelText(/Title/)).toHaveValue('Pokémon Yellow')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(state.manual).toHaveBeenCalled())
    expect(state.navigate).not.toHaveBeenCalled()
    expect(state.manual).toHaveBeenCalledWith({
      category: 'games',
      title: 'Pokémon Yellow',
      year: null,
      status: 'queued',
      note: '',
      coverUrl: null,
    })
  })
})
