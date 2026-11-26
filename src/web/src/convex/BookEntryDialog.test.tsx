import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BookEntryDialog } from './BookEntryDialog'

const { port, matchQuery } = vi.hoisted(() => ({ port: { searchProvider: vi.fn(), create: vi.fn() }, matchQuery: vi.fn(() => [] as Array<{ provider: string; id: string; itemId: string }>) }))
vi.mock('./BooksContext', () => ({ useBooksPort: () => port }))
vi.mock('convex/react', () => ({ useQuery: matchQuery }))

const result = {
  provider: 'openlibrary',
  id: '/works/OL27448W',
  title: 'The Left Hand of Darkness',
  author: 'Ursula K. Le Guin',
  summary: '',
  canonicalUrl: 'https://openlibrary.org/works/OL27448W',
  publishedYear: 1969,
  coverId: '842019',
}

function setup(onCreated = vi.fn(), onManualEntry = vi.fn()) {
  render(<BookEntryDialog open mode="provider" onClose={vi.fn()} onCreated={onCreated} onManualEntry={onManualEntry} />)
  return { onCreated, onManualEntry }
}

describe('BookEntryDialog Open Library flow', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    matchQuery.mockReturnValue([])
    port.create.mockResolvedValue({ id: 'items:created', created: true })
  })

  it.each(['manual', 'provider'] as const)('does not navigate from a delayed %s create after restore unmounts its owner', async mode => {
    let finish!: (value: { id: string; created: boolean }) => void
    port.create.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    port.searchProvider.mockResolvedValueOnce([result])
    const onCreated = vi.fn()
    const { unmount } = render(<BookEntryDialog open mode={mode} onClose={vi.fn()} onCreated={onCreated} onManualEntry={vi.fn()} />)
    if (mode === 'manual') {
      fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Delayed book' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add book' }))
    } else {
      fireEvent.change(screen.getByRole('textbox', { name: 'Search title or author' }), { target: { value: result.title } })
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      fireEvent.click(await screen.findByRole('button', { name: /The Left Hand of Darkness/ }))
    }
    await waitFor(() => expect(port.create).toHaveBeenCalledOnce())
    unmount()
    await act(async () => { finish({ id: 'old-generation-item', created: true }) })
    expect(onCreated).not.toHaveBeenCalled()
  })

  it('does not show an empty outcome before a successful search completes and resets it when query changes', async () => {
    let finishSearch!: (value: typeof result[]) => void
    port.searchProvider.mockImplementationOnce(() => new Promise(resolve => { finishSearch = resolve }))
    setup()
    const input = screen.getByRole('textbox', { name: 'Search title or author' })
    fireEvent.change(input, { target: { value: 'no matching book' } })
    expect(screen.queryByText(/No results found/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(port.searchProvider).toHaveBeenCalledOnce())
    fireEvent.change(input, { target: { value: 'edited while loading' } })
    expect(screen.queryByText(/No results found/)).not.toBeInTheDocument()
    finishSearch([])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled())
    expect(screen.queryByText(/No results found/)).not.toBeInTheDocument()
  })

  it('keeps a selected create locked through typing, Enter, manual entry, and cancel until it settles', async () => {
    let settleCreate!: (result: { id: string; created: boolean }) => void
    port.searchProvider.mockResolvedValueOnce([result])
    port.create.mockImplementationOnce(() => new Promise(resolve => { settleCreate = resolve }))
    const onClose = vi.fn()
    const onCreated = vi.fn()
    const onManualEntry = vi.fn()
    render(<BookEntryDialog open mode="provider" onClose={onClose} onCreated={onCreated} onManualEntry={onManualEntry} />)
    const input = screen.getByRole('textbox', { name: 'Search title or author' })
    fireEvent.change(input, { target: { value: 'The Left Hand of Darkness' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const selected = await screen.findByRole('button', { name: /The Left Hand of Darkness/ })
    fireEvent.click(selected)
    await waitFor(() => expect(port.create).toHaveBeenCalledOnce())
    expect(input).toBeDisabled()
    fireEvent.change(input, { target: { value: 'another query' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Enter manually' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(selected)
    expect(port.searchProvider).toHaveBeenCalledOnce()
    expect(port.create).toHaveBeenCalledOnce()
    expect(onManualEntry).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(onCreated).not.toHaveBeenCalled()
    settleCreate({ id: 'items:created', created: true })
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('items:created'))
    expect(onCreated).toHaveBeenCalledOnce()
  })

  it('releases the create lock only after rejection and permits an explicit same identity retry', async () => {
    let rejectCreate!: (cause: Error) => void
    port.searchProvider.mockResolvedValueOnce([result])
    port.create.mockImplementationOnce(() => new Promise((_, reject) => { rejectCreate = reject }))
      .mockResolvedValueOnce({ id: 'books:created', created: true })
    const onCreated = vi.fn()
    setup(onCreated)
    const input = screen.getByRole('textbox', { name: 'Search title or author' })
    fireEvent.change(input, { target: { value: 'The Left Hand of Darkness' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const selected = await screen.findByRole('button', { name: /The Left Hand of Darkness/ })
    fireEvent.click(selected)
    await waitFor(() => expect(port.create).toHaveBeenCalledOnce())
    expect(input).toBeDisabled()
    rejectCreate(new Error('write unavailable'))
    expect(await screen.findByRole('alert')).toHaveTextContent('write unavailable')
    expect(input).toBeEnabled()
    fireEvent.click(selected)
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(port.create).toHaveBeenCalledTimes(2)
    expect(port.create.mock.calls[0]?.[0]).toEqual(port.create.mock.calls[1]?.[0])
  })

  it('distinguishes a confirmed empty result from an outage, then recovers and offers manual entry', async () => {
    port.searchProvider.mockRejectedValueOnce(new Error('Open Library could not be reached. Check your connection and try again.'))
      .mockResolvedValueOnce([])
    const { onManualEntry } = setup()
    const input = screen.getByRole('textbox', { name: 'Search title or author' })
    fireEvent.change(input, { target: { value: 'a title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be reached')
    expect(screen.queryByText('No results found. You can try another search or enter the book manually.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('status', {}, { timeout: 3_000 })).toHaveTextContent('No results found')
    fireEvent.click(screen.getByRole('button', { name: 'Enter manually' }))
    expect(onManualEntry).toHaveBeenCalledOnce()
  })

  it('does not let an older search replace the newer results and creates the selected work once', async () => {
    let resolveOld!: (value: typeof result[]) => void
    port.searchProvider.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
      .mockResolvedValueOnce([result])
    const { onCreated } = setup()
    const input = screen.getByRole('textbox', { name: 'Search title or author' })
    fireEvent.change(input, { target: { value: 'old search' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(port.searchProvider).toHaveBeenCalledOnce())
    fireEvent.change(input, { target: { value: 'The Left Hand of Darkness' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    resolveOld([{ ...result, id: '/works/OL1W', title: 'Stale result' }])
    await waitFor(() => expect(port.searchProvider).toHaveBeenCalledTimes(2), { timeout: 3_000 })
    expect(await screen.findByRole('button', { name: /The Left Hand of Darkness/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Stale result')).not.toBeInTheDocument())

    const selected = screen.getByRole('button', { name: /The Left Hand of Darkness/ })
    fireEvent.click(selected)
    fireEvent.click(selected)
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(port.create).toHaveBeenCalledOnce()
    expect(port.create).toHaveBeenCalledWith({
      title: 'The Left Hand of Darkness',
      author: 'Ursula K. Le Guin',
      publishedYear: 1969,
      retryKey: expect.any(String),
      source: {
        provider: 'openlibrary',
        id: '/works/OL27448W',
        summary: '',
        canonicalUrl: 'https://openlibrary.org/works/OL27448W',
        coverId: '842019',
      },
    })
    expect(port.create.mock.calls[0]?.[0]).not.toHaveProperty('note')
    expect(port.create.mock.calls[0]?.[0]).not.toHaveProperty('totalPages')
  })

  it('retries a failed create with the same provider identity and keeps provider text out of personal notes', async () => {
    port.searchProvider.mockResolvedValueOnce([{ ...result, summary: 'A provider supplied description.' }])
    port.create.mockRejectedValueOnce(new Error('temporary write failure')).mockResolvedValueOnce({ id: 'items:created', created: true })
    const { onCreated } = setup()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search title or author' }), { target: { value: 'The Left Hand of Darkness' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const selected = await screen.findByRole('button', { name: /The Left Hand of Darkness/ })
    fireEvent.click(selected)
    expect(await screen.findByRole('alert')).toHaveTextContent('temporary write failure')
    fireEvent.click(selected)
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
    expect(port.create).toHaveBeenCalledTimes(2)
    expect(port.create.mock.calls[0]?.[0]).toEqual(port.create.mock.calls[1]?.[0])
    expect(port.create.mock.calls[0]?.[0]).toMatchObject({
      source: { provider: 'openlibrary', id: '/works/OL27448W', summary: 'A provider supplied description.' },
    })
    expect(port.create.mock.calls[0]?.[0]).not.toHaveProperty('note')
  })

  it('opens an authoritative match outside the loaded gallery without creating', async () => {
    port.searchProvider.mockResolvedValueOnce([result])
    matchQuery.mockReturnValue([{ provider: result.provider, id: result.id, itemId: 'items:older' }])
    const { onCreated } = setup()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search title or author' }), { target: { value: result.title } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    const selected = await screen.findByRole('button', { name: /In your library/ })
    fireEvent.click(selected)
    expect(onCreated).toHaveBeenCalledWith('items:older')
    expect(port.create).not.toHaveBeenCalled()
  })
})
