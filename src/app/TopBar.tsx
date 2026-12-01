import { useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Menu, SlidersHorizontal, X } from 'lucide-react'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { parseGalleryParams, SORTS } from '@/lib/galleryParams'
import { STATUSES, STATUS_UI } from '@/lib/status'

const VIEWS = [
  { value: '', label: 'All' },
  ...STATUSES.map((status) => ({ value: status, label: STATUS_UI[status].label })),
]

/** The gallery's status views and sort (desktop toolbar, phone filter sheet) and the phone menu button. */
export function TopBar({
  category,
  collapsed,
  count,
  showFilters,
  onMenuToggle,
  menuRef,
  filtersOpen,
  setFiltersOpen,
}: {
  category: CategoryKey | undefined
  collapsed: boolean
  count: number | null
  showFilters: boolean
  onMenuToggle: () => void
  menuRef: React.RefObject<HTMLButtonElement | null>
  filtersOpen: boolean
  setFiltersOpen: (open: boolean) => void
}) {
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
  const { status: statusParam, sort } = parseGalleryParams(searchParams)
  const status = statusParam ?? ''
  const filtersActive = status !== '' || sort !== 'added'
  const label = getCategoryLabel(category)
  const countLabel = count === null ? '—' : `${count} ${count === 1 ? 'item' : 'items'}`

  // Show as many status views as fit; the rest go under "More". Widths come from a hidden measuring row.
  useLayoutEffect(() => {
    const [toolbar, views, sortElement, measure] = [
      toolbarRef.current,
      viewsRef.current,
      sortRef.current,
      measureRef.current,
    ]
    if (!toolbar || !views || !sortElement || !measure) return
    const calculate = () => {
      const children = [...measure.children]
      const viewWidths = children.slice(0, VIEWS.length).map((child) => child.getBoundingClientRect().width)
      const fullSortWidth = children[VIEWS.length + 1].getBoundingClientRect().width
      const fullAvailable =
        views.getBoundingClientRect().width + sortElement.getBoundingClientRect().width - fullSortWidth
      setCompact(viewWidths.reduce((a, b) => a + b, 0) > fullAvailable)
      setAvailable(views.getBoundingClientRect().width)
      setWidths(viewWidths)
      setMoreWidth(children[VIEWS.length].getBoundingClientRect().width)
    }
    const observer = new ResizeObserver(calculate)
    for (const element of [toolbar, views, sortElement, measure, ...measure.children]) observer.observe(element)
    calculate()
    return () => observer.disconnect()
  }, [collapsed, showFilters, label, count])

  const update = (key: 'status' | 'sort', value: string, defaultValue = '') => {
    const params = new URLSearchParams(searchParams)
    if (value === defaultValue) params.delete(key)
    else params.set(key, value)
    void navigate(`/${category}?${params}`, { replace: true })
  }
  const activeIndex = Math.max(
    0,
    VIEWS.findIndex((view) => view.value === status),
  )
  const visible = new Set(VIEWS.map((_, i) => i))
  if (widths.length === VIEWS.length && widths.reduce((a, b) => a + b, 0) > available) {
    let used = widths[activeIndex] + moreWidth
    visible.clear()
    visible.add(activeIndex)
    widths.forEach((width, i) => {
      if (i !== activeIndex && used + width <= available) {
        visible.add(i)
        used += width
      }
    })
  }
  const sortOptions = SORTS.map((option) => (
    <option key={option.value} value={option.value}>
      {option.label}
    </option>
  ))

  return (
    <>
      {showFilters && (
        <div ref={toolbarRef} className="shell-toolbar hidden md:flex">
          <h1 className={collapsed ? 'topbar-title' : 'sr-only'}>{label}</h1>
          <div ref={viewsRef} className="topbar-views" aria-label="Status views">
            {VIEWS.map(
              (view, i) =>
                visible.has(i) && (
                  <button
                    type="button"
                    key={view.value}
                    aria-label={view.label}
                    aria-pressed={status === view.value}
                    onClick={() => update('status', view.value)}
                    className={`topbar-pill${status === view.value ? ' active' : ''}`}
                  >
                    {view.label}
                    {i === 0 && (
                      <span className="topbar-count" aria-hidden="true">
                        {countLabel}
                      </span>
                    )}
                  </button>
                ),
            )}
            {visible.size < VIEWS.length && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="topbar-more">
                    More
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {VIEWS.map(
                    (view, i) =>
                      !visible.has(i) && (
                        <DropdownMenuItem key={view.value} onSelect={() => update('status', view.value)}>
                          {view.label}
                        </DropdownMenuItem>
                      ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <div ref={sortRef} className={`topbar-sort${compact ? ' compact' : ''}`}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <select
              aria-label="Sort by"
              title={`Sort by: ${SORTS.find((option) => option.value === sort)?.label}`}
              className="topbar-sort-select"
              value={sort}
              onChange={(event) => update('sort', event.target.value, 'added')}
            >
              {sortOptions}
            </select>
          </div>
          <div ref={measureRef} className="topbar-measure" aria-hidden="true">
            {VIEWS.map((view, i) => (
              <span className="topbar-pill" key={view.value}>
                {view.label}
                {i === 0 && <span className="topbar-count">{countLabel}</span>}
              </span>
            ))}
            <span className="topbar-more">More</span>
            <span className="topbar-sort-measure" />
          </div>
        </div>
      )}
      <div className="topbar-mobile md:hidden">
        <div className="shell-mobile-title">
          <button
            ref={menuRef}
            type="button"
            className="topbar-mobile-menu"
            aria-label="Open sidebar"
            onClick={onMenuToggle}
          >
            <Menu size={16} />
          </button>
          {showFilters && (
            <>
              <h1>{label}</h1>
              <span className="topbar-mobile-count">{countLabel}</span>
              <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
                <DialogTrigger asChild>
                  <button
                    ref={filterRef}
                    type="button"
                    className="topbar-mobile-trigger"
                    aria-label="Filter & sort"
                    aria-describedby="mobile-filter-state"
                  >
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    {filtersActive && <span className="topbar-mobile-active-dot" aria-hidden="true" />}
                  </button>
                </DialogTrigger>
                <span id="mobile-filter-state" className="sr-only">
                  {filtersActive ? 'Filters or sort active' : 'Default filters and sort'}
                </span>
                <DialogContent
                  variant="shellFilter"
                  showCloseButton={false}
                  aria-describedby={undefined}
                  onCloseAutoFocus={(event) => {
                    event.preventDefault()
                    filterRef.current?.focus()
                  }}
                >
                  <div className="topbar-sheet-header">
                    <DialogTitle>{label} filters</DialogTitle>
                    <DialogClose asChild>
                      <button type="button" className="shell-sheet-close" aria-label="Close">
                        <X size={16} aria-hidden="true" />
                      </button>
                    </DialogClose>
                  </div>
                  <div className="space-y-4 p-5">
                    <div>
                      <p className="topbar-label mb-2">Status</p>
                      <div className="shell-sheet-status">
                        {VIEWS.map((view) => (
                          <button
                            type="button"
                            key={view.value}
                            aria-pressed={status === view.value}
                            onClick={() => update('status', view.value)}
                            className={`topbar-pill${status === view.value ? ' active' : ''}`}
                          >
                            {view.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="topbar-label mb-2 block" htmlFor="mobile-sort">
                        Sort by
                      </label>
                      <select
                        id="mobile-sort"
                        className="topbar-sort-select w-full"
                        value={sort}
                        onChange={(event) => update('sort', event.target.value, 'added')}
                      >
                        {sortOptions}
                      </select>
                    </div>
                    <p className="topbar-mobile-count">Showing {countLabel}</p>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
        </div>
      </div>
    </>
  )
}
