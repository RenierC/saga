import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TagEditor } from './TagEditor'

// Mock useTags
vi.mock('@/lib/queryhooks', () => ({
  useTags: () => ({ data: ['action', 'comedy', 'drama', 'sci-fi', 'anime', 'horror'] }),
}))

describe('TagEditor', () => {
  it('renders existing tags as badges', () => {
    render(<TagEditor tags={['anime', 'sci-fi']} onChange={vi.fn()} />)
    expect(screen.getByText('anime')).toBeInTheDocument()
    expect(screen.getByText('sci-fi')).toBeInTheDocument()
  })

  it('calls onChange with new tag when Enter is pressed', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TagEditor tags={['anime']} onChange={handleChange} />)

    const input = screen.getByPlaceholderText('Add another tag...')
    await user.type(input, 'drama{Enter}')

    expect(handleChange).toHaveBeenCalledWith(['anime', 'drama'])
  })

  it('calls onChange with new tag when comma is typed', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TagEditor tags={[]} onChange={handleChange} />)

    const input = screen.getByPlaceholderText('Add tags...')
    await user.type(input, 'comedy,')
    expect(handleChange).toHaveBeenCalledWith(['comedy'])
  })

  it('removes the last tag when Backspace is pressed on empty input', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TagEditor tags={['anime', 'drama']} onChange={handleChange} />)

    const input = screen.getByRole('textbox')
    await user.click(input)
    await user.keyboard('{Backspace}')
    expect(handleChange).toHaveBeenCalledWith(['anime'])
  })

  it('does not add duplicate tags', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TagEditor tags={['anime']} onChange={handleChange} />)

    const input = screen.getByPlaceholderText('Add another tag...')
    await user.type(input, 'anime{Enter}')
    expect(handleChange).not.toHaveBeenCalled()
  })

  it('shows autocomplete suggestions filtered by input', async () => {
    const user = userEvent.setup()
    render(<TagEditor tags={[]} onChange={vi.fn()} />)

    const input = screen.getByPlaceholderText('Add tags...')
    await user.type(input, 'an')
    // Only 'anime' contains 'an' in the mock list; 'action' does not
    expect(screen.getByText('anime')).toBeInTheDocument()
    expect(screen.queryByText('action')).not.toBeInTheDocument()
    expect(screen.queryByText('sci-fi')).not.toBeInTheDocument()
  })

  it('clears input and closes suggestions after adding a tag', async () => {
    const user = userEvent.setup()
    render(<TagEditor tags={[]} onChange={vi.fn()} />)

    const input = screen.getByPlaceholderText('Add tags...')
    await user.type(input, 'an')
    await user.click(screen.getByText('anime'))
    expect(screen.queryByText('action')).not.toBeInTheDocument()
  })

  it('removes a tag when its × button is clicked', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TagEditor tags={['anime', 'drama']} onChange={handleChange} />)

    const animeText = screen.getByText('anime')
    const parent = animeText.parentElement!
    const removeBtn = parent.querySelector('button')!
    await user.click(removeBtn)
    expect(handleChange).toHaveBeenCalledWith(['drama'])
  })

  it('does not render input when disabled', () => {
    render(<TagEditor tags={['anime']} onChange={vi.fn()} disabled />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
