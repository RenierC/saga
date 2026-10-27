import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TriStateSelect } from './TriStateSelect'

describe('TriStateSelect', () => {
  it('renders three options: No, Unknown, Yes', () => {
    render(<TriStateSelect value={null} />)
    expect(screen.getByRole('radiogroup')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '✗' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '?' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '✓' })).toBeInTheDocument()
  })

  it('marks the active state as checked', () => {
    render(<TriStateSelect value={true} />)
    expect(screen.getByRole('radio', { name: '✓' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: '✗' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('radio', { name: '?' })).toHaveAttribute('aria-checked', 'false')
  })

  it('calls onChange with false when No is clicked', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TriStateSelect value={null} onChange={handleChange} />)
    await user.click(screen.getByRole('radio', { name: '✗' }))
    expect(handleChange).toHaveBeenCalledWith(false)
  })

  it('calls onChange with null when ? is clicked', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TriStateSelect value={false} onChange={handleChange} />)
    await user.click(screen.getByRole('radio', { name: '?' }))
    expect(handleChange).toHaveBeenCalledWith(null)
  })

  it('calls onChange with true when Yes is clicked', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TriStateSelect value={null} onChange={handleChange} />)
    await user.click(screen.getByRole('radio', { name: '✓' }))
    expect(handleChange).toHaveBeenCalledWith(true)
  })

  it('does not call onChange when readOnly', async () => {
    const user = userEvent.setup()
    const handleChange = vi.fn()
    render(<TriStateSelect value={null} onChange={handleChange} readOnly />)
    await user.click(screen.getByRole('radio', { name: '✓' }))
    expect(handleChange).not.toHaveBeenCalled()
  })

  it('disables buttons when readOnly', () => {
    render(<TriStateSelect value={null} readOnly />)
    expect(screen.getByRole('radio', { name: '✗' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: '?' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: '✓' })).toBeDisabled()
  })

  it('shows label when provided', () => {
    render(<TriStateSelect value={null} label="Rewatch?" />)
    expect(screen.getByText('Rewatch?')).toBeInTheDocument()
  })
})
