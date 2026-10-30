import { useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SlidersHorizontal, Plus, Search, Menu, X } from 'lucide-react'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { getCategoryMeta, STATUS_OPTIONS, SORT_OPTIONS } from '@/lib/categories'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Kbd, ShortcutTooltip, platformModifier } from '@/components/ui/shortcut-tooltip'

interface TopFilterBarProps {
  activeCategory: string
  itemCount: number | null
  hidden?: boolean
  onMenuToggle: () => void
  menuRef: React.RefObject<HTMLButtonElement | null>
  filtersOpen: boolean
  setFiltersOpen: (open: boolean) => void
}

export function TopFilterBar({
  activeCategory, itemCount, hidden, onMenuToggle, menuRef, filtersOpen, setFiltersOpen,
}: TopFilterBarProps) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { openCmdK } = useCommandPalette()
  const modifier = platformModifier()
  const filterRef = useRef<HTMLButtonElement>(null)
  const status = searchParams.get('status') || ''
  const sort = searchParams.get('sort') || 'createdAt'
  const filtersActive = status !== '' || sort !== 'createdAt'
  const label = getCategoryMeta(activeCategory)?.label || activeCategory
  const update = (key: string, value: string, defaultValue = '') => {
    const params = new URLSearchParams(searchParams)
    if (value === defaultValue) params.delete(key)
    else params.set(key, value)
    navigate(`/${activeCategory}?${params.toString()}`, { replace: true })
  }
  const count = itemCount === null ? '—' : `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
  const statuses = STATUS_OPTIONS.map(opt => (
    <button
      type="button"
      key={opt.value}
      aria-pressed={status === opt.value}
      onClick={() => update('status', opt.value)}
      className={`cmd-topfilter-pill${status === opt.value ? ' active' : ''}`}
    >
      {opt.label}
    </button>
  ))
  const sortControl = (
    <select aria-label="Sort by" className="cmd-topfilter-sort" value={sort} onChange={e => update('sort', e.target.value, 'createdAt')}>
      {SORT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </select>
  )
  return (
    <>
      {!hidden && (
        <div className="cmd-shell-toolbar hidden md:flex">
          <div className="cmd-shell-title">
            <h1>{label}</h1>
            <span className="cmd-topfilter-count">{count}</span>
          </div>
          <div className="cmd-shell-actions">
            <ShortcutTooltip label="Search your library" shortcut={<><Kbd>/</Kbd><span>or</span><Kbd>{modifier}</Kbd><span>+</span><Kbd>K</Kbd></>}>
              <button
                type="button"
                className="cmd-shell-action cmd-topfilter-icon-btn"
                aria-label="Search your library"
                onClick={e => openCmdK({ mode: 'default', returnFocusTo: e.currentTarget })}
              >
                <Search size={15} aria-hidden="true" /> Search
              </button>
            </ShortcutTooltip>
            <ShortcutTooltip label="Quick add" shortcut={<Kbd>+</Kbd>}>
              <button
                type="button"
                className="cmd-shell-action cmd-shell-add"
                aria-label="Quick add"
                onClick={e => openCmdK({ mode: 'add', returnFocusTo: e.currentTarget })}
              >
                <Plus size={15} aria-hidden="true" /> Add title
              </button>
            </ShortcutTooltip>
          </div>
          <div className="cmd-topfilter cmd-shell-filters">
            <div className="flex flex-wrap gap-1">{statuses}</div>
            <div className="ml-auto flex items-center gap-2">
              <span className="cmd-topfilter-count">Sort</span>
              {sortControl}
            </div>
          </div>
        </div>
      )}
      <div className="cmd-topfilter-mobile md:hidden">
        <div className="cmd-shell-mobile-title">
          <button ref={menuRef} type="button" className="cmd-topfilter-mobile-menu" aria-label="Open sidebar" onClick={onMenuToggle}>
            <Menu size={16} />
          </button>
          {!hidden && <><h1>{label}</h1><span className="cmd-topfilter-count">{count}</span></>}
          {!hidden && (
            <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
              <DialogTrigger asChild>
                <button ref={filterRef} type="button" className="cmd-topfilter-mobile-trigger" aria-label="Filter & sort" aria-describedby="mobile-filter-state">
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  {filtersActive && <span className="cmd-topfilter-mobile-active-dot" aria-hidden="true" />}
                </button>
              </DialogTrigger>
              <span id="mobile-filter-state" className="sr-only">{filtersActive ? 'Filters or sort active' : 'Default filters and sort'}</span>
            <DialogContent
              variant="shellFilter"
              showCloseButton={false}
              aria-describedby={undefined}
              onCloseAutoFocus={e => {
                e.preventDefault()
                filterRef.current?.focus()
              }}
            >
              <div className="cmd-topfilter-sheet-header">
                <DialogTitle>{label} filters</DialogTitle>
                <DialogClose asChild>
                  <button type="button" className="cmd-shell-sheet-close" aria-label="Close">
                    <X size={16} aria-hidden="true" />
                  </button>
                </DialogClose>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <p className="cmd-topfilter-label mb-2">Status</p>
                  <div className="cmd-shell-sheet-status">{statuses}</div>
                </div>
                <div>
                  <label className="cmd-topfilter-label mb-2 block" htmlFor="mobile-sort">Sort by</label>
                  <select
                    id="mobile-sort"
                    className="cmd-topfilter-sort w-full"
                    value={sort}
                    onChange={e => update('sort', e.target.value, 'createdAt')}
                  >
                    {SORT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                </div>
                <p className="cmd-topfilter-count">Showing {count}</p>
              </div>
            </DialogContent>
            </Dialog>
          )}
        </div>
      </div>
    </>
  )
}
