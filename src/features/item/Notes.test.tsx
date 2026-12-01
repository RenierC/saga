import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Notes } from './Notes'

const save = vi.fn<(text: string) => Promise<void>>()
const note = () => screen.getByRole('textbox', { name: 'Personal note' })
const type = (value: string) => fireEvent.change(note(), { target: { value } })
const wait = async (ms = 500) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
const unloadBlocked = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  vi.useFakeTimers()
  save.mockReset().mockResolvedValue()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Notes', () => {
  it('saves half a second after typing stops', async () => {
    render(<Notes value="" save={save} />)
    type('Loved the ending')
    await wait(300)
    expect(save).not.toHaveBeenCalled()
    await wait(200)
    expect(save).toHaveBeenCalledExactlyOnceWith('Loved the ending')
  })

  it('keeps the draft after a failed save and saves it on Retry', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    render(<Notes value="" save={save} />)
    type('Draft')
    await wait()
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save note')
    expect(note()).toHaveValue('Draft')
    expect(unloadBlocked()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await wait(0)
    expect(save).toHaveBeenLastCalledWith('Draft')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(unloadBlocked()).toBe(false)
  })

  it('saves unsaved text when the page is left', async () => {
    const { unmount } = render(<Notes value="" save={save} />)
    type('Halfway through')
    unmount()
    await wait(0)
    expect(save).toHaveBeenCalledWith('Halfway through')
  })

  it('shows a note changed elsewhere unless there is unsaved text', async () => {
    const { rerender } = render(<Notes value="first" save={save} />)
    rerender(<Notes value="from another tab" save={save} />)
    expect(note()).toHaveValue('from another tab')
    type('mine')
    rerender(<Notes value="newer elsewhere" save={save} />)
    expect(note()).toHaveValue('mine')
  })
})
