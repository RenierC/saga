import { useEffect, useId, useRef } from 'react'

/* Android's Back (the browser's history back) closes the topmost overlay before it leaves the page. Each open overlay
 * puts one entry on history, same URL, marked with its id; Back pops it and closes that overlay, one at a time.
 * Closed any other way (X, Escape, a choice), it takes its own entry back off. An entry left behind by an overlay
 * that closed during a navigation (Open in the palette, Delete) is skipped when Back reaches it. */

type Entry = { id: string; close: () => void }
const stack: Entry[] = []
let listening = false

const markerOf = (state: unknown) => (state as { sagaOverlay?: string } | null)?.sagaOverlay

function onPopState(event: PopStateEvent) {
  const current = markerOf(event.state)
  const index = current === undefined ? -1 : stack.findIndex((entry) => entry.id === current)
  for (const entry of stack.splice(index + 1).reverse()) entry.close()
  if (current !== undefined && index === -1) history.back()
}

/** While `open`, Back calls `close` instead of leaving the page. The shared `Dialog` uses it, so every sheet, dialog
 * and the palette gets it. */
export function useBackToClose(open: boolean, close: () => void) {
  const id = useId()
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    if (!open) return
    if (!listening) {
      window.addEventListener('popstate', onPopState)
      listening = true
    }
    const entry = { id, close: () => closeRef.current() }
    stack.push(entry)
    // StrictMode mounts twice; the second mount finds its entry already on top.
    if (markerOf(history.state) !== id) history.pushState({ ...(history.state as object), sagaOverlay: id }, '')
    return () => {
      const index = stack.indexOf(entry)
      // Back closed it: its entry is already gone.
      if (index === -1) return
      stack.splice(index, 1)
      // After this render settles: a navigation that closed it has pushed its own entry by then, and a remount
      // (StrictMode) has put it back on the stack.
      setTimeout(() => {
        if (markerOf(history.state) === id && !stack.some((other) => other.id === id)) history.back()
      })
    }
  }, [open, id])
}
