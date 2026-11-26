import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { bindCreateGeneration, RestoreLifecycleGate, withExpectedGeneration } from './restoreLifecycle'

describe('restore lifecycle generation binding', () => {
  it('keeps an old create closure on its captured generation across an epoch change', async () => {
    const send = vi.fn(async (_args: { title: string; expectedGeneration: number }) => ({ id: 'created' }))
    const generation0 = bindCreateGeneration<{ title: string }, { id: string }>(send, 0)
    const generation1 = bindCreateGeneration<{ title: string }, { id: string }>(send, 1)

    await generation0({ title: 'submitted before restore' })
    await generation1({ title: 'submitted after restore' })

    expect(send.mock.calls.map(([args]) => args)).toEqual([
      { title: 'submitted before restore', expectedGeneration: 0 },
      { title: 'submitted after restore', expectedGeneration: 1 },
    ])
  })

  it('adds the initiating generation to a live create payload without changing its input', () => {
    const input = { title: 'Provider result', intentId: 'retry-7' }
    const payload = withExpectedGeneration(input, 7)
    expect(payload).toEqual({ title: 'Provider result', intentId: 'retry-7', expectedGeneration: 7 })
    expect(input).toEqual({ title: 'Provider result', intentId: 'retry-7' })
  })

  it('hides children while restore is active and shows a recoverable state when lifecycle is unavailable', () => {
    const child = <div>partial library graph</div>
    const { rerender } = render(<RestoreLifecycleGate lifecycle={{ generation: 3, status: 'restoring', isBusy: true }}>{child}</RestoreLifecycleGate>)
    expect(screen.getByRole('status')).toHaveTextContent('Restoring the demo library…')
    expect(screen.queryByText('partial library graph')).not.toBeInTheDocument()

    rerender(<RestoreLifecycleGate lifecycle={undefined}>{child}</RestoreLifecycleGate>)
    expect(screen.getByRole('alert')).toHaveTextContent('Library recovery status is unavailable.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
