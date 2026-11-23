import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AnimeProgressControls } from './AnimeProgressControls'

describe('shared anime episodic controls', () => {
  it('shows the real completion count and targets the latest eligible episode and completion for Undo', () => {
    const onUndo = vi.fn()
    render(<AnimeProgressControls itemId="shared-anime" frontier={2} marks={[1, 2]} totalEpisodes={12}
      completionCount={1} explicitCompletionCount={1}
      actions={[
        { actionId: 'episode-1', type: 'mark_next' },
        { actionId: 'completion-1', type: 'log_completion' },
        { actionId: 'completion-undo', type: 'undo', reversesActionId: 'completion-1' },
        { actionId: 'episode-2', type: 'mark_next' },
      ]} onMarkNext={() => {}} onManualAction={() => {}} onLogCompletion={() => {}} onUndo={onUndo} />)

    expect(screen.getByLabelText('Completion count')).toHaveTextContent('Watched once')
    fireEvent.click(screen.getByRole('button', { name: 'Undo last action' }))
    expect(onUndo).toHaveBeenCalledWith('episode-2')
    expect(screen.queryByRole('button', { name: 'Undo completion' })).not.toBeInTheDocument()
  })

  it('offers Undo for an unreversed completion and shows unknown totals honestly', () => {
    const onUndo = vi.fn()
    render(<AnimeProgressControls itemId="unknown-anime" frontier={0} marks={[]} totalEpisodes={null}
      completionCount={null} explicitCompletionCount={2} actions={[{ actionId: 'completion-2', type: 'log_completion' }]}
      onMarkNext={() => {}} onManualAction={() => {}} onLogCompletion={() => {}} onUndo={onUndo} />)
    expect(screen.getByLabelText('Completion count')).toHaveTextContent('Unknown total · 2 explicit logs')
    fireEvent.click(screen.getByRole('button', { name: 'Undo completion' }))
    expect(onUndo).toHaveBeenCalledWith('completion-2')
    expect(screen.getByRole('button', { name: 'Mark episode 1 watched' })).toBeEnabled()
  })
})
