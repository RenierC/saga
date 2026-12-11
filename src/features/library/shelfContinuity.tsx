import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { isShelf } from '@/lib/categories'
import { parseShelfParams } from '@/lib/shelfParams'

type Snapshot = { key: string; itemId: string; index: number; scrollTop: number }
type Continuity = { capture: (itemId: string) => void }
const Context = createContext<Continuity>({ capture: () => {} })

/** Match the effective shelf view, not query parameter ordering or irrelevant values. */
export function getShelfViewKey(shelf: string | undefined, search: string) {
  const { status, sort, genre, revisit } = parseShelfParams(search, isShelf(shelf) ? shelf : 'all')
  return JSON.stringify([shelf ?? '', status ?? '', sort, genre ?? '', revisit])
}

export function ShelfContinuityProvider({ children }: { children: ReactNode }) {
  const snapshot = useRef<Snapshot | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const [category, id] = location.pathname.split('/').filter(Boolean)
  const key = useMemo(() => getShelfViewKey(category, location.search), [category, location.search])
  const wasDetail = useRef(Boolean(id))
  const capture = useCallback(
    (itemId: string) => {
      const scrollport = root.current?.querySelector<HTMLElement>('[data-shelf-scrollport]')
      const cards = [...(scrollport?.querySelectorAll<HTMLElement>('[data-item-id]') ?? [])]
      snapshot.current = {
        key,
        itemId,
        index: cards.findIndex((card) => card.dataset.itemId === itemId),
        scrollTop: scrollport?.scrollTop ?? 0,
      }
    },
    [key],
  )

  useLayoutEffect(() => {
    const saved = snapshot.current
    const returnedFromDetail = wasDetail.current && !id
    wasDetail.current = Boolean(id)
    if (id || !returnedFromDetail || !saved) return
    // Consume only an actual detail→shelf return; unrelated navigation/renders must not steal focus.
    if (saved.key !== key) {
      snapshot.current = null
      return
    }
    const container = root.current
    if (!container) return
    let frame: number | undefined
    const restoreWhenReady = () => {
      const scrollport = container.querySelector<HTMLElement>('[data-shelf-scrollport]')
      if (!scrollport || scrollport.dataset.shelfReady !== 'true') return false
      frame = restoreSnapshot(saved, scrollport)
      snapshot.current = null
      return true
    }
    // Suspense may not have mounted the shelf yet; an invalidated list may also
    // still be refetching. Restore against the settled result, not stale cards.
    const observer = new MutationObserver(() => {
      if (restoreWhenReady()) observer.disconnect()
    })
    if (!restoreWhenReady()) {
      observer.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-shelf-ready'],
      })
    }
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [id, key, location.pathname])

  return (
    <Context.Provider value={{ capture }}>
      <div ref={root} className="contents">
        {children}
      </div>
    </Context.Provider>
  )
}

function restoreSnapshot(saved: Snapshot, scrollport: HTMLElement) {
  const cards = [...scrollport.querySelectorAll<HTMLElement>('[data-item-id]')]
  const target =
    cards.find((card) => card.dataset.itemId === saved.itemId) ??
    (cards.length ? cards[Math.max(0, Math.min(saved.index, cards.length - 1))] : null)
  scrollport.scrollTop = saved.scrollTop
  return requestAnimationFrame(() => {
    scrollport.scrollTop = saved.scrollTop
    if (target?.isConnected) target.focus({ preventScroll: true })
    else (scrollport.querySelector<HTMLElement>('button') ?? scrollport).focus({ preventScroll: true })
  })
}

export function useShelfContinuity() {
  return useContext(Context)
}
