import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { CommandPaletteProvider, useCommandPalette } from './useCommandPalette'
import { PickedForm, type PickedFormProps } from './PickedForm'
import { CommandPalette as Palette, type PaletteHooks } from './CommandPalette'

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(), resolveExternal: vi.fn(), navigate: vi.fn(), selected: vi.fn(), layout: vi.fn(), search: vi.fn(), allItems: [] as any[],
}))
vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ setSelectedItemId: mocks.selected, setDetailLayout: mocks.layout }) }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mocks.navigate }
})
vi.mock('./PickedForm', () => ({ PickedForm: (props: any) => (
  <div data-testid="picked-form" data-manual={String(props.manual)} data-title={props.initialManualTitle} data-category={props.initialManualCategory ?? ''} data-allowed-categories={props.allowedCategories?.join(',') ?? ''}>
    <button onClick={() => props.onCancel()}>Cancel form</button>
    <button onClick={() => props.onCategoryChange?.('books')}>Set form category</button>
  </div>
) }))
vi.mock('@/components/ui/command', () => ({ CommandDialog: ({ children, open }: any) => open ? <div>{children}</div> : null }))

const FormStub = PickedForm as unknown as React.ComponentType<PickedFormProps>
const defaultHooks: PaletteHooks = {
  useNavigate: (() => mocks.navigate) as unknown as PaletteHooks['useNavigate'],
  useAllItems: () => ({ data: mocks.allItems }),
  useSearch: (...args: unknown[]) => { mocks.search(...args); return { data: [] } },
  useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }),
  useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }),
}
const CommandPalette = (props: Partial<React.ComponentProps<typeof Palette>>) => <Palette hooks={defaultHooks} Form={FormStub} {...props} />

function Controls() {
  const { openCmdK, closeCmdK } = useCommandPalette()
  return <><button onClick={() => openCmdK({ mode: 'add' })}>Open add</button><button onClick={() => openCmdK({ mode: 'add', addCategory: 'books' })}>Open books add</button><button onClick={() => openCmdK()}>Open search</button><button onClick={closeCmdK}>Close palette</button></>
}
function renderPalette() {
  return render(<MemoryRouter><CommandPaletteProvider><Controls /><CommandPalette /></CommandPaletteProvider></MemoryRouter>)
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const response = (results: any[] = [], outcomes: any[] = []) => ({ results, outcomes })
const hit = { source: 'omdb', externalId: 'tt123', category: 'movies', title: 'Dune', year: 2021, coverImage: 'https://img/dune.jpg', canonicalUrl: 'https://example/dune' }
const titleInput = () => screen.getByPlaceholderText(/Search/)
const categoryRadio = (label: RegExp) => screen.getByRole('radio', { name: label })

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  localStorage.clear()
  mocks.mutateAsync.mockReset().mockResolvedValue({ item: { id: 'created-id' } })
  mocks.resolveExternal.mockReset().mockResolvedValue(response([hit]))
  mocks.navigate.mockReset(); mocks.selected.mockReset(); mocks.layout.mockReset(); mocks.search.mockReset(); mocks.allItems = []
})

describe('CommandPalette Search and Add flows', () => {
  it('never sends an empty category scope while a selected search category becomes hidden', () => {
    const scopes: string[][] = []
    const runtime = {
      useNavigate: () => mocks.navigate,
      useAllItems: () => ({ data: [] }),
      useSearch: (_query: string, _category?: any, categories?: any[]) => { scopes.push(categories ?? []); return { data: [] } },
      useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }),
      useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }),
    }
    const tree = (categories: ('movies' | 'books')[]) => <MemoryRouter><CommandPaletteProvider><Controls /><CommandPalette hooks={runtime} Form={FormStub} allowedCategories={categories} /></CommandPaletteProvider></MemoryRouter>
    const view = render(tree(['movies', 'books']))
    fireEvent.click(screen.getByText('Open search'))
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter library categories' })).getByRole('button', { name: 'Movies' }))
    scopes.length = 0
    view.rerender(tree(['books']))
    expect(scopes.length).toBeGreaterThan(0)
    expect(scopes.every(scope => scope.length === 1 && scope[0] === 'books')).toBe(true)
  })

  it('limits Search/Add/manual category controls and requests to visible categories in supplied order', async () => {
    const runtime = {
      useNavigate: () => mocks.navigate,
      useAllItems: (categories?: string[]) => { expect(categories).toEqual(['books', 'movies']); return { data: [{ id: 'hidden', category: 'games' as const, title: 'Hidden game', createdAt: '', status: 'watchlist', rating: null }] } },
      useSearch: (query: string, _category?: any, categories?: any[]) => { mocks.search(query, categories); return { data: [{ id: 'hidden', category: 'games' as const, title: 'Hidden game' }] } },
      useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }),
      useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }),
    }
    render(<MemoryRouter><CommandPaletteProvider><Controls /><CommandPalette hooks={runtime} Form={FormStub} allowedCategories={['books', 'movies']} /></CommandPaletteProvider></MemoryRouter>)
    fireEvent.click(screen.getByText('Open search'))
    const filters = screen.getByRole('group', { name: 'Filter library categories' })
    expect(within(filters).getAllByRole('button').map(button => button.textContent)).toEqual(['All', 'Books', 'Movies'])
    fireEvent.change(titleInput(), { target: { value: 'hidden' } })
    expect(mocks.search).toHaveBeenLastCalledWith('hidden', ['books', 'movies'])
    expect(screen.queryByText('Hidden game')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Add' }))
    const providerChoices = screen.getByRole('radiogroup', { name: 'Choose one category' })
    expect(within(providerChoices).getAllByRole('radio').map(button => button.textContent)).toEqual(['Books', 'Movies'])
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-allowed-categories', 'books,movies')
  })

  it('discards and refuses activation of a provider result when its category is hidden', async () => {
    const tree = (categories: ('anime' | 'movies' | 'series' | 'books' | 'games')[]) => <MemoryRouter><CommandPaletteProvider><Controls /><CommandPalette hooks={{
      useNavigate: () => mocks.navigate, useAllItems: () => ({ data: [] }), useSearch: () => ({ data: [] }),
      useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }), useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }),
    }} Form={() => null} allowedCategories={categories} /></CommandPaletteProvider></MemoryRouter>
    mocks.resolveExternal.mockResolvedValue(response([hit]))
    const view = render(tree(['movies', 'books']))
    fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await screen.findByText('Dune')
    view.rerender(tree(['books']))
    expect(screen.queryByText('Dune')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Movies' })).not.toBeInTheDocument()
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
  })

  it('opens and selects a library result through injected runtime hooks', async () => {
    const runtime = {
      useNavigate: () => mocks.navigate,
      useAllItems: () => ({ data: [] }),
      useSearch: (query: string) => ({ data: query ? [{ id: 'runtime-id', category: 'books' as const, title: 'Runtime result' }] : [] }),
      useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }),
      useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }),
    }
    render(<MemoryRouter><CommandPaletteProvider><Controls /><CommandPalette hooks={runtime} Form={() => null} /></CommandPaletteProvider></MemoryRouter>)
    fireEvent.click(screen.getByText('Open search'))
    fireEvent.change(titleInput(), { target: { value: 'Runtime' } })
    fireEvent.keyDown(titleInput(), { key: 'Enter' })
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/books/runtime-id'))
    expect(mocks.selected).toHaveBeenCalledWith('runtime-id')
  })
  it('uses a desktop category context without changing the remembered default', () => {
    localStorage.setItem('saga.palette.addCategory', 'games')
    renderPalette()
    fireEvent.click(screen.getByText('Open books add'))
    expect(categoryRadio(/Books/)).toBeChecked()
    expect(localStorage.getItem('saga.palette.addCategory')).toBe('games')
    fireEvent.click(screen.getByText('Close palette'))
    fireEvent.click(screen.getByText('Open add'))
    expect(categoryRadio(/Games/)).toBeChecked()
  })
  it('collapses only idle Quick Add while keeping Manual, errors, and valid-empty feedback visible', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    const body = document.getElementById('palette-panel-add')!
    const footer = document.querySelector('.cmd-dialog-footer')!
    expect(body).not.toBeVisible()
    expect(screen.getByRole('button', { name: /Add manually/ })).toBeVisible()
    expect(footer).toHaveTextContent('Esc close palette')

    mocks.resolveExternal.mockResolvedValueOnce(response([], [{ category: 'movies', status: 'success' }]))
    fireEvent.change(titleInput(), { target: { value: 'missing title' } })
    await waitFor(() => expect(screen.getByText(/No matches found/)).toBeInTheDocument())
    expect(body).toBeVisible()
    expect(screen.getByRole('button', { name: /Add manually/ })).toBeVisible()
    expect(footer).toHaveTextContent('Esc close palette')
  })

  it('switches Search/Add from the visible shell and preserves each query', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open search'))
    fireEvent.change(titleInput(), { target: { value: 'library query' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Add' }))
    fireEvent.change(titleInput(), { target: { value: 'provider query' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Search' }))
    expect(titleInput()).toHaveValue('library query')
    fireEvent.click(screen.getByRole('tab', { name: 'Add' }))
    expect(titleInput()).toHaveValue('provider query')
  })

  it('shows library category filters under Search and keeps query while multi-selecting and resetting', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open search'))
    expect(screen.getByRole('group', { name: 'Filter library categories' })).toBeInTheDocument()
    fireEvent.change(titleInput(), { target: { value: 'Dune' } })
    fireEvent.click(screen.getByRole('button', { name: 'Movies' }))
    fireEvent.click(screen.getByRole('button', { name: 'Books' }))
    expect(titleInput()).toHaveValue('Dune')
    expect(mocks.search).toHaveBeenLastCalledWith('Dune', undefined, ['movies', 'books'])
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(titleInput()).toHaveValue('Dune')
    expect(mocks.search).toHaveBeenLastCalledWith('Dune', undefined, undefined)
  })

  it('uses default Movies, then searches the newly selected Add category after two characters', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledWith({ q: 'dune', category: 'movies' }, expect.any(AbortSignal)))

    mocks.resolveExternal.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    fireEvent.click(screen.getByRole('button', { name: /Back to quick add/ }))
    fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Books/))
    fireEvent.change(titleInput(), { target: { value: 'b' } })
    await act(async () => new Promise(resolve => setTimeout(resolve, 250)))
    expect(mocks.resolveExternal).not.toHaveBeenCalled()
    fireEvent.change(titleInput(), { target: { value: 'book' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledWith({ q: 'book', category: 'books' }, expect.any(AbortSignal)))
  })

  it.each([
    ['Anime', 'anime'], ['Movies', 'movies'], ['Games', 'games'], ['Books', 'books'], ['Series', 'series'],
  ])('uses the selected %s category in the Add placeholder', (label, category) => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(new RegExp(label)))
    expect(titleInput()).toHaveAttribute('placeholder', `Search ${category} by title…`)
  })

  it('keeps Search and Add queries independent and never searches providers from Manual', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open search'))
    fireEvent.change(titleInput(), { target: { value: 'library title' } })
    fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(titleInput(), { target: { value: 'manual title' } })
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-title', 'manual title')
    await act(async () => new Promise(resolve => setTimeout(resolve, 250)))
    expect(mocks.resolveExternal).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Back to quick add/ }))
    expect(titleInput()).toHaveValue('manual title')
    fireEvent.click(screen.getByRole('tab', { name: 'Search' }))
    expect(titleInput()).toHaveValue('library title')
  })

  it('does not route Enter from native mode controls to a loaded selected result', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Movies/)); fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    const addMode = screen.getByRole('tab', { name: 'Add' })
    addMode.focus()
    fireEvent.keyDown(addMode, { key: 'Enter' })
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.getByRole('tablist', { name: 'Palette mode' })).toBeInTheDocument()
  })

  it('retains title-input arrow and Enter shortcuts for the selected provider result', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Movies/)); fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    const input = titleInput()
    input.focus()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ title: 'Dune', category: 'movies' })
  })

  it('moves the single-choice Add category with keyboard arrow keys', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    const movies = categoryRadio(/Movies/)
    movies.focus()
    fireEvent.keyDown(movies, { key: 'ArrowRight' })
    expect(categoryRadio(/Books/)).toHaveAttribute('aria-checked', 'true')
    expect(categoryRadio(/Movies/)).toHaveAttribute('aria-checked', 'false')
    expect(document.activeElement).toBe(categoryRadio(/Books/))
  })

  it('keeps roving tab focus after scheduled work settles and associates Add in both subviews', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    const provider = screen.getByRole('tab', { name: 'Add' })
    const searchTab = screen.getByRole('tab', { name: 'Search' })
    expect(provider).toHaveAttribute('aria-controls', 'palette-panel-add')
    expect(document.getElementById('palette-panel-add')).toHaveAttribute('hidden')
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    provider.focus(); fireEvent.keyDown(provider, { key: 'Home' })
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(searchTab).toHaveFocus()
    expect(searchTab).toHaveAttribute('aria-selected', 'true')
    expect(provider).toHaveAttribute('aria-selected', 'false')
    fireEvent.keyDown(searchTab, { key: 'End' })
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(provider).toHaveFocus()
    expect(provider).toHaveAttribute('aria-selected', 'true')
    expect(searchTab).toHaveAttribute('aria-selected', 'false')
    fireEvent.keyDown(provider, { key: 'ArrowLeft' })
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(searchTab).toHaveFocus()
    expect(searchTab).toHaveAttribute('tabindex', '0')
    expect(provider).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(searchTab, { key: 'ArrowRight' })
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(provider).toHaveFocus()
    expect(provider).toHaveAttribute('tabindex', '0')
    expect(searchTab).toHaveAttribute('tabindex', '-1')
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    expect(provider).toHaveAttribute('aria-controls', 'palette-panel-add')
    expect(screen.getByRole('tabpanel', { name: 'Add' })).toHaveAttribute('id', 'palette-panel-add')
    expect(screen.getByRole('tabpanel', { name: 'Add' })).toBeVisible()
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
  })

  it('announces the keyboard-selected result without changing native result buttons', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Movies/)); fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByRole('button', { name: /Dune/ })).toBeInTheDocument())
    const result = screen.getByRole('button', { name: /Dune/ })
    expect(result).not.toHaveAttribute('role', 'option')
    fireEvent.keyDown(titleInput(), { key: 'ArrowDown' })
    expect(await screen.findByRole('status', { name: 'Selected result' })).toHaveTextContent('Dune')
    expect(result).toHaveAccessibleName(/Dune/)
  })

  it('Escape closes the palette from Manual instead of only returning to Quick add', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-category', 'movies')
    fireEvent.click(screen.getByText('Set form category'))
    fireEvent.keyDown(screen.getByTestId('picked-form'), { key: 'Escape' })
    expect(screen.queryByRole('tablist', { name: 'Palette mode' })).not.toBeInTheDocument()
  })

  it('switching to Search leaves the palette open and preserves Add category preference', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Series/))
    fireEvent.click(screen.getByRole('tab', { name: 'Search' }))
    expect(screen.getByRole('group', { name: 'Filter library categories' })).toBeInTheDocument()
    expect(screen.getByText('Close palette')).toBeInTheDocument()
  })

  it('submits the selected provider identity exactly once with empty notes', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.click(categoryRadio(/Movies/)); fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({
      category: 'movies', title: 'Dune', status: 'watchlist', notes: '', coverImage: hit.coverImage,
      year: 2021, providerIdentity: { source: 'omdb', externalId: 'tt123', canonicalUrl: hit.canonicalUrl },
    })
    expect(mocks.selected).toHaveBeenCalledWith('created-id')
  })

  it('opens an Add result already in the library instead of creating a duplicate', async () => {
    mocks.allItems = [{ id: 'already-added', category: 'movies', title: 'Dune', rating: null, status: 'watchlist' }]
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    expect(screen.getByText('✓ Added')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Dune'))
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(mocks.selected).toHaveBeenCalledWith('already-added')
  })

  it('blocks duplicate activation while create is pending and ignores completion after close', async () => {
    const pending = deferred<any>(); mocks.mutateAsync.mockReturnValue(pending.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune')); fireEvent.click(screen.getByText('Dune'))
    expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText('Close palette'))
    await act(async () => pending.resolve({ item: { id: 'created-id' } }))
    expect(mocks.selected).not.toHaveBeenCalled(); expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('retries uncertain quick-add with the exact captured payload and token', async () => {
    mocks.mutateAsync.mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({ item: { id: 'created-id' } })
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(2))
    expect(mocks.mutateAsync.mock.calls[1][0]).toEqual(mocks.mutateAsync.mock.calls[0][0])
    expect(mocks.mutateAsync.mock.calls[1][0].submissionToken).toBeTruthy()
  })

  it('retains transient resolver errors and valid empty-result feedback with Manual available', async () => {
    mocks.resolveExternal.mockResolvedValueOnce(response([], [{ category: 'movies', status: 'unavailable', message: 'offline' }]))
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(screen.getByText(/providers are unavailable/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add manually/ })).toBeInTheDocument()
  })

  it('aborts the old category request when the selected Add category changes', async () => {
    const stale = deferred<any>()
    mocks.resolveExternal.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(response([{ ...hit, title: 'Books result' }]))
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    fireEvent.change(titleInput(), { target: { value: 'dune' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledOnce())
    const movieSignal = mocks.resolveExternal.mock.calls[0][1] as AbortSignal
    fireEvent.click(categoryRadio(/Books/))
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledTimes(2))
    expect(movieSignal.aborted).toBe(true)
    expect(await screen.findByText('Books result')).toBeInTheDocument()
    await act(async () => stale.resolve(response([{ ...hit, title: 'Stale movie result' }])) )
    expect(screen.queryByText('Stale movie result')).not.toBeInTheDocument()
    expect(screen.getByText('Books result')).toBeInTheDocument()
  })

  it('aborts pending provider work and discards late results when entering Manual', async () => {
    const pending = deferred<any>()
    mocks.resolveExternal.mockReturnValueOnce(pending.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Books/))
    fireEvent.change(titleInput(), { target: { value: 'atlas' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledOnce())
    const signal = mocks.resolveExternal.mock.calls[0][1] as AbortSignal
    fireEvent.click(screen.getByRole('button', { name: /Add manually/ }))
    expect(signal.aborted).toBe(true)
    await act(async () => pending.resolve(response([{ ...hit, title: 'Late provider result' }])))
    expect(screen.queryByText('Late provider result')).not.toBeInTheDocument()
    expect(screen.getByRole('tabpanel', { name: 'Add' })).toBeVisible()
  })

  it('ignores stale resolver responses after query changes', async () => {
    const stale = deferred<any>(); mocks.resolveExternal.mockReturnValueOnce(stale.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add')); fireEvent.click(categoryRadio(/Movies/))
    const input = titleInput(); fireEvent.change(input, { target: { value: 'dune' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledOnce())
    fireEvent.change(input, { target: { value: 'd' } })
    await act(async () => stale.resolve(response([hit], [{ category: 'movies', status: 'success' }])))
    expect(screen.queryByText('Dune')).not.toBeInTheDocument()
  })
})
