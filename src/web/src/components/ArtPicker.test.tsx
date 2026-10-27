import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtPicker } from './ArtPicker'

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), getCoverAlternates: vi.fn() }))
vi.mock('@/lib/queryhooks', () => ({ useUpdateItem: () => ({ mutate: mocks.mutate, isPending: false }) }))
vi.mock('@/lib/libraryRuntime', () => ({ useSagaApi: () => ({ getCoverAlternates: mocks.getCoverAlternates }) }))
vi.mock('@/components/LocalCoverInput', () => ({ LocalCoverInput: ({ value, onChange, onProcessing }: { value: string | null; onChange: (url: string | null, bytes: { mimeType: 'image/webp'; dataBase64: string } | null | undefined) => void; onProcessing?: (processing: boolean) => void }) => <div><span>{value}</span><button onClick={() => onChange(null, { mimeType: 'image/webp', dataBase64: 'ZGF0YQ==' })}>Replace with local</button><button onClick={() => onChange('https://covers.test/remote.webp', undefined)}>Use remote cover</button><button onClick={() => onChange(null, null)}>Remove existing local cover</button><button onClick={() => onProcessing?.(true)}>Begin cover processing</button><button onClick={() => onProcessing?.(false)}>Finish cover processing</button></div> }))
const localUrl = '/api/libraries/personal/items/item-1/cover?v=old'
beforeEach(() => { mocks.mutate.mockReset(); mocks.getCoverAlternates.mockReset().mockResolvedValue({ alternates: [] }) })

function renderPicker(currentCover: string | null = localUrl) {
  const onOpenChange = vi.fn()
  render(<ArtPicker itemId="item-1" currentCover={currentCover} open onOpenChange={onOpenChange} />)
  return { onOpenChange }
}

describe('ArtPicker local-cover updates', () => {
  it('does not send an unchanged server-local reference back as a remote URL', async () => {
    renderPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(mocks.mutate).not.toHaveBeenCalled()
  })

  it('replaces a server-local reference with local bytes only', async () => {
    renderPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Replace with local' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mocks.mutate.mock.calls[0][0]).toEqual({ id: 'item-1', localCover: { mimeType: 'image/webp', dataBase64: 'ZGF0YQ==' } })
  })

  it('sends an edit URL without adding local-cover bytes', async () => {
    renderPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Use remote cover' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mocks.mutate.mock.calls[0][0]).toEqual({ id: 'item-1', coverImage: 'https://covers.test/remote.webp' })
  })

  it('removes a server-local cover through the null sentinel', async () => {
    renderPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Remove existing local cover' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mocks.mutate.mock.calls[0][0]).toEqual({ id: 'item-1', localCover: null })
  })

  it('clears abandoned cover processing when reopened', async () => {
    const onOpenChange = vi.fn()
    const view = render(<ArtPicker itemId="item-1" currentCover={localUrl} open onOpenChange={onOpenChange} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Begin cover processing' }))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    view.rerender(<ArtPicker itemId="item-1" currentCover={localUrl} open={false} onOpenChange={onOpenChange} />)
    view.rerender(<ArtPicker itemId="item-1" currentCover={localUrl} open onOpenChange={onOpenChange} />)
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('does not let an earlier save callback close a newly opened picker', async () => {
    const onOpenChange = vi.fn()
    const view = render(<ArtPicker itemId="item-1" currentCover={localUrl} open onOpenChange={onOpenChange} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use remote cover' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const callbacks = mocks.mutate.mock.calls[0][1]
    view.rerender(<ArtPicker itemId="item-1" currentCover={localUrl} open={false} onOpenChange={onOpenChange} />)
    view.rerender(<ArtPicker itemId="item-1" currentCover={localUrl} open onOpenChange={onOpenChange} />)
    onOpenChange.mockClear()
    callbacks.onSuccess({ item: { coverImage: 'https://covers.test/old.webp' } })
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
