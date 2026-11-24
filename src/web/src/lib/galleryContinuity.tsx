import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { useOptionalLibrarySession } from './LibrarySession'
import { getCategoryMeta, SORT_OPTIONS, STATUS_OPTIONS } from './categories'

type Snapshot = { key: string; itemId: string; index: number; scrollTop: number }
type Continuity = { capture: (itemId: string) => void }
const Context = createContext<Continuity>({ capture: () => {} })

/** Match the effective gallery view, not query parameter ordering or irrelevant values. */
export function getGalleryViewKey(library: string, category: string | undefined, search: string) {
  const params = new URLSearchParams(search)
  const status = params.get('status') ?? ''
  const sort = params.get('sort') ?? 'createdAt'
  const year = params.get('year') ?? ''
  return JSON.stringify([
    library,
    getCategoryMeta(category)?.key ?? 'movies',
    STATUS_OPTIONS.some(option => option.value === status) ? status : '',
    SORT_OPTIONS.some(option => option.value === sort) ? sort : 'createdAt',
    category === 'movies' && /^\d{1,4}$/.test(year) ? year : '',
  ])
}

export function GalleryContinuityProvider({ children }: { children: ReactNode }) {
  const snapshot = useRef<Snapshot | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // The experimental Convex Books shell shares gallery continuity without
  // mounting the legacy SQLite library-session provider.
  const session = useOptionalLibrarySession()
  const library = session?.library ?? 'books-experiment'
  const location = useLocation()
  const { category, id } = useParams<{ category: string; id: string }>()
  const pathCategory = location.pathname.split('/').filter(Boolean)[0] || category
  const key = useMemo(() => getGalleryViewKey(library, pathCategory, location.search), [library, pathCategory, location.search])
  const wasDetail = useRef(Boolean(id))
  const capture = useCallback((itemId: string) => {
    const scrollport = root.current?.querySelector<HTMLElement>('[data-gallery-scrollport]')
    const cards = [...(scrollport?.querySelectorAll<HTMLElement>('[data-item-id]') ?? [])]
    snapshot.current = { key, itemId, index: cards.findIndex(card => card.dataset.itemId === itemId), scrollTop: scrollport?.scrollTop ?? 0 }
  }, [key])

  useLayoutEffect(() => {
    const saved = snapshot.current
    const returnedFromDetail = wasDetail.current && !id
    wasDetail.current = Boolean(id)
    if (id || !returnedFromDetail || !saved) return
    // Consume only an actual detail→gallery return; unrelated navigation/renders must not steal focus.
    if (saved.key !== key) { snapshot.current = null; return }
    const container = root.current
    if (!container) return
    let frame: number | undefined
    const restoreWhenReady = () => {
      const scrollport = container.querySelector<HTMLElement>('[data-gallery-scrollport]')
      if (!scrollport || scrollport.dataset.galleryReady !== 'true') return false
      frame = restoreSnapshot(saved, scrollport)
      snapshot.current = null
      return true
    }
    // Suspense may not have mounted the gallery yet; an invalidated list may also
    // still be refetching. Restore against the settled result, not stale cards.
    const observer = new MutationObserver(() => {
      if (restoreWhenReady()) observer.disconnect()
    })
    if (!restoreWhenReady()) {
      observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-gallery-ready'] })
    }
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [id, key, location.pathname])

  return <Context.Provider value={{ capture }}><div ref={root} className="contents">{children}</div></Context.Provider>
}

function restoreSnapshot(saved: Snapshot, scrollport: HTMLElement) {
  const cards = [...scrollport.querySelectorAll<HTMLElement>('[data-item-id]')]
  const target = cards.find(card => card.dataset.itemId === saved.itemId)
    ?? (cards.length ? cards[Math.max(0, Math.min(saved.index, cards.length - 1))] : null)
  scrollport.scrollTop = saved.scrollTop
  return requestAnimationFrame(() => {
    scrollport.scrollTop = saved.scrollTop
    if (target?.isConnected) target.focus({ preventScroll: true })
    else (scrollport.querySelector<HTMLElement>('button') ?? scrollport).focus({ preventScroll: true })
  })
}

export function useGalleryContinuity() { return useContext(Context) }
