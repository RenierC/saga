import { useSyncExternalStore } from 'react'
import { isTextEntry } from './shortcuts'

const inTextField = () => isTextEntry(document.activeElement)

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
