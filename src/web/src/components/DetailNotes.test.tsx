import type React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { DetailNotesPresentation } from './DetailNotes'

const mock = vi.hoisted(() => ({ send: vi.fn() }))
type NoteProps = Omit<React.ComponentProps<typeof DetailNotesPresentation>, 'send'>
const DetailNotes = (p: NoteProps) => <DetailNotesPresentation key={p.ownerKey} {...p} send={async input => { const result = await mock.send({ id: input.id, notes: input.notes }); return { item: { updatedAt: result?.item?.updatedAt ?? null } } }} />
let serial = 0
const props = () => ({ itemId: `item-${++serial}`, ownerKey: `personal:books:${serial}`, value: '' })
function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<unknown>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const note = () => screen.getByRole('textbox', { name: 'Personal note' })
const change = (value: string) => fireEvent.change(note(), { target: { value } })
async function tick() { await act(async () => { await vi.advanceTimersByTimeAsync(500) }) }
async function settle() { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
function unload() { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }

beforeEach(() => { vi.useFakeTimers(); mock.send.mockReset().mockResolvedValue({}) })
afterEach(async () => { cleanup(); await settle(); vi.clearAllTimers(); vi.useRealTimers() })

describe('DetailNotes', () => {
  it('includes borders when growing and shrinking the note', () => {
    const measure = vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) { return this.value.length > 10 ? 200 : 80 })
    try {
      render(<DetailNotes {...props()} />)
      const textarea = note() as HTMLTextAreaElement
      textarea.style.border = '2px solid black'; textarea.style.borderBottom = '3px solid black'
      change('a sufficiently long note')
      expect(textarea.style.height).toBe('205px')
      change('short')
      expect(textarea.style.height).toBe('85px')
    } finally { measure.mockRestore() }
  })
  it('autosaves raw Markdown after debounce and flushes on blur', async () => {
    const p = props(); render(<DetailNotes {...p} />)
    expect(unload()).toBe(false)
    change('# Title\n\n  **bold**\n- item  ')
    expect(unload()).toBe(true)
    await tick()
    expect(mock.send).toHaveBeenCalledWith({ id: p.itemId, notes: '# Title\n\n  **bold**\n- item  ' })
    expect(unload()).toBe(false)
    change('next'); fireEvent.blur(note()); await settle()
    expect(mock.send).toHaveBeenLastCalledWith({ id: p.itemId, notes: 'next' })
  })
  it('serializes newer edits and ignores refetches while dirty', async () => {
    const pending = deferred(); mock.send.mockReturnValueOnce(pending.promise)
    const p = props(); const saved = vi.fn(); const view = render(<DetailNotes {...p} onSaved={saved} />)
    change('first'); await tick(); change('latest')
    view.rerender(<DetailNotes {...p} value="server refetch" onSaved={saved} />)
    await tick(); expect(mock.send).toHaveBeenCalledTimes(1); expect(note()).toHaveValue('latest')
    await act(async () => pending.resolve({}))
    expect(mock.send).toHaveBeenCalledTimes(2)
    expect(mock.send).toHaveBeenLastCalledWith({ id: p.itemId, notes: 'latest' })
    expect(note()).toHaveValue('latest'); expect(saved).toHaveBeenCalledWith('latest')
  })
  it('retains failure and retries the latest intent', async () => {
    mock.send.mockRejectedValueOnce(new Error('offline'))
    const p = props(); render(<DetailNotes {...p} />)
    change('old'); await tick(); expect(screen.getByRole('alert')).toHaveTextContent('Could not save')
    change('new'); await tick(); expect(mock.send).toHaveBeenCalledTimes(1)
    fireEvent.focus(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.queryByTitle('Bold (wrap selection in **)')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await settle()
    expect(mock.send).toHaveBeenLastCalledWith({ id: p.itemId, notes: 'new' }); expect(unload()).toBe(false)
  })
  it('keeps owners isolated through unmount and return, including failed drafts and callbacks', async () => {
    const pending = deferred(); mock.send.mockReturnValueOnce(pending.promise)
    const a = props(); const b = { ...a, ownerKey: a.ownerKey.replace('personal:', 'demo:') }; const savedA = vi.fn(); const savedB = vi.fn()
    const view = render(<DetailNotes {...a} onSaved={savedA} />)
    change('private'); await tick(); change('new private')
    view.rerender(<DetailNotes {...b} value="demo text" onSaved={savedB} />)
    expect(note()).toHaveValue('demo text')
    await act(async () => pending.reject(new Error('offline')))
    expect(savedA).not.toHaveBeenCalled(); expect(savedB).not.toHaveBeenCalled(); expect(unload()).toBe(true)
    view.rerender(<DetailNotes {...a} onSaved={savedA} />)
    expect(note()).toHaveValue('new private'); fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await settle()
    expect(mock.send).toHaveBeenLastCalledWith({ id: a.itemId, notes: 'new private' }); expect(savedA).toHaveBeenCalledWith('new private')
  })
  it('flushes on unmount and serializes a returning owner behind its pending write', async () => {
    const pending = deferred(); mock.send.mockReturnValueOnce(pending.promise)
    const p = props(); const view = render(<DetailNotes {...p} />)
    change('departing'); view.unmount(); expect(mock.send).toHaveBeenCalledTimes(1); expect(unload()).toBe(true)
    render(<DetailNotes {...p} />); expect(note()).toHaveValue('departing'); change('returned'); await tick()
    expect(mock.send).toHaveBeenCalledTimes(1)
    await act(async () => pending.resolve({}))
    expect(mock.send).toHaveBeenLastCalledWith({ id: p.itemId, notes: 'returned' })
  })
  it('accepts late initial text while clean without replacing a dirty draft', () => {
    const p = props(); const view = render(<DetailNotes {...p} value={null} />)
    view.rerender(<DetailNotes {...p} value="loaded" />); expect(note()).toHaveValue('loaded')
    change('draft'); view.rerender(<DetailNotes {...p} value="later" />); expect(note()).toHaveValue('draft')
  })
  it('rejects older or indistinguishable timestamps after a save and accepts a newer one', async () => {
    mock.send.mockResolvedValueOnce({ item: { updatedAt: '2026-01-01T00:00:03.000Z' } })
    const p = props(); const view = render(<DetailNotes {...p} value="original" valueUpdatedAt="2026-01-01 00:00:01" />)
    change('saved'); fireEvent.blur(note()); await settle()
    view.rerender(<DetailNotes {...p} value="saved" valueUpdatedAt="2026-01-01 00:00:01" />)
    view.rerender(<DetailNotes {...p} value="old" valueUpdatedAt="2026-01-01 00:00:02" />)
    expect(note()).toHaveValue('saved')
    view.rerender(<DetailNotes {...p} value="ambiguous" valueUpdatedAt="2026-01-01T00:00:03.000Z" />)
    expect(note()).toHaveValue('saved')
    view.rerender(<DetailNotes {...p} value="new" valueUpdatedAt="2026-01-01T00:00:04.000Z" />)
    expect(note()).toHaveValue('new')
  })
  it('accepts initially null text and exposes keyboard-operable Markdown formatting', async () => {
    vi.useRealTimers()
    const p = props(); render(<DetailNotes {...p} value={null} />)
    expect(note()).toHaveValue(''); fireEvent.focus(note()); change('words')
    const textarea = note() as HTMLTextAreaElement; textarea.setSelectionRange(0, 5)
    const bold = screen.getByTitle('Bold (wrap selection in **)'); bold.focus(); await userEvent.keyboard('{Enter}')
    expect(note()).toHaveValue('**words**'); fireEvent.blur(note()); await settle()
    expect(mock.send).toHaveBeenLastCalledWith({ id: p.itemId, notes: '**words**' })
  })
})
