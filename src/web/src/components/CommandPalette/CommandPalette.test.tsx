import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CommandPaletteProvider, useCommandPalette } from './useCommandPalette'
import { CommandPalette } from './CommandPalette'

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(), resolveExternal: vi.fn(), navigate: vi.fn(), selected: vi.fn(), layout: vi.fn(),
}))
vi.mock('@/lib/queryhooks', () => ({
  useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }),
  useAllItems: () => ({ data: [] }),
  useSearch: () => ({ data: [] }),
}))
vi.mock('@/lib/libraryRuntime', () => ({ useSagaApi: () => ({ resolveExternal: mocks.resolveExternal }) }))
vi.mock('@/lib/HubContext', () => ({ useHub: () => ({ setSelectedItemId: mocks.selected, setDetailLayout: mocks.layout }) }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mocks.navigate }
})
vi.mock('./PickedForm', () => ({ PickedForm: (props: any) => (
  <div data-testid="picked-form" data-manual={String(props.manual)} data-title={props.initialManualTitle} data-category={props.initialManualCategory ?? ''}>
    <button onClick={() => props.onCancel()}>Cancel form</button>
    <button onClick={() => props.onCategoryChange?.('books')}>Set form category</button>
  </div>
) }))
vi.mock('@/components/ui/command', () => ({ CommandDialog: ({ children, open }: any) => open ? <div>{children}</div> : null }))

function Controls() {
  const { openCmdK, closeCmdK } = useCommandPalette()
  return <><button onClick={() => openCmdK({ mode: 'add' })}>Open add</button><button onClick={closeCmdK}>Close palette</button></>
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

beforeEach(() => {
  mocks.mutateAsync.mockReset().mockResolvedValue({ item: { id: 'created-id' } })
  mocks.resolveExternal.mockReset().mockResolvedValue(response([hit]))
  mocks.navigate.mockReset(); mocks.selected.mockReset(); mocks.layout.mockReset()
})

describe('CommandPalette lifecycle', () => {
  it('keeps one provider search input and removes it entirely in Manual entry', () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    expect(screen.getAllByPlaceholderText(/Type to search/)).toHaveLength(1)
    expect(screen.getAllByRole('tab', { name: 'Manual entry' })).toHaveLength(1)
    expect(screen.queryByText('Add manually', { selector: '.add-flow-heading' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Manual entry' }))
    expect(screen.queryByPlaceholderText(/Type to search/)).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Manual entry' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Search providers' })).toBeInTheDocument()
  })

  it('carries resolver title into manual entry and preserves a locked category', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    const input = screen.getByPlaceholderText(/Type to search/)
    fireEvent.change(input, { target: { value: 'm' } })
    fireEvent.click(screen.getByRole('button', { name: /Movies/ }))
    fireEvent.change(input, { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('tab', { name: 'Manual entry' }))
    const form = screen.getByTestId('picked-form')
    expect(form).toHaveAttribute('data-manual', 'true')
    expect(form).toHaveAttribute('data-title', 'dune')
    expect(form).toHaveAttribute('data-category', 'movies')
  })

  it('preserves manual title and selected category when switching tabs', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Manual entry' }))
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-title', 'dune')
    fireEvent.click(screen.getByRole('button', { name: 'Set form category' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Search providers' }))
    expect(screen.getByPlaceholderText(/Type to search/)).toHaveValue('dune')
    expect(screen.getByRole('button', { name: /Books/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Manual entry' }))
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-title', 'dune')
    expect(screen.getByTestId('picked-form')).toHaveAttribute('data-category', 'books')
  })

  it('submits the selected provider identity exactly once with empty notes', async () => {
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({
      category: 'movies', title: 'Dune', status: 'watchlist', notes: '', coverImage: hit.coverImage,
      year: 2021, providerIdentity: { source: 'omdb', externalId: 'tt123', canonicalUrl: hit.canonicalUrl },
    })
    expect(mocks.selected).toHaveBeenCalledWith('created-id')
  })

  it('blocks duplicate activation while create is pending', async () => {
    const pending = deferred<any>(); mocks.mutateAsync.mockReturnValue(pending.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune')); fireEvent.click(screen.getByText('Dune'))
    expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByText('Close palette'))
    await act(async () => pending.resolve({ item: { id: 'created-id' } }))
    expect(mocks.selected).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('retries an uncertain quick-add with the exact captured payload and token', async () => {
    mocks.mutateAsync.mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({ item: { id: 'created-id' } })
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(2))
    expect(mocks.mutateAsync.mock.calls[1][0]).toEqual(mocks.mutateAsync.mock.calls[0][0])
    expect(mocks.mutateAsync.mock.calls[1][0].submissionToken).toBeTruthy()
  })

  it('clears a quick-add operation on a fresh deliberate open', async () => {
    mocks.mutateAsync.mockRejectedValueOnce(new Error('uncertain')).mockResolvedValueOnce({ item: { id: 'created-id' } })
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument())
    fireEvent.click(screen.getByText('Close palette')); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText('Dune')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Dune'))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(2))
    expect(mocks.mutateAsync.mock.calls[1][0].submissionToken).not.toBe(mocks.mutateAsync.mock.calls[0][0].submissionToken)
  })

  it('shows resolver partial and empty/unavailable outcomes without hiding manual fallback', async () => {
    mocks.resolveExternal.mockResolvedValueOnce(response([], [{ category: 'anime', status: 'success' }, { category: 'movies', status: 'unavailable', message: 'offline' }]))
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText(/providers are unavailable/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Add manually' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Manual entry' })).toBeInTheDocument()
  })

  it('distinguishes a successful empty search from unavailable providers', async () => {
    mocks.resolveExternal.mockResolvedValueOnce(response([], [{ category: 'movies', status: 'success' }]))
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(screen.getByText(/No matches found/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Add manually' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Manual entry' })).toBeInTheDocument()
    expect(screen.queryByText(/unavailable/i)).not.toBeInTheDocument()
  })

  it('ignores a deferred resolver rejection after closing the palette', async () => {
    const stale = deferred<any>(); mocks.resolveExternal.mockReturnValueOnce(stale.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    fireEvent.change(screen.getByPlaceholderText(/Type to search/), { target: { value: ' dune' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByText('Close palette'))
    await act(async () => stale.reject(new Error('late provider failure')))
    fireEvent.click(screen.getByText('Open add'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/late provider failure/)).not.toBeInTheDocument()
  })

  it('ignores a stale deferred resolver response after changing to a short query', async () => {
    const stale = deferred<any>(); mocks.resolveExternal.mockReturnValueOnce(stale.promise)
    renderPalette(); fireEvent.click(screen.getByText('Open add'))
    const input = screen.getByPlaceholderText(/Type to search/)
    fireEvent.change(input, { target: { value: ' dune' } })
    await waitFor(() => expect(mocks.resolveExternal).toHaveBeenCalledOnce())
    fireEvent.change(input, { target: { value: 'd' } })
    await act(async () => stale.resolve(response([hit], [{ category: 'movies', status: 'success' }])))
    expect(screen.queryByText('Dune')).not.toBeInTheDocument()
  })
})
