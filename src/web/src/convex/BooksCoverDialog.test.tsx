import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BooksCoverDialog } from './BooksCoverDialog'

const { port } = vi.hoisted(() => ({ port: { saveCover: vi.fn(), removeCover: vi.fn(), restoreProviderCover: vi.fn(), loadProviderCover: vi.fn() } }))
vi.mock('./BooksContext', () => ({
  useBooksPort: () => port,
  bookId: (value: string) => value,
}))

describe('BooksCoverDialog', () => {
  it('shows and allows removal of an uploaded replacement after reopening', async () => {
    const user = userEvent.setup()
    port.removeCover.mockResolvedValue(null)
    port.saveCover.mockResolvedValue(undefined)
    const onClose = vi.fn()
    const view = render(<BooksCoverDialog id="book" open coverImage="old-cover.png" onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: 'Remove cover' }))
    await waitFor(() => expect(port.removeCover).toHaveBeenCalledOnce())
    expect(screen.queryByRole('img', { name: 'Current book cover' })).not.toBeInTheDocument()

    view.rerender(<BooksCoverDialog id="book" open={false} coverImage={null} onClose={onClose} />)
    view.rerender(<BooksCoverDialog id="book" open coverImage="replacement-cover.png" onClose={onClose} />)
    expect(await screen.findByRole('img', { name: 'Current book cover' })).toHaveAttribute('src', 'replacement-cover.png')
    expect(screen.getByRole('button', { name: 'Remove cover' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save artwork' })).toBeDisabled()
  })

  it('preserves a failed upload for retry and clears the file when the item changes', async () => {
    const user = userEvent.setup()
    port.saveCover.mockRejectedValueOnce(new Error('temporary upload failure')).mockResolvedValue(undefined)
    const view = render(<BooksCoverDialog id="first" open coverImage={null} onClose={vi.fn()} />)
    const file = new File(['cover'], 'cover.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Cover image'), { target: { files: [file] } })
    await user.click(screen.getByRole('button', { name: 'Save artwork' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('temporary upload failure')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
    view.rerender(<BooksCoverDialog id="second" open coverImage={null} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Save artwork' })).toBeDisabled()
  })

  it('keeps restore-provider and remove-all actions distinct and labels the active source', async () => {
    const user = userEvent.setup()
    port.restoreProviderCover.mockResolvedValue('ready')
    port.removeCover.mockResolvedValue(null)
    render(<BooksCoverDialog id="provider-book" open coverImage="custom-cover.jpg" coverMode="custom" coverState="ready" providerCoverAvailable hasProviderSource onClose={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Custom artwork is active')
    await user.click(screen.getByRole('button', { name: 'Restore Open Library artwork' }))
    await waitFor(() => expect(port.restoreProviderCover).toHaveBeenCalledWith({ id: 'provider-book' }))
  })

  it('keeps the retained custom artwork visible and reports recovery when provider restore fails', async () => {
    const user = userEvent.setup()
    port.restoreProviderCover.mockRejectedValueOnce(new Error('[CONVEX A(bookCovers:restoreProvider)] Server Error Uncaught Error: Open Library cover request failed (HTTP 503). Retry once from artwork settings.\n    at fetchOpenLibraryCover (../convex/providerCover.ts:89:24)'))
    render(<BooksCoverDialog id="provider-book" open coverImage="retained-custom.jpg" coverMode="custom" coverState="ready" hasProviderSource onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Restore Open Library artwork' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your current artwork choice is unchanged')
    expect(screen.getByRole('alert')).not.toHaveTextContent('[CONVEX')
    expect(screen.getByRole('alert')).not.toHaveTextContent('at fetchOpenLibraryCover')
    expect(screen.getByRole('img', { name: 'Current book cover' })).toHaveAttribute('src', 'retained-custom.jpg')
    expect(screen.getByRole('status')).toHaveTextContent('Custom artwork is active')
  })

  it.each(['restore', 'retry'] as const)('does not expose unknown Convex errors during provider %s', async action => {
    const user = userEvent.setup()
    const cause = new Error('[CONVEX A(bookCovers:provider)] Server Error Uncaught Error: invalid provider payload\n    at validateCover (../convex/providerCover.ts:12:3)')
    const restoring = action === 'restore'
    const operation = restoring ? port.restoreProviderCover : port.loadProviderCover
    operation.mockRejectedValueOnce(cause)
    render(<BooksCoverDialog id="provider-book" open coverImage="retained-cover.jpg" coverMode={restoring ? 'custom' : 'provider'} coverState={restoring ? 'ready' : 'failed'} hasProviderSource providerRetryAvailable onClose={vi.fn()} />)
    const name = restoring ? 'Restore Open Library artwork' : 'Retry Open Library artwork'
    await user.click(screen.getByRole('button', { name }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(restoring ? 'Could not restore Open Library artwork. Retry.' : 'Open Library artwork could not be loaded. Retry once.')
    expect(alert).not.toHaveTextContent('[CONVEX')
    expect(alert).not.toHaveTextContent('invalid provider payload')
    expect(alert).not.toHaveTextContent('at validateCover')
    expect(screen.getByRole('img', { name: 'Current book cover' })).toHaveAttribute('src', 'retained-cover.jpg')
    expect(screen.getByRole('button', { name })).toBeEnabled()
  })

  it('offers only the one persisted provider retry, invokes it, and reports custom replacement failure honestly', async () => {
    const user = userEvent.setup()
    port.loadProviderCover.mockResolvedValueOnce('ready')
    const view = render(<BooksCoverDialog id="provider-book" open coverImage="old-cover.jpg" coverMode="provider" coverState="failed" providerCoverAvailable hasProviderSource providerRetryAvailable onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Retry Open Library artwork' }))
    await waitFor(() => expect(port.loadProviderCover).toHaveBeenCalledWith({ id: 'provider-book', retry: true }))
    view.rerender(<BooksCoverDialog id="provider-book" open coverImage="old-cover.jpg" coverMode="provider" coverState="failed" providerCoverAvailable hasProviderSource providerRetryAvailable={false} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Retry Open Library artwork' })).not.toBeInTheDocument()
    view.rerender(<BooksCoverDialog id="provider-book" open coverImage="old-cover.jpg" coverMode="provider" coverState="custom_failed" providerCoverAvailable hasProviderSource onClose={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Your previous artwork is unchanged')
    expect(screen.getByRole('img', { name: 'Current book cover' })).toHaveAttribute('src', 'old-cover.jpg')
  })
})
