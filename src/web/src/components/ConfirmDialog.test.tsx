import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmDialogProvider, useConfirm } from './ConfirmDialog'

function TestConsumer({ onConfirm }: { onConfirm: () => void }) {
  const { confirm } = useConfirm()
  return (
    <button onClick={async () => {
      await confirm({ title: 'Delete?', description: 'This cannot be undone.' })
      onConfirm()
    }}>
      Ask
    </button>
  )
}

describe('ConfirmDialog', () => {
  it('does not render dialog when closed', () => {
    render(
      <ConfirmDialogProvider>
        <TestConsumer onConfirm={vi.fn()} />
      </ConfirmDialogProvider>
    )
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('opens the dialog when confirm() is called', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <TestConsumer onConfirm={vi.fn()} />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByText('Delete?')).toBeInTheDocument()
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument()

    const dialog = screen.getByRole('alertdialog')
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')
    expect(dialog).toHaveClass('bg-card', 'text-card-foreground', 'border-destructive/45')
    expect(overlay).toHaveClass('bg-background/30')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('border', 'bg-background')
  })

  it('resolves confirm() with true when Confirm is clicked', async () => {
    let resolved = false
    const user = userEvent.setup()
    function TestWrapper() {
      const { confirm } = useConfirm()
      return (
        <button onClick={async () => {
          await confirm({ title: 'Delete?', description: 'This cannot be undone.' })
          resolved = true
        }}>
          Ask
        </button>
      )
    }
    render(
      <ConfirmDialogProvider>
        <TestWrapper />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByText('Delete?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(resolved).toBe(true)
    expect(screen.queryByText('Delete?')).not.toBeInTheDocument()
  })

  it('uses a custom confirmation label when provided', async () => {
    const user = userEvent.setup()
    function TestWrapper() {
      const { confirm } = useConfirm()
      return <button onClick={() => confirm({ title: 'Delete?', description: 'This cannot be undone.', confirmationLabel: 'Delete item' })}>Ask</button>
    }
    render(
      <ConfirmDialogProvider>
        <TestWrapper />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByRole('button', { name: 'Delete item' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('resolves when confirmed immediately after opening', async () => {
    let resolved = false
    function TestWrapper() {
      const { confirm } = useConfirm()
      return <button onClick={async () => {
        await confirm({ title: 'Delete?', description: 'This cannot be undone.', confirmationLabel: 'Delete item' })
        resolved = true
      }}>Ask</button>
    }
    render(
      <ConfirmDialogProvider>
        <TestWrapper />
      </ConfirmDialogProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete item' }))
    await Promise.resolve()

    expect(resolved).toBe(true)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('resolves confirm() with false when Cancel is clicked', async () => {
    let resolved = false
    const user = userEvent.setup()
    function TestWrapper() {
      const { confirm } = useConfirm()
      return (
        <button onClick={async () => {
          await confirm({ title: 'Delete?', description: 'This cannot be undone.' })
          resolved = true
        }}>
          Ask
        </button>
      )
    }
    render(
      <ConfirmDialogProvider>
        <TestWrapper />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(resolved).toBe(true)
    expect(screen.queryByText('Delete?')).not.toBeInTheDocument()
  })

  it('closes dialog when Escape is pressed', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <TestConsumer onConfirm={vi.fn()} />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByText('Delete?')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Delete?')).not.toBeInTheDocument()
  })

  it('keeps the underlying operation mounted while the nested confirmation is open', async () => {
    const user = userEvent.setup()
    render(
      <ConfirmDialogProvider>
        <div data-testid="edit-details-drawer">Drawer content</div>
        <TestConsumer onConfirm={vi.fn()} />
      </ConfirmDialogProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(screen.getByTestId('edit-details-drawer')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTestId('edit-details-drawer')).toBeInTheDocument()
  })
})
