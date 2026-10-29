import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalCoverInput } from './LocalCoverInput'

const mock = vi.hoisted(() => ({ normalize: vi.fn() }))
vi.mock('@/lib/localCover', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/localCover')>()
  return { ...actual, normalizeCoverFile: mock.normalize }
})
const bytes = { mimeType: 'image/webp' as const, dataBase64: 'd2VicA==' }
beforeEach(() => { mock.normalize.mockReset().mockResolvedValue(bytes) })

describe('LocalCoverInput', () => {
  it('renders a prominent full-aspect-ratio upload surface without changing the compact default', () => {
    const { container, rerender } = render(<LocalCoverInput value={null} onChange={vi.fn()} presentation="prominent" />)
    expect(screen.getByRole('button', { name: /Choose an image/ })).toBeInTheDocument()
    expect(container.querySelector('.local-cover-picker-prominent')).toBeInTheDocument()
    expect(screen.getByLabelText('Cover image URL')).toBeInTheDocument()
    rerender(<LocalCoverInput value={null} onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Browse image' })).toBeInTheDocument()
    expect(container.querySelector('.local-cover-picker-prominent')).not.toBeInTheDocument()
  })

  it('uses the same image normalization path for prominent chooser uploads', async () => {
    const onChange = vi.fn()
    render(<LocalCoverInput value={null} onChange={onChange} presentation="prominent" />)
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [new File(['image'], 'cover.png', { type: 'image/png' })] } })
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null, bytes))
    expect(mock.normalize).toHaveBeenCalledOnce()
    expect(screen.getByAltText('Cover preview')).toHaveAttribute('src', 'data:image/webp;base64,d2VicA==')
  })

  it('shows image replacement and removal controls for the prominent preview', () => {
    const onChange = vi.fn()
    render(<LocalCoverInput value="https://remote.test/cover.jpg" onChange={onChange} presentation="prominent" />)
    expect(screen.getByAltText('Cover preview')).toHaveAttribute('src', 'https://remote.test/cover.jpg')
    expect(screen.getByRole('button', { name: 'Replace image' })).toBeInTheDocument()
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByRole('button', { name: 'Replace cover image' }))
    expect(click).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
    expect(onChange).toHaveBeenCalledWith(null, undefined)
  })

  it('keeps the browse action, format help, and remove action as distinct stacked controls', () => {
    const { container } = render(<LocalCoverInput value="https://remote.test/cover.jpg" onChange={vi.fn()} />)
    const actions = container.querySelector('.local-cover-actions')!
    expect(actions).toHaveClass('local-cover-actions')
    expect(screen.getByRole('button', { name: 'Browse image' })).toHaveClass('local-cover-browse')
    expect(screen.getByText('or drop PNG, JPEG, WebP')).toHaveClass('local-cover-help')
    expect(screen.getByRole('button', { name: 'Remove cover' })).toHaveClass('local-cover-remove')
  })

  it('uses Browse to normalize a supported file and carries bytes instead of a URL', async () => {
    const onChange = vi.fn()
    render(<LocalCoverInput value="https://remote.test/cover.jpg" onChange={onChange} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['image'], 'cover.png', { type: 'image/png' })] } })
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null, bytes))
    expect(screen.getByAltText('Cover preview')).toHaveAttribute('src', 'data:image/webp;base64,d2VicA==')
  })

  it('shows decoder errors and leaves the pending value unchanged', async () => {
    mock.normalize.mockRejectedValueOnce(new Error('That file is not a valid image.'))
    const onChange = vi.fn()
    render(<LocalCoverInput value="https://remote.test/keep.webp" onChange={onChange} />)
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [new File(['bad'], 'bad.png', { type: 'image/png' })] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('not a valid image')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('accepts a dropped file and ignores a late completion after unmount', async () => {
    let resolve!: (value: typeof bytes) => void
    mock.normalize.mockReturnValueOnce(new Promise<typeof bytes>(done => { resolve = done }))
    const onChange = vi.fn()
    const view = render(<LocalCoverInput value={null} onChange={onChange} />)
    fireEvent.drop(view.container.querySelector('.local-cover-field')!, { dataTransfer: { files: [new File(['image'], 'cover.webp', { type: 'image/webp' })] } })
    expect(screen.getByRole('status')).toHaveTextContent('Optimizing')
    view.unmount()
    await act(async () => resolve(bytes))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('removes an existing library-local cover using the null sentinel', () => {
    const onChange = vi.fn()
    render(<LocalCoverInput value="/api/libraries/personal/items/item-1/cover?v=abc" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }))
    expect(onChange).toHaveBeenCalledWith(null, null)
    expect(screen.queryByLabelText('Or use a cover URL')).not.toBeInTheDocument()
  })
})
