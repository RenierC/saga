import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { NotesEditor, noteMarkdown } from './NotesEditor'

const save = vi.fn<(text: string) => Promise<void>>()
const note = () => screen.getByRole('textbox', { name: 'Personal note' })
/** Type into the editor the way the page does: through ProseMirror's own transaction. */
const type = async (text: string) => {
  await act(async () => {
    const view = (note() as unknown as { editor: Editor }).editor
    view.commands.setContent(text, { contentType: 'markdown', emitUpdate: true })
  })
}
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

describe('noteMarkdown', () => {
  // Real notes (They/Them, Iron Lung, Vicious) use "->" and ">" as plain text; the serializer used to turn them into entities.
  it.each([
    'Blood contacts the seed -> mutates into a tree -> bursts the hull',
    'kids see wacky behavior ahead > villain reveal & a < b',
    'Plain text with 5 > 3 and "quotes"',
  ])('round-trips %j as written', (text) => {
    const editor = new Editor({ extensions: [StarterKit, Markdown], content: text, contentType: 'markdown' })
    expect(noteMarkdown(editor)).toBe(text)
  })
})

describe('NotesEditor', () => {
  it('saves half a second after typing stops', async () => {
    render(<NotesEditor value="" save={save} />)
    await type('Loved the ending')
    await wait(300)
    expect(save).not.toHaveBeenCalled()
    await wait(200)
    expect(save).toHaveBeenCalledExactlyOnceWith('Loved the ending')
  })

  it('keeps the draft after a failed save and saves it on Retry', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    render(<NotesEditor value="" save={save} />)
    await type('Draft')
    await wait()
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t save the note')
    expect(note()).toHaveTextContent('Draft')
    expect(unloadBlocked()).toBe(true)
    await act(async () => {
      screen.getByRole('button', { name: 'Retry' }).click()
    })
    await wait(0)
    expect(save).toHaveBeenLastCalledWith('Draft')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(unloadBlocked()).toBe(false)
  })

  it('saves unsaved text when the page is left', async () => {
    const { unmount } = render(<NotesEditor value="" save={save} />)
    await type('Halfway through')
    unmount()
    await wait(0)
    expect(save).toHaveBeenCalledWith('Halfway through')
  })

  it('shows a note changed elsewhere unless there is unsaved text', async () => {
    const { rerender } = render(<NotesEditor value="first" save={save} />)
    rerender(<NotesEditor value="from another tab" save={save} />)
    expect(note()).toHaveTextContent('from another tab')
    await type('mine')
    rerender(<NotesEditor value="newer elsewhere" save={save} />)
    expect(note()).toHaveTextContent('mine')
  })
})
