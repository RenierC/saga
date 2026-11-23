import { useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SlidersHorizontal, Menu, X } from 'lucide-react'
import { getCategoryMeta, STATUS_OPTIONS, SORT_OPTIONS } from '@/lib/categories'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAllItems } from '@/lib/queryhooks'

interface TopFilterBarProps {
  activeCategory: string
  collapsed: boolean
  itemCount: number | null
  hidden?: boolean
  onMenuToggle: () => void
  menuRef: React.RefObject<HTMLButtonElement | null>
  filtersOpen: boolean
  setFiltersOpen: (open: boolean) => void
}

export function TopFilterBar({
  activeCategory, collapsed, itemCount, hidden, onMenuToggle, menuRef, filtersOpen, setFiltersOpen,
}: TopFilterBarProps) {
  const { data: allItems } = useAllItems()
  const categoryCount = allItems ? allItems.filter(item => item.category === activeCategory).length : null
  return <TopFilterBarPresentation activeCategory={activeCategory} collapsed={collapsed} itemCount={itemCount}
    hidden={hidden} onMenuToggle={onMenuToggle} menuRef={menuRef} filtersOpen={filtersOpen}
    setFiltersOpen={setFiltersOpen} categoryCount={categoryCount} />
}

export function TopFilterBarPresentation({
  activeCategory, collapsed, itemCount, hidden, onMenuToggle, menuRef, filtersOpen, setFiltersOpen, categoryCount,
}: TopFilterBarProps & { categoryCount: number | null }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const filterRef = useRef<HTMLButtonElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const viewsRef = useRef<HTMLDivElement>(null)
  const sortRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(Infinity)
  const [widths, setWidths] = useState<number[]>([])
  const [moreWidth, setMoreWidth] = useState(0)
  const [compact, setCompact] = useState(false)
  const status = searchParams.get('status') || ''
  const sort = searchParams.get('sort') || 'createdAt'
  const filtersActive = status !== '' || sort !== 'createdAt'
  const label = getCategoryMeta(activeCategory)?.label || activeCategory
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const views = viewsRef.current
    const sortElement = sortRef.current
    const measure = measureRef.current
    if (!toolbar || !views || !sortElement || !measure) return
    const calculate = () => {
      const children = [...measure.children]
      const statusWidths = children.slice(0, STATUS_OPTIONS.length).map(child => child.getBoundingClientRect().width)
      const fullSortWidth = children[STATUS_OPTIONS.length + 1].getBoundingClientRect().width
      const fullAvailable = views.getBoundingClientRect().width + sortElement.getBoundingClientRect().width - fullSortWidth
      setCompact(statusWidths.reduce((a, b) => a + b, 0) > fullAvailable)
      setAvailable(views.getBoundingClientRect().width)
      setWidths(statusWidths)
      setMoreWidth(children[STATUS_OPTIONS.length].getBoundingClientRect().width)
    }
    const observer = new ResizeObserver(calculate)
    observer.observe(toolbar)
    observer.observe(views)
    observer.observe(sortElement)
    observer.observe(measure)
    for (const child of measure.children) observer.observe(child)
    calculate()
    return () => observer.disconnect()
  }, [collapsed, hidden, label, categoryCount])
  const update = (key: string, value: string, defaultValue = '') => {
    const params = new URLSearchParams(searchParams)
    if (value === defaultValue) params.delete(key)
    else params.set(key, value)
    navigate(`/${activeCategory}?${params.toString()}`, { replace: true })
  }
  const count = itemCount === null ? '—' : `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
  const totalCount = categoryCount === null ? '—' : `${categoryCount} ${categoryCount === 1 ? 'item' : 'items'}`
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
  const activeIndex = Math.max(0, STATUS_OPTIONS.findIndex(opt => opt.value === status))
  const visible = new Set(STATUS_OPTIONS.map((_, i) => i))
  if (widths.length === STATUS_OPTIONS.length && widths.reduce((a, b) => a + b, 0) > available) {
    let used = widths[activeIndex] + moreWidth
    visible.clear()
    visible.add(activeIndex)
    widths.forEach((width, i) => {
      if (i !== activeIndex && used + width <= available) { visible.add(i); used += width }
    })
  }
  const sortControl = (
    <select aria-label="Sort by" title={`Sort by: ${SORT_OPTIONS.find(opt => opt.value === sort)?.label ?? sort}`} className="cmd-topfilter-sort" value={sort} onChange={e => update('sort', e.target.value, 'createdAt')}>
      {SORT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </select>
  )
  return (
    <>
      {!hidden && (
        <div ref={toolbarRef} className="cmd-shell-toolbar hidden md:flex">
          <h1 className={collapsed ? 'cmd-gallery-title' : 'sr-only'}>{label}</h1>
          <div ref={viewsRef} className="cmd-gallery-views" aria-label="Status views">
            {STATUS_OPTIONS.map((opt, i) => visible.has(i) && <button type="button" key={opt.value} aria-label={opt.label} aria-pressed={status === opt.value} onClick={() => update('status', opt.value)} className={`cmd-topfilter-pill${status === opt.value ? ' active' : ''}`}>{opt.label}{i === 0 && <span className="cmd-gallery-count" aria-hidden="true">{totalCount}</span>}</button>)}
            {visible.size < STATUS_OPTIONS.length && <DropdownMenu>
              <DropdownMenuTrigger asChild><button className="cmd-gallery-more">More</button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {STATUS_OPTIONS.map((opt, i) => !visible.has(i) && <DropdownMenuItem key={opt.value} onSelect={() => update('status', opt.value)}>{opt.label}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>}
          </div>
          <div ref={sortRef} className={`cmd-gallery-sort${compact ? ' compact' : ''}`}><SlidersHorizontal size={16} aria-hidden="true" />{sortControl}</div>
          <div ref={measureRef} className="cmd-gallery-measure" aria-hidden="true">{STATUS_OPTIONS.map((opt, i) => <span className="cmd-topfilter-pill" key={opt.value}>{opt.label}{i === 0 && <span className="cmd-gallery-count">{totalCount}</span>}</span>)}<span className="cmd-gallery-more">More</span><span className="cmd-gallery-sort-measure" /></div>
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
