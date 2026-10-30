'use client'
import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SlidersHorizontal, Plus, Search, Menu } from 'lucide-react'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { getCategoryMeta } from '@/lib/categories'
import { STATUS_OPTIONS, SORT_OPTIONS } from '@/lib/categories'
import { Link } from 'react-router-dom'
import { LibraryModeIndicator } from '@/components/LibraryControls'
import { useLibrarySession } from '@/lib/LibrarySession'
import { Kbd, ShortcutTooltip, platformModifier } from '@/components/ui/shortcut-tooltip'

interface TopFilterBarProps {
  activeCategory: string
  itemCount: number | null
  /** When true, the filter bar is hidden (detail route — full-bleed view) */
  hidden?: boolean
  onMenuToggle: () => void
  sidebarCollapsed: boolean
}

export function TopFilterBar({ activeCategory, itemCount, hidden, onMenuToggle, sidebarCollapsed }: TopFilterBarProps) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const { openCmdK } = useCommandPalette()
  const { library } = useLibrarySession()
  const modifier = platformModifier()

  const statusParam = searchParams.get('status') || ''
  const sortParam = (searchParams.get('sort') as 'createdAt' | 'rating' | 'title') || 'createdAt'

  const categoryMeta = getCategoryMeta(activeCategory)
  const categoryLabel = categoryMeta?.label || activeCategory
  const showDesktopBrandOnly = Boolean(hidden && sidebarCollapsed)

  const compactBrand = (
    <div className="cmd-compact-brand" aria-label="Saga library identity">
      <Link to="/" className="cmd-sidebar-logo">saga</Link>
      <LibraryModeIndicator library={library} />
    </div>
  )

  // Close mobile sheet on route change
  useEffect(() => {
    setMobileFiltersOpen(false)
  }, [activeCategory])

  // Close sheet on outside click
  useEffect(() => {
    if (!mobileFiltersOpen) return
    const handler = (e: MouseEvent) => {
      const sheet = document.getElementById('mobile-filter-sheet')
      const trigger = document.getElementById('mobile-filter-trigger')
      if (sheet && !sheet.contains(e.target as Node) && !trigger?.contains(e.target as Node)) {
        setMobileFiltersOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [mobileFiltersOpen])

  const setStatus = (status: string) => {
    const params = new URLSearchParams(searchParams)
    if (status) params.set('status', status)
    else params.delete('status')
    navigate(`/${activeCategory}?${params.toString()}`, { replace: true })
  }

  const setSort = (sort: string) => {
    const params = new URLSearchParams(searchParams)
    if (sort !== 'createdAt') params.set('sort', sort)
    else params.delete('sort')
    navigate(`/${activeCategory}?${params.toString()}`, { replace: true })
  }

  return (
    <>
      {/* ── Desktop top filter bar ───────────────────────────────────── */}
      <div className={showDesktopBrandOnly ? 'cmd-topfilter hidden md:flex' : hidden ? 'hidden' : 'cmd-topfilter hidden md:flex'}>
        {showDesktopBrandOnly ? compactBrand : <>
        {sidebarCollapsed && compactBrand}
        <div className="cmd-topfilter-category-group">
          <span className="cmd-topfilter-section-label shrink-0">{categoryLabel}</span>
          <div className="flex items-center gap-[3px]">
            {STATUS_OPTIONS.map(opt => (
              <button
                key={opt.value}
                onClick={() => setStatus(opt.value)}
                className={`cmd-topfilter-pill${statusParam === opt.value ? ' active' : ''}`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          <span className="cmd-topfilter-count tabular-nums">
            {itemCount !== null ? `${itemCount} items` : '—'}
          </span>
          <select
            className="cmd-topfilter-sort"
            value={sortParam}
            onChange={e => setSort(e.target.value)}
          >
            {SORT_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <ShortcutTooltip label="Search your library" shortcut={<><Kbd>/</Kbd><span>or</span><Kbd>{modifier}</Kbd><span>+</span><Kbd>K</Kbd></>}>
            <button type="button" className="cmd-topfilter-icon-btn" aria-label="Search your library" onClick={event => openCmdK({ mode: 'default', returnFocusTo: event.currentTarget })}>
              <Search size={14} aria-hidden="true" />
            </button>
          </ShortcutTooltip>
          <ShortcutTooltip label="Quick add" shortcut={<Kbd>+</Kbd>}>
            <button type="button" className="cmd-topfilter-icon-btn" aria-label="Quick add" onClick={event => openCmdK({ mode: 'add', returnFocusTo: event.currentTarget })}>
              <Plus size={14} aria-hidden="true" />
            </button>
          </ShortcutTooltip>
        </div>
        </>}
      </div>

      {/* ── Mobile filter bar ─────────────────────────────────────────── */}
      <div className="cmd-topfilter-mobile md:hidden flex items-center gap-2 px-3 py-2 border-b border-border/50">
        <button
          type="button"
          className="cmd-topfilter-mobile-menu"
          title="Open sidebar"
          aria-label="Open sidebar"
          onClick={onMenuToggle}
        >
          <Menu size={15} aria-hidden="true" />
        </button>
        {sidebarCollapsed && compactBrand}
        {!hidden && <div className="ml-auto flex items-center gap-2">
          <button
            id="mobile-filter-trigger"
            className="cmd-topfilter-mobile-trigger"
            onClick={() => setMobileFiltersOpen(v => !v)}
          >
            <SlidersHorizontal size={11} />
            <span>Filter</span>
            {statusParam && <span className="cmd-topfilter-mobile-active-dot" />}
          </button>
          <span className="cmd-topfilter-count tabular-nums text-xs text-muted-foreground">
            {itemCount !== null ? itemCount : '—'}
          </span>
        </div>}
      </div>

      {/* ── Mobile filter sheet (portal-style overlay) ────────────────── */}
      {mobileFiltersOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 md:hidden"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div
            id="mobile-filter-sheet"
            className="cmd-topfilter-sheet"
          >
            <div className="cmd-topfilter-sheet-header">
              <span className="text-sm font-semibold">{categoryLabel} Filters</span>
              <button
                className="text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setMobileFiltersOpen(false)}
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Status */}
              <div>
                <p className="cmd-topfilter-label mb-2">Status</p>
                <div className="flex flex-wrap gap-2">
                  {STATUS_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => setStatus(opt.value)}
                      className={`cmd-topfilter-pill${statusParam === opt.value ? ' active' : ''}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sort */}
              <div>
                <p className="cmd-topfilter-label mb-2">Sort by</p>
                <select
                  className="cmd-topfilter-sort w-full"
                  value={sortParam}
                  onChange={e => setSort(e.target.value)}
                >
                  {SORT_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

            </div>
          </div>
        </>
      )}
    </>
  )
}
