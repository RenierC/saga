import { useEffect, useRef } from 'react'

/** Input types that take no typed text: keys pressed on them are free for shortcuts. */
const NOT_TEXT = new Set(['button', 'checkbox', 'radio', 'range', 'file', 'color', 'submit', 'reset', 'image'])

/** The one "is typing" rule: the element takes typed keys itself (a text-like input, a textarea, a select's
 * type-to-pick, or editable text). Shortcuts stay out of its way, and on a phone it's what brings the keyboard up. */
export function isTextEntry(element: EventTarget | null): boolean {
  if (!(element instanceof HTMLElement)) return false
  if (element.isContentEditable) return true
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true
  return element instanceof HTMLInputElement && !NOT_TEXT.has(element.type)
}

/** Whether a dialog, drawer, popover or the palette is on the page (anything with `role="dialog"`, open or closing).
 * Read from the document, so every shortcut agrees without each overlay telling them. */
function dialogShown() {
  return document.querySelector('[role="dialog"]') !== null
}

/** A shortcut's key: a single key (`/`, `s`, `[`), or with `mod` ⌘ on a Mac / Ctrl elsewhere (`k`). */
export type Shortcut = { key: string; mod?: boolean }

/** The one rule for when a shortcut fires: only when nothing else should get the key. Not while typing
 * (`isTextEntry`), not while a dialog, drawer, popover or the palette is shown (`dialogShown`), not when another handler took the
 * key, and never over browser or OS shortcuts (⌘/Ctrl only when `mod` asks for it; never Alt). */
function fires(event: KeyboardEvent, key: string, mod: boolean) {
  if (event.defaultPrevented || event.altKey || (event.metaKey || event.ctrlKey) !== mod) return false
  if ((mod ? event.key.toLowerCase() : event.key) !== key) return false
  return !isTextEntry(event.target) && !dialogShown()
}

/** Runs `run` when the shortcut is pressed anywhere on the page, under the rule above: so it is silent while any
 * dialog is shown, wherever that dialog came from. */
export function useShortcut({ key, mod = false }: Shortcut, run: () => void) {
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!fires(event, key, mod)) return
      event.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [key, mod])
}
