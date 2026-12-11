import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { ConvexError } from 'convex/values'
import { api } from '@convex/_generated/api'
import { CategoryPreferencesProvider } from '@/lib/categoryPreferences'
import { PaletteProvider, usePalette } from '@/lib/palette'
import { failNextCall, fakeAction, startBackend } from '@/test/backend'
import { Palette } from './Palette'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)

const dune = {
  provider: 'cinemeta',
  id: 'tt1160419',
  title: 'Dune',
  year: 2021,
  coverUrl: 'https://img.test/dune.jpg',
  url: 'https://www.imdb.com/title/tt1160419/',
}
type Search = { category: string; text: string }
const arrival = { ...dune, id: 'tt2543164', title: 'Arrival', year: 2016, url: 'https://www.imdb.com/title/tt2543164/' }
/** IMDb knows Dune and Arrival (and only for a movies search for that title). */
const imdb = async ({ category, text }: Search) =>
  category !== 'movies' ? [] : text === 'dune' ? [dune] : text === 'arrival' ? [arrival] : []

/** The palette over a library; the page you're on is shown, so opening an item is something you can see. */
function library({ search = imdb }: { search?: (args: Search) => Promise<(typeof dune)[]> } = {}) {
  const t = startBackend(fakeAction(api.providers.index.search, search))
  const show = (...modes: ('default' | 'add')[]) => {
    render(
      <MemoryRouter>
        <CategoryPreferencesProvider>
          <PaletteProvider>
            {modes.map((mode) => (
              <Open key={mode} mode={mode} />
            ))}
            <Routes>
              <Route path="*" element={<Page />} />
            </Routes>
            <Palette />
          </PaletteProvider>
        </CategoryPreferencesProvider>
      </MemoryRouter>,
    )
  }
  const open = (mode: 'default' | 'add') => {
    show(mode)
    fireEvent.click(screen.getByRole('button', { name: `open ${mode}` }))
  }
  /** The stored items of a category, in full. */
  const stored = async (category: 'movies' | 'games') => {
    const { page } = await t.query(api.items.browse, { category, paginationOpts: { numItems: 20, cursor: null } })
    return Promise.all(page.map(({ _id }) => t.query(api.items.get, { id: _id })))
  }
  return { t, show, open, movies: () => stored('movies'), games: () => stored('games') }
}
function Open({ mode }: { mode: 'default' | 'add' }) {
  const { openPalette } = usePalette()
  return <button onClick={() => openPalette({ mode })}>open {mode}</button>
}
function Page() {
  return <output aria-label="Page">{useLocation().pathname}</output>
}
/** The page behind the palette (hidden from the accessibility tree while the palette is open). */
const page = () => screen.getByRole('status', { name: 'Page', hidden: true })
const field = () => screen.getByRole('searchbox', { name: /Search/ })
const typeQuery = (text: string) => fireEvent.change(field(), { target: { value: text } })

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})
afterEach(cleanup)

describe('palette Search', () => {
  it('searches only visible categories and opens the chosen item with Enter', async () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({
        categoryOrder: ['books', 'movies', 'anime', 'series', 'games'],
        visibleCategories: ['books', 'movies'],
      }),
    )
    const { t, open } = library()
    const book = await t.mutation(api.items.create, { category: 'books', title: 'Stored book' })
    await t.mutation(api.items.create, { category: 'series', title: 'Stored series' })
    open('default')
    // Before typing: the most recently added, in visible categories only.
    expect(await screen.findByRole('button', { name: /Stored book/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Stored series/ })).not.toBeInTheDocument()
    typeQuery('stored')
    expect(await screen.findByRole('button', { name: /Stored book/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Stored series/ })).not.toBeInTheDocument()
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(page()).toHaveTextContent(`/books/${book.id}`)
  })
})

describe('palette Search keys', () => {
  it('Tab steps the scope (All, then each category) and ArrowDown still moves the selection', async () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({ categoryOrder: ['books', 'movies', 'anime', 'series', 'games'] }),
    )
    const { t, open } = library()
    await t.mutation(api.items.create, { category: 'movies', title: 'A movie' })
    const books: Record<string, string> = {}
    for (const title of ['One book', 'Another book'])
      books[title] = (await t.mutation(api.items.create, { category: 'books', title })).id
    open('default')
    field().focus()
    const group = screen.getByRole('group', { name: 'Search in' })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('button', { name: /A movie/ })).toBeInTheDocument()
    fireEvent.keyDown(field(), { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(group.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1)
    expect(document.activeElement).toBe(field())
    fireEvent.keyDown(field(), { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    // Books only: the movie goes, and ArrowDown picks the second book listed.
    fireEvent.keyDown(field(), { key: 'Tab' })
    await waitFor(() => expect(screen.queryByRole('button', { name: /A movie/ })).not.toBeInTheDocument())
    const second = screen.getAllByRole('button', { name: /book/ })[1]?.textContent ?? ''
    const title = Object.keys(books).find((title) => second.includes(title))!
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(page()).toHaveTextContent(`/books/${books[title]}`)
  })
})

describe('palette on a phone', () => {
  it('switches mode while open (the bottom bar) and keeps what was typed', () => {
    const { show } = library()
    show('default', 'add')
    // The bottom bar sits outside the dialog, which hides the rest of the page from the accessibility tree.
    const bottomBar = (mode: string) => screen.getByRole('button', { name: `open ${mode}`, hidden: true })
    fireEvent.click(bottomBar('default'))
    typeQuery('stored')
    fireEvent.click(bottomBar('add'))
    expect(screen.getByRole('searchbox', { name: 'Search to add' })).toHaveValue('')
    fireEvent.click(bottomBar('default'))
    expect(screen.getByRole('searchbox', { name: 'Search your library' })).toHaveValue('stored')
  })

  it('on touch, highlights nothing and Enter only closes the keyboard: it never adds the first hit', async () => {
    const matchMedia = window.matchMedia
    window.matchMedia = (query: string) =>
      ({ ...matchMedia(query), matches: query === '(pointer: coarse)' }) as MediaQueryList
    try {
      const { open, movies } = library()
      open('add')
      typeQuery('dune')
      const row = await screen.findByRole('button', { name: /Dune/ })
      expect(row).not.toHaveAttribute('data-selected')
      expect(field()).toHaveAttribute('enterkeyhint', 'done')
      field().focus()
      fireEvent.keyDown(field(), { key: 'Enter' })
      expect(document.activeElement).not.toBe(field())
      await act(async () => {})
      expect(await movies()).toEqual([])
    } finally {
      window.matchMedia = matchMedia
    }
  })
})

describe('palette Add', () => {
  it('adds the picked result and stays; Shift+Enter adds and opens it', async () => {
    const { open, movies } = library()
    open('add')
    typeQuery('dune')
    fireEvent.click(await screen.findByRole('button', { name: /Dune/ }))
    await waitFor(async () =>
      expect(await movies()).toMatchObject([{ title: 'Dune', year: 2021, source: { id: 'tt1160419' } }]),
    )
    expect(page()).toHaveTextContent(/^\/$/)
    typeQuery('arrival')
    await screen.findByRole('button', { name: /Arrival/ })
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true })
    await waitFor(async () => expect((await movies()).map((movie) => movie?.title).sort()).toEqual(['Arrival', 'Dune']))
    const added = (await movies()).find((movie) => movie?.title === 'Arrival')
    await waitFor(() => expect(page()).toHaveTextContent(`/movies/${added?._id}`))
  })

  it('Tab and Shift+Tab cycle the category and focus stays in the field', () => {
    const { open } = library()
    open('add')
    field().focus()
    const picked = () => screen.getByRole('radio', { checked: true }).textContent?.trim()
    const first = picked()
    expect(fireEvent.keyDown(field(), { key: 'Tab' })).toBe(false)
    const second = picked()
    expect(second).not.toBe(first)
    expect(fireEvent.keyDown(field(), { key: 'Tab', shiftKey: true })).toBe(false)
    expect(picked()).toBe(first)
    expect(document.activeElement).toBe(field())
  })

  it('switches mode when / or + is typed into an empty field', () => {
    const { open } = library()
    open('default')
    fireEvent.keyDown(field(), { key: '+' })
    expect(screen.getByRole('button', { name: /^Add$/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens a result that is already in the library instead of adding it again', async () => {
    const { t, open, movies } = library()
    const existing = await t.mutation(api.items.create, { category: 'movies', title: 'Dune' })
    await t.mutation(api.items.link, {
      id: existing.id,
      source: { provider: dune.provider, id: dune.id },
      found: { title: 'Dune' },
      replace: [],
    })
    open('add')
    typeQuery('dune')
    fireEvent.click(await screen.findByRole('button', { name: /Dune.*Added/ }))
    expect(page()).toHaveTextContent(`/movies/${existing.id}`)
    expect(await movies()).toHaveLength(1)
  })

  it('offers Retry when adding fails, and retries the same result', async () => {
    const { open, movies } = library()
    open('add')
    typeQuery('dune')
    failNextCall(api.items.create)
    fireEvent.click(await screen.findByRole('button', { name: /Dune/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t add Dune.')
    expect(await movies()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(await movies()).toMatchObject([{ title: 'Dune', source: { id: 'tt1160419' } }])
  })

  it('shows a failed search plainly with Retry and keeps manual entry available', async () => {
    let searches = 0
    const { open } = library({
      search: async (args) => {
        if (++searches === 1) throw new ConvexError('Search could not complete')
        return imdb(args)
      },
    })
    open('add')
    typeQuery('dune')
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t search IMDb. Try again.')
    expect(screen.getByRole('button', { name: /Add manually/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByRole('button', { name: /Dune/ })
  })

  it('adds by hand with the typed title, without any provider', async () => {
    const { open, games } = library()
    open('add')
    typeQuery('Pokémon Yellow')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Games' }))
    expect(screen.getByLabelText(/Title/)).toHaveValue('Pokémon Yellow')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(async () =>
      expect(await games()).toMatchObject([
        { title: 'Pokémon Yellow', year: null, status: 'queued', note: '', source: null, coverUrl: null },
      ]),
    )
    expect(page()).toHaveTextContent(/^\/$/)
  })
})
