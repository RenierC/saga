import { useSyncExternalStore } from 'react'

const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'range', 'file', 'color', 'submit', 'reset', 'image'])

/** Whether focus is in a field that brings up the on-screen keyboard. */
function inTextField() {
  const element = document.activeElement as HTMLElement | null
  if (!element) return false
  if (element.tagName === 'TEXTAREA' || element.isContentEditable) return true
  return element.tagName === 'INPUT' && !NOT_TEXT.has((element as HTMLInputElement).type)
}

/** True while a text field has focus (on a phone, while the keyboard is up). The bottom bar hides and toasts drop to
 * the bottom edge, right above the keyboard. */
export function useTyping() {
  return useSyncExternalStore((notify) => {
    document.addEventListener('focusin', notify)
    document.addEventListener('focusout', notify)
    return () => {
      document.removeEventListener('focusin', notify)
      document.removeEventListener('focusout', notify)
    }
  }, inTextField)
}
