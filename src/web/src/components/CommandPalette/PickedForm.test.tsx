import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { PickedForm, PickedFormView } from './PickedForm'
import type { PickedItem } from './primitives'
import { validatePaletteManual } from '@/convex/usePaletteManual'

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn(), navigate: vi.fn() }))
vi.mock('@/lib/queryhooks', () => ({ useCreateItem: () => ({ mutateAsync: mocks.mutateAsync }) }))
vi.mock('@/components/LocalCoverInput', () => ({ LocalCoverInput: ({ onChange, onProcessing }: { onChange: (url: string | null, bytes: { mimeType: 'image/webp'; dataBase64: string } | undefined) => void; onProcessing?: (processing: boolean) => void }) => <><button type="button" onClick={() => onChange(null, { mimeType: 'image/webp', dataBase64: 'ZGF0YQ==' })}>Choose local bytes</button><button type="button" onClick={() => onChange('https://covers.test/new.webp', undefined)}>Use remote URL</button><button type="button" onClick={() => onChange("not a url", undefined)}>Use malformed URL</button><button type="button" onClick={() => onChange("http://example.test/a", undefined)}>Use HTTP URL</button><button type="button" onClick={() => onProcessing?.(true)}>Start cover processing</button><button type="button" onClick={() => onProcessing?.(false)}>Finish cover processing</button></> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mocks.navigate }
})

const picked: PickedItem = { title: 'Carried title', category: 'books' }
const success = { item: { id: 'item-1' } }
function renderForm(props: Partial<React.ComponentProps<typeof PickedForm>> = {}, strict = false) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  const form = <MemoryRouter><PickedForm picked={null} manual onSubmit={onSubmit} onCancel={onCancel} {...props} /></MemoryRouter>
  const view = render(strict ? <React.StrictMode>{form}</React.StrictMode> : form)
  return { ...view, onSubmit, onCancel }
}
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', { configurable: true, value: vi.fn(() => false) })
  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', { configurable: true, value: vi.fn() })
  mocks.mutateAsync.mockReset(); mocks.navigate.mockReset(); vi.mocked(toast.success).mockReset(); vi.mocked(toast.error).mockReset(); mocks.mutateAsync.mockResolvedValue(success)
})

describe('PickedForm manual entry', () => {
  it.each(['Use malformed URL', 'Use HTTP URL'])('allows correction after %s without a write', async (choice) => {
    const user = userEvent.setup()
    const create = vi.fn().mockResolvedValue(success)
    render(<MemoryRouter><PickedFormView picked={null} manual onSubmit={vi.fn()} onCancel={vi.fn()} create={create} preflight={validatePaletteManual} /></MemoryRouter>)
    await user.type(screen.getByLabelText(/Title/), 'Correctable cover')
    await user.click(screen.getByRole('button', { name: choice }))
    fireEvent.submit(screen.getByLabelText(/Title/).closest('form')!)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(create).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/Title/)).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Use remote URL' }))
    await user.click(screen.getByRole('button', { name: 'Add to library' }))
    await waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(create.mock.calls[0][0].coverImage).toBe('https://covers.test/new.webp')
  })

  it('passes the same complete manual operation to an injected runtime on retry', async () => {
    const user = userEvent.setup()
    const create = vi.fn().mockRejectedValueOnce(new Error('controlled failure')).mockResolvedValueOnce(success)
    render(<MemoryRouter><PickedFormView picked={null} manual onSubmit={vi.fn()} onCancel={vi.fn()} create={create} /></MemoryRouter>)
    await user.type(screen.getByLabelText(/Title/), 'Runtime-bound title')
    await user.type(screen.getByLabelText(/Year/), '2021')
    await user.type(screen.getByLabelText(/Notes/), 'Personal note')
    await user.click(screen.getByRole('button', { name: 'Use remote URL' }))
    await user.click(screen.getByRole('button', { name: 'Add to library' }))
    await screen.findByRole('alert')
    expect(screen.getByLabelText(/Title/)).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    expect(create.mock.calls[0][0]).toEqual(create.mock.calls[1][0])
    expect(create.mock.calls[0][0]).toMatchObject({ title: 'Runtime-bound title', year: 2021, status: 'watchlist', notes: 'Personal note', coverImage: 'https://covers.test/new.webp' })
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
  })
  it('moves a manual draft off a category as soon as it becomes hidden', async () => {
    const create = vi.fn().mockResolvedValue(success)
    const props = { picked: null, manual: true, initialManualCategory: 'movies' as const, allowedCategories: ['movies', 'books'] as ('movies' | 'books')[], onSubmit: vi.fn(), onCancel: vi.fn(), create }
    const view = render(<MemoryRouter><PickedFormView {...props} /></MemoryRouter>)
    await userEvent.setup().type(screen.getByLabelText(/Title/), 'Visible draft')
    view.rerender(<MemoryRouter><PickedFormView {...props} allowedCategories={['books']} /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true'))
    expect(screen.queryByRole('radio', { name: 'Movies' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(create.mock.calls[0][0].category).toBe('books')
  })

  it('remains submit-capable after React Strict Mode effect replay', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({}, true)
    await user.type(screen.getByLabelText(/Title/), 'Strict mode movie')
    const addButton = screen.getByRole('button', { name: 'Add to library' })
    expect(addButton).toBeEnabled()
    await user.click(addButton)
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ category: 'movies', title: 'Strict mode movie', notes: '' })
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('updates an untouched manual title from provider search but never overwrites an edited draft', async () => {
    const user = userEvent.setup()
    const props = { picked: null, manual: true, initialManualTitle: 'First query', onSubmit: vi.fn(), onCancel: vi.fn() }
    const view = render(<MemoryRouter><PickedForm {...props} /></MemoryRouter>)
    const title = screen.getByLabelText(/Title/)
    expect(title).toHaveValue('First query')
    view.rerender(<MemoryRouter><PickedForm {...props} initialManualTitle="Provider title" /></MemoryRouter>)
    expect(title).toHaveValue('Provider title')
    await user.clear(title)
    await user.type(title, 'My manual edit')
    view.rerender(<MemoryRouter><PickedForm {...props} initialManualTitle="Another provider title" /></MemoryRouter>)
    expect(title).toHaveValue('My manual edit')
  })

  it('offers exactly the five primary categories, not Food', () => {
    renderForm()
    expect(screen.getByRole('radiogroup', { name: 'Category' }).querySelectorAll('button')).toHaveLength(5)
    expect(screen.queryByRole('button', { name: 'Food' })).not.toBeInTheDocument()
  })

  it('carries a picked title and category into the form', () => {
    renderForm({ picked })
    expect(screen.getByLabelText(/Title/)).toHaveValue('Carried title')
    expect(screen.getByText('Selected · Books')).toBeInTheDocument()
  })

  it('submits optimized local bytes as the exclusive cover representation', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Local art')
    await user.click(screen.getByRole('button', { name: 'Choose local bytes' }))
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ localCover: { mimeType: 'image/webp', dataBase64: 'ZGF0YQ==' } })
    expect(mocks.mutateAsync.mock.calls[0][0]).not.toHaveProperty('coverImage')
  })

  it('switching from local bytes to a remote URL clears local payload bytes', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Remote art')
    await user.click(screen.getByRole('button', { name: 'Choose local bytes' }))
    await user.click(screen.getByRole('button', { name: 'Use remote URL' }))
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ coverImage: 'https://covers.test/new.webp' })
    expect(mocks.mutateAsync.mock.calls[0][0]).not.toHaveProperty('localCover')
  })

  it('disables save while client-side cover processing is unsettled', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Processing cover')
    const add = screen.getByRole('button', { name: /Add/ })
    await user.click(screen.getByRole('button', { name: 'Start cover processing' }))
    expect(add).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Finish cover processing' }))
    expect(add).toBeEnabled()
  })

  it('blocks whitespace-only titles', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), '   ')
    fireEvent.submit(screen.getByRole('button', { name: /Add/ }).closest('form')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Title is required')
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
  })

  it('submits on Enter and ignores a second submit while the request is pending', async () => {
    const user = userEvent.setup()
    const pending = deferred<typeof success>()
    mocks.mutateAsync.mockReturnValue(pending.promise)
    renderForm()
    const title = screen.getByLabelText(/Title/)
    await user.type(title, 'Enter title{Enter}')
    fireEvent.submit(title.closest('form')!)
    expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    pending.resolve(success)
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledOnce())
  })

  it('does not report success or navigate when a pending manual create is dismissed', async () => {
    const user = userEvent.setup()
    const pending = deferred<typeof success>()
    mocks.mutateAsync.mockReturnValue(pending.promise)
    const { unmount, onSubmit } = renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Dismissed item')
    await user.click(screen.getByRole('button', { name: /Add/ }))
    unmount()
    pending.resolve(success)
    await act(async () => { await pending.promise })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('retains the captured payload and token after an unknown failure, locks fields, then retries', async () => {
    const user = userEvent.setup()
    mocks.mutateAsync.mockRejectedValueOnce(new Error('network uncertain')).mockResolvedValueOnce(success)
    renderForm()
    const title = screen.getByLabelText(/Title/) as HTMLInputElement
    const category = screen.getByRole('radiogroup', { name: 'Category' })
    await user.type(title, 'Attempted item')
    await user.click(within(category).getByRole('radio', { name: /Series/ }))
    await user.click(screen.getByRole('button', { name: 'Choose local bytes' }))
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await screen.findByRole('alert')
    expect(title).toBeDisabled()
    expect(within(category).getByRole('radio', { name: /Series/ })).toBeDisabled()
    fireEvent.change(title, { target: { value: 'Changed during retry' } })
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(mocks.mutateAsync).toHaveBeenCalledTimes(2)
    const first = mocks.mutateAsync.mock.calls[0][0]
    const retry = mocks.mutateAsync.mock.calls[1][0]
    expect(retry).toEqual(first)
    expect(retry.submissionToken).toBe(first.submissionToken)
    expect(retry).toMatchObject({ category: 'series', title: 'Attempted item', notes: '', localCover: { mimeType: 'image/webp', dataBase64: 'ZGF0YQ==' } })
    expect(retry).not.toHaveProperty('coverImage')
    expect(retry).not.toHaveProperty('externalId')
    expect(retry).not.toHaveProperty('providerIdentity')
  })

  it('uses a fresh token for a new mounted form', async () => {
    const user = userEvent.setup()
    const first = renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Same item')
    await user.click(screen.getByRole('button', { name: /Add/ }))
    first.unmount()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Same item')
    await user.click(screen.getByRole('button', { name: /Add/ }))
    expect(mocks.mutateAsync).toHaveBeenCalledTimes(2)
    expect(mocks.mutateAsync.mock.calls[0][0].submissionToken).not.toBe(mocks.mutateAsync.mock.calls[1][0].submissionToken)
  })

  it('calls the parent cancellation callback', async () => {
    const user = userEvent.setup()
    const { onCancel } = renderForm()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('lets Radix dismiss the status menu when no Escape callback is supplied', async () => {
    const user = userEvent.setup()
    renderForm()
    const status = screen.getByRole('combobox', { name: 'Status' })
    await user.click(status)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(status).toBeInTheDocument()
  })

  it('submits the chosen manual category, optional year, and status without notes', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Rated manual entry')
    await user.click(screen.getByRole('radio', { name: /Books/ }))
    await user.type(screen.getByLabelText(/Year/), '2024')
    const status = screen.getByRole('combobox', { name: 'Status' })
    await user.click(status)
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(status).toHaveTextContent('Completed')
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ category: 'books', title: 'Rated manual entry', year: 2024, status: 'completed', notes: '' })
  })

  it.each(['anime', 'movies', 'books', 'series', 'games'] as const)('submits a manual %s without provider identity or notes', async categoryKey => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), `Title ${categoryKey}`)
    await user.click(screen.getByRole('radio', { name: new RegExp(`^.*${categoryKey === 'anime' ? 'Anime' : categoryKey[0].toUpperCase() + categoryKey.slice(1)}$`) }))
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ category: categoryKey, title: `Title ${categoryKey}`, notes: '' })
    expect(mocks.mutateAsync.mock.calls[0][0]).not.toHaveProperty('providerIdentity')
    expect(mocks.mutateAsync.mock.calls[0][0]).not.toHaveProperty('externalId')
  })

  it('round-trips explicit category changes from the parent without resetting the manual draft', async () => {
    const user = userEvent.setup()
    const props = { picked: null, manual: true, initialManualTitle: 'Prefill', initialManualCategory: 'movies' as const, onSubmit: vi.fn(), onCancel: vi.fn(), onCategoryChange: vi.fn() }
    const view = render(<MemoryRouter><PickedForm {...props} /></MemoryRouter>)
    await user.clear(screen.getByLabelText(/Title/))
    await user.type(screen.getByLabelText(/Title/), 'Edited title')
    await user.click(screen.getByRole('radio', { name: 'Books' }))
    expect(props.onCategoryChange).toHaveBeenCalledWith('books')
    view.rerender(<MemoryRouter><PickedForm {...props} initialManualCategory="books" initialManualTitle="New query" /></MemoryRouter>)
    expect(screen.getByLabelText(/Title/)).toHaveValue('Edited title')
    expect(screen.getByRole('radio', { name: 'Books' })).toHaveAttribute('aria-checked', 'true')
  })

  it('keeps notes multiline on Enter and submits them on Ctrl+Enter', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/Title/), 'Notes item')
    const notes = screen.getByLabelText(/Notes/)
    await user.type(notes, 'First line{Enter}Second line')
    expect(notes).toHaveValue('First line\nSecond line')
    await user.keyboard('{Control>}{Enter}{/Control}')
    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledOnce())
    expect(mocks.mutateAsync.mock.calls[0][0]).toMatchObject({ notes: 'First line\nSecond line' })
  })

  it('freezes category and payload after an uncertain create even if parent category changes', async () => {
    const user = userEvent.setup()
    const props = { picked: null, manual: true, initialManualCategory: 'movies' as const, onSubmit: vi.fn(), onCancel: vi.fn() }
    mocks.mutateAsync.mockRejectedValueOnce(new Error('network uncertain')).mockResolvedValueOnce(success)
    const view = render(<MemoryRouter><PickedForm {...props} /></MemoryRouter>)
    await user.type(screen.getByLabelText(/Title/), 'Frozen payload')
    await user.click(screen.getByRole('radio', { name: 'Series' }))
    await user.click(screen.getByRole('button', { name: /Add/ }))
    await screen.findByRole('alert')
    view.rerender(<MemoryRouter><PickedForm {...props} initialManualCategory="books" /></MemoryRouter>)
    expect(screen.getByRole('radio', { name: 'Series' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Books' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(mocks.mutateAsync.mock.calls[1][0]).toEqual(mocks.mutateAsync.mock.calls[0][0])
    expect(mocks.mutateAsync.mock.calls[1][0]).toMatchObject({ category: 'series', title: 'Frozen payload' })
  })
})
