import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddDetailsModal } from './AddDetailsModal'
import { ConfirmDialogProvider } from './ConfirmDialog'

vi.mock('@/lib/queryhooks', () => ({
  useSaveDetails: () => ({ mutateAsync: vi.fn() }),
  useUpdateItem: () => ({ mutateAsync: vi.fn() }),
  useTags: () => ({ data: [] }),
}))

describe('AddDetailsModal', () => {
  it('keeps the drawer open while confirming deletion through its portal', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()

    render(
      <ConfirmDialogProvider>
        <AddDetailsModal
          itemId="item-1"
          itemTitle="Example item"
          category="games"
          itemTags={[]}
          coverImage={null}
          onChangeCover={vi.fn()}
          onClose={onClose}
          onSave={vi.fn()}
          onItemSave={vi.fn()}
          onDelete={onDelete}
        />
      </ConfirmDialogProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    const confirmButton = screen.getByRole('button', { name: 'Delete item' })
    expect(confirmButton.closest('[role="alertdialog"]')).toHaveClass('bg-card', 'text-card-foreground')
    fireEvent.pointerDown(confirmButton)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledOnce()
      expect(onClose).toHaveBeenCalledOnce()
    })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
