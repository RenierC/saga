import { createContext, useContext, useState, useCallback, useEffect } from 'react'

interface HubContextValue {
  itemCount: number | null
  setItemCount: (count: number | null) => void
  selectedItemId: string | null
  setSelectedItemId: (id: string | null) => void
  detailLayout: 'split' | 'focus'
  setDetailLayout: (layout: 'split' | 'focus') => void
  splitRatio: number
  setSplitRatio: (ratio: number) => void
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  viewMode: 'grid' | 'list'
  setViewMode: (mode: 'grid' | 'list') => void
}

const HubContext = createContext<HubContextValue>({
  itemCount: null,
  setItemCount: () => {},
  selectedItemId: null,
  setSelectedItemId: () => {},
  detailLayout: 'split',
  setDetailLayout: () => {},
  splitRatio: 60,
  setSplitRatio: () => {},
  sidebarCollapsed: false,
  setSidebarCollapsed: () => {},
  viewMode: 'grid',
  setViewMode: () => {},
})

const LS_SPLIT_RATIO = 'saga:splitRatio'

function loadSplitRatio(): number {
  try {
    const raw = localStorage.getItem(LS_SPLIT_RATIO)
    if (raw !== null) {
      const n = parseFloat(raw)
      if (!isNaN(n) && n >= 20 && n <= 80) return n
    }
  } catch { /* ignore */ }
  return 60
}

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [itemCount, setItemCountState] = useState<number | null>(null)
  const [selectedItemId, setSelectedItemIdState] = useState<string | null>(null)
  const [detailLayout, setDetailLayout] = useState<'split' | 'focus'>('split')
  const [splitRatio, setSplitRatioState] = useState(loadSplitRatio)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return !window.matchMedia('(min-width: 768px)').matches
    }
    return false
  })
  const [viewMode, setViewModeState] = useState<'grid' | 'list'>('grid')

  // Auto-expand sidebar when resizing to desktop
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia('(min-width: 768px)')
    const handler = (e: MediaQueryListEvent) => setSidebarCollapsed(!e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  const setItemCount = useCallback((count: number | null) => {
    setItemCountState(count)
  }, [])

  /**
   * setSelectedItemId — STABLE IDENTITY REQUIRED.
   *
   * All HubContext setters MUST be useCallback with empty deps.
   * Without stable identity, HubPage effects that list setSelectedItemId
   * in their deps array re-fire on every render → click item → detail opens
   * → setter identity changes → effect fires → detail closes → loop.
   *
   * NOTE: detailLayout is managed separately via setDetailLayout.
   * Visibility is controlled by selectedItemId; overview collapse uses
   * both detailLayout and selectedItemId so focus mode hides gallery only
   * when an item IS selected.
   */
  const setSelectedItemId = useCallback((id: string | null) => {
    setSelectedItemIdState(id)
  }, [])

  const setSplitRatio = useCallback((ratio: number) => {
    const clamped = Math.min(80, Math.max(20, ratio))
    setSplitRatioState(clamped)
    try { localStorage.setItem(LS_SPLIT_RATIO, String(clamped)) } catch { /* ignore */ }
  }, [])

  const setSidebarCollapsedFn = useCallback((collapsed: boolean) => {
    setSidebarCollapsed(collapsed)
  }, [])

  const setViewMode = useCallback((mode: 'grid' | 'list') => {
    setViewModeState(mode)
  }, [])

  return (
    <HubContext.Provider value={{
      itemCount,
      setItemCount,
      selectedItemId,
      setSelectedItemId,
      detailLayout,
      setDetailLayout,
      splitRatio,
      setSplitRatio,
      sidebarCollapsed,
      setSidebarCollapsed: setSidebarCollapsedFn,
      viewMode,
      setViewMode,
    }}>
      {children}
    </HubContext.Provider>
  )
}

export function useHub() {
  return useContext(HubContext)
}

// Custom event for Add button in AppShell → open form in HubPage
export function dispatchOpenAddForm() {
  window.dispatchEvent(new CustomEvent('hub:open-add'))
}