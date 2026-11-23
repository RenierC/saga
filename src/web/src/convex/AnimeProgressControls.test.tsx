import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AnimeProgressControls } from './AnimeProgressControls'

it('offers completion Undo only for this visit and dismisses on outside pointer interaction', () => {
  const action = { actionId: 'completion', type: 'log_completion', revision: 1 }
  const undo = vi.fn()
  const props = { itemId: 'fixture', frontier: 0, marks: [], totalEpisodes: 12, completionCount: 1,
    explicitCompletionCount: 1, actions: [action], currentRevision: 1, onMarkNext: vi.fn(),
    onManualAction: vi.fn(), onLogCompletion: vi.fn(), onUndo: undo }
  const view = render(<AnimeProgressControls {...props} />)
  expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
  view.rerender(<AnimeProgressControls {...props} sessionCompletions={['completion']} />)
  expect(screen.getByRole('button', { name: 'Undo completion' })).toBeVisible()
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Log completion' }))
  expect(screen.getByRole('button', { name: 'Undo completion' })).toBeVisible()
  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
})


it('defers dismissal while an Undo is pending and retains retry visibility on failure', () => {
  const first = { actionId: 'first', type: 'log_completion', revision: 1 }
  const second = { actionId: 'second', type: 'log_completion', revision: 2 }
  const props = { itemId: 'fixture', frontier: 0, marks: [], totalEpisodes: 12, completionCount: 2,
    explicitCompletionCount: 2, currentRevision: 2, onMarkNext: vi.fn(), onManualAction: vi.fn(),
    onLogCompletion: vi.fn(), onUndo: vi.fn(), sessionCompletions: ['first', 'second'] }
  const view = render(<AnimeProgressControls {...props} actions={[first, second]} />)
  expect(screen.getByRole('button', { name: 'Undo completion' })).toBeVisible()
  view.rerender(<AnimeProgressControls {...props} actions={[first, second]} pending completionUndoPending />)
  fireEvent.pointerDown(document.body)
  view.rerender(<AnimeProgressControls {...props} actions={[first, second]} error="Could not undo" />)
  expect(screen.getByRole('button', { name: 'Undo completion' })).toBeVisible()
  view.rerender(<AnimeProgressControls {...props} actions={[first, second]} pending completionUndoPending />)
  fireEvent.pointerDown(document.body)
  const reversed = { actionId: 'undo', type: 'undo', revision: 3, reversesActionId: 'second' }
  view.rerender(<AnimeProgressControls {...props} actions={[first, second, reversed]} />)
  expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
})

it('keeps the new Undo available when disabling Log completion blurs it during the save', () => {
  const action = { actionId: 'new-completion', type: 'log_completion', revision: 1 }
  const props = { itemId: 'fixture', frontier: 0, marks: [], totalEpisodes: 12, completionCount: 1,
    explicitCompletionCount: 1, currentRevision: 1, onMarkNext: vi.fn(), onManualAction: vi.fn(),
    onLogCompletion: vi.fn(), onUndo: vi.fn() }
  const view = render(<AnimeProgressControls {...props} actions={[]} />)
  const log = screen.getByRole('button', { name: 'Log completion' })
  log.focus()
  view.rerender(<AnimeProgressControls {...props} actions={[]} pending />)
  fireEvent.blur(log, { relatedTarget: document.body })
  view.rerender(<AnimeProgressControls {...props} actions={[action]} sessionCompletions={['new-completion']} />)
  expect(screen.getByRole('button', { name: 'Undo completion' })).toBeVisible()
})


it('keeps Undo focused and prevents duplicate activation while pending', () => {
  const action = { actionId: 'completion', type: 'log_completion', revision: 1 }
  const undo = vi.fn()
  const props = { itemId: 'fixture', frontier: 0, marks: [], totalEpisodes: 12, completionCount: 1,
    explicitCompletionCount: 1, actions: [action], currentRevision: 1, sessionCompletions: ['completion'],
    onMarkNext: vi.fn(), onManualAction: vi.fn(), onLogCompletion: vi.fn(), onUndo: undo }
  const view = render(<AnimeProgressControls {...props} />)
  const button = screen.getByRole('button', { name: 'Undo completion' })
  button.focus()
  view.rerender(<AnimeProgressControls {...props} pending completionUndoPending />)
  expect(button).toHaveFocus()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(button)
  expect(undo).not.toHaveBeenCalled()
  view.rerender(<AnimeProgressControls {...props} />)
  expect(button).toHaveFocus()
  expect(button).toBeVisible()
})
