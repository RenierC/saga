import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BookProgressPresentation } from './BookProgressPresentation'

describe('BookProgressPresentation total page shortcut', () => {
  it('uses distinct labels for unknown and known totals and leaves page saving independent', async () => {
    const onEditTotalPages = vi.fn()
    const onSave = vi.fn().mockResolvedValue(undefined)
    const view = render(<BookProgressPresentation itemId="book" page={0} totalPages={undefined} onSave={onSave} onEditTotalPages={onEditTotalPages} />)

    fireEvent.click(screen.getByRole('button', { name: 'Set total pages' }))
    expect(onEditTotalPages).toHaveBeenCalledOnce()
    view.rerender(<BookProgressPresentation itemId="book" page={0} totalPages={240} onSave={onSave} onEditTotalPages={onEditTotalPages} />)
    expect(screen.getByRole('button', { name: 'Edit total' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Edit current page, 0 of 240' }))
    fireEvent.change(screen.getByLabelText('Current page'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(12, 0))
    expect(onEditTotalPages).toHaveBeenCalledOnce()
  })

  it('validates page limits, preserves the draft on error, and supports cancel without saving', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn().mockResolvedValue(undefined)
    render(<BookProgressPresentation itemId="book" page={3} totalPages={20} onSave={onSave} onEditTotalPages={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Edit current page, 3 of 20' }))
    const pageInput = screen.getByLabelText('Current page')
    await user.clear(pageInput)
    await user.type(pageInput, '21')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Page must be 20 or less.')
    expect(pageInput).toHaveValue('21')
    expect(onSave).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Edit current page, 3 of 20' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit current page, 3 of 20' }))
    await user.clear(screen.getByLabelText('Current page'))
    await user.type(screen.getByLabelText('Current page'), '12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(12, 3))
  })
})