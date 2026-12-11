import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import { isTextEntry, useShortcut } from './shortcuts'
import { useTyping } from './useTyping'

afterEach(cleanup)

/** A page with the `s` shortcut and one focusable element to press it on. */
function press(element: HTMLElement, init: KeyboardEventInit = { key: 's' }) {
  const run = vi.fn()
  const { unmount } = renderHook(() => useShortcut({ key: 's' }, run))
  document.body.append(element)
  element.focus()
  fireEvent.keyDown(element, init)
  element.remove()
  unmount()
  return run
}

const input = (type: string) => Object.assign(document.createElement('input'), { type })

// Before one rule, the shortcuts' `isTyping` and the phone's `useTyping` disagreed on these, and the `[`, `s` and
// palette handlers each checked dialogs and modifiers their own way. Each case below is one of those.
describe('one "is typing" rule for shortcuts and the phone keyboard', () => {
  it('a checkbox, button or range input takes no typed keys: shortcuts fire and the keyboard is down', () => {
    for (const type of ['checkbox', 'button', 'range', 'radio']) {
      expect(press(input(type))).toHaveBeenCalledOnce()
      const element = input(type)
      document.body.append(element)
      element.focus()
      expect(renderHook(() => useTyping()).result.current).toBe(false)
      element.remove()
    }
  })

  it('a select types to pick: shortcuts stay out of it, and it counts as typing on the phone', () => {
    const select = document.createElement('select')
    expect(press(select)).not.toHaveBeenCalled()
    document.body.append(select)
    select.focus()
    expect(renderHook(() => useTyping()).result.current).toBe(true)
    select.remove()
  })

  it('text fields are typing for both', () => {
    for (const element of [input('text'), input('search'), document.createElement('textarea')]) {
      expect(isTextEntry(element)).toBe(true)
      expect(press(element)).not.toHaveBeenCalled()
    }
  })
})

describe('one rule for when a shortcut fires', () => {
  it('fires on a plain key outside any field', () => {
    expect(press(document.createElement('button'))).toHaveBeenCalledOnce()
  })

  it('not while a dialog, drawer or popover is open (the `[` and `/` handlers used to fire over a drawer)', () => {
    render(<div role="dialog" />)
    expect(press(document.createElement('button'))).not.toHaveBeenCalled()
  })

  it('never over a browser or OS shortcut', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey'])
      expect(press(document.createElement('button'), { key: 's', [modifier]: true })).not.toHaveBeenCalled()
  })

  it('not when another handler took the key', () => {
    const run = vi.fn()
    renderHook(() => useShortcut({ key: 's' }, run))
    const event = new KeyboardEvent('keydown', { key: 's', cancelable: true })
    event.preventDefault()
    window.dispatchEvent(event)
    expect(run).not.toHaveBeenCalled()
  })

  it('a ⌘/Ctrl shortcut needs the modifier, and a single-key one refuses it', () => {
    const run = vi.fn()
    renderHook(() => useShortcut({ key: 'k', mod: true }, run))
    fireEvent.keyDown(window, { key: 'k' })
    expect(run).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(run).toHaveBeenCalledTimes(2)
  })
})
