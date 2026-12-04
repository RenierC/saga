import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePaginatedQuery } from 'convex/react'
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  BarChart2,
  LibraryBig,
  Menu as MenuIcon,
  Plus,
  Repeat2,
  Search,
  Settings,
  SlidersHorizontal,
  Tag,
} from 'lucide-react'
import { api } from '@convex/_generated/api'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CATEGORIES, getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { STATUSES, statusLabel, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useCategoryCount } from '../Shell'
import { GalleryCardVariant, type Card, type GalleryOptions } from './Sections'

export type Shelf = CategoryKey | 'all'
export type BrowseOptions = { phoneHeader: 'title' | 'three'; nav: 'top' | 'bottom' }
type Sort = 'added' | 'rating' | 'title' | 'year'
type BrowseCard = Card & { genres: string[]; revisit: boolean | null; addedAt: number }

// The decided card (gallery pass).
const CARD: GalleryOptions = { frame: 'box', status: 'tag', hover: 'both', title: 'sans' }
const SINGULAR: Record<CategoryKey, string> = {
  movies: 'Movie',
  series: 'Series',
  anime: 'Anime',
  books: 'Book',
  games: 'Game',
}
const QUEUE: Record<CategoryKey, string> = {
  movies: 'Watchlist',
  series: 'Watchlist',
  anime: 'Watchlist',
  books: 'Reading list',
  games: 'Backlog',
}
const AGAIN: Record<Shelf, string> = {
  all: 'Would revisit',
  movies: 'Would watch again',
  series: 'Would watch again',
  anime: 'Would watch again',
  books: 'Would read again',
  games: 'Would play again',
}
const SORT_LABEL: Record<Sort, string> = { added: 'Recently added', rating: 'Rating', title: 'Title', year: 'Year' }

/** S3: only the sorts that mean something for the status, and a default per status. */
function sortsFor(status: Status | 'all'): Sort[] {
  if (status === 'queued') return ['added', 'title', 'year']
  if (status === 'completed') return ['rating', 'added', 'title', 'year']
  return ['added', 'rating', 'title', 'year']
}
const defaultSort = (status: Status | 'all'): Sort => (status === 'completed' ? 'rating' : 'added')

const statusWord = (status: Status, shelf: Shelf) =>
  status === 'queued' ? (shelf === 'all' ? 'Queued' : QUEUE[shelf]) : statusLabel(status)

/** On the All shelf a card names its category with the category's icon before the year, so the position
 * (S1 · E3) still fits on the line. */
function AllYearLine({ card }: { card: BrowseCard }) {
  const Icon = CATEGORIES.find((c) => c.key === card.category)?.icon
  return (
    <>
      {Icon && <Icon size={12} aria-label={SINGULAR[card.category]} />}
      {card.year ?? ''}
    </>
  )
}

/** One category, loaded whole in pages of 100 (prototype only: the build pages on the server). */
function useCategoryCards(category: CategoryKey, enabled: boolean): BrowseCard[] | undefined {
  const page = usePaginatedQuery(api.items.gallery, enabled ? { category } : 'skip', { initialNumItems: 100 })
  useEffect(() => {
    if (page.status === 'CanLoadMore') page.loadMore(100)
  }, [page.status]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!enabled) return []
  if (page.status === 'LoadingFirstPage') return undefined
  return page.results.map((row) => ({
    id: row._id,
    category: row.category,
    title: row.title,
    year: row.year,
    status: row.status,
    rating: row.rating,
    coverUrl: row.coverUrl,
    position: row.position,
    genres: row.genres,
    revisit: row.revisit,
    addedAt: row.addedAt,
  }))
}

function useShelf(shelf: Shelf): BrowseCard[] | undefined {
  // A fixed list, so the hook order never changes.
  const perCategory = CATEGORIES.map(({ key }) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useCategoryCards(key, shelf === 'all' || shelf === key),
  )
  if (perCategory.some((cards) => cards === undefined)) return undefined
  return perCategory.flatMap((cards) => cards ?? [])
}

function sortCards(cards: BrowseCard[], sort: Sort) {
  const by: Record<Sort, (a: BrowseCard, b: BrowseCard) => number> = {
    added: (a, b) => b.addedAt - a.addedAt,
    rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title),
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
  }
  return [...cards].sort(by[sort])
}

const control =
  't-body flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-foreground transition-colors duration-150 hover:border-selected-border hover:bg-hover'

function Menu<T extends string>({
  icon,
  label,
  value,
  options,
  onChange,
  active = false,
}: {
  icon: ReactNode
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  active?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn(control, active && 'border-selected-border bg-selected')}>
          {icon}
          {label}
          <ChevronDown size={13} aria-hidden="true" className="text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
          {options.map(([key, text]) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** S2: status tabs with the count on the selected tab only, and an underline that slides to it. */
function StatusTabs({
  shelf,
  value,
  count,
  onChange,
}: {
  shelf: Shelf
  value: Status | 'all'
  count: number | undefined
  onChange: (value: Status | 'all') => void
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [bar, setBar] = useState({ left: 0, width: 0 })
  useEffect(() => {
    const node = refs.current[value]
    if (node) setBar({ left: node.offsetLeft, width: node.offsetWidth })
  }, [value, count, shelf])
  const tabs: (Status | 'all')[] = ['all', ...STATUSES]
  return (
    <div className="relative -mb-px flex min-w-0 gap-4 overflow-x-auto" role="tablist" aria-label="Status">
      {tabs.map((tab) => {
        const selected = tab === value
        return (
          <button
            key={tab}
            ref={(node) => {
              refs.current[tab] = node
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab)}
            className={cn(
              't-body flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors duration-150',
              selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab === 'all' ? 'All' : statusWord(tab, shelf)}
            {selected && count !== undefined && <span className="t-value text-xs text-muted-foreground">{count}</span>}
          </button>
        )
      })}
      <span
        aria-hidden="true"
        className="absolute bottom-0 h-0.5 rounded-full bg-foreground transition-[left,width] duration-200 ease-out motion-reduce:transition-none"
        style={{ left: bar.left, width: bar.width }}
      />
    </div>
  )
}

/** Phones: Shelf, Search, Add (centred, the one accented item), Activity, Settings. Icons over short labels, 56 px tall,
 * hidden while scrolling down. Replaces the floating button and the menu. */
function BottomBar({ hidden }: { hidden: boolean }) {
  const items = [
    ['Shelf', LibraryBig, true],
    ['Search', Search, false],
    ['Add', Plus, false],
    ['Activity', BarChart2, false],
    ['Settings', Settings, false],
  ] as const
  return (
    <nav
      aria-label="Main"
      className={cn(
        'absolute inset-x-0 bottom-0 z-[5] grid h-14 grid-cols-5 border-t border-border bg-sidebar transition-[translate] duration-150 ease-out motion-reduce:transition-none @xl:hidden',
        hidden && 'translate-y-full',
      )}
    >
      {items.map(([label, Icon, current]) =>
        label === 'Add' ? (
          <button key={label} type="button" aria-label="Add" className="grid place-items-center">
            <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 hover:bg-primary/85">
              <Icon size={20} aria-hidden="true" />
            </span>
          </button>
        ) : (
          <button
            key={label}
            type="button"
            aria-current={current ? 'page' : undefined}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors duration-150',
              current ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </button>
        ),
      )}
    </nav>
  )
}

/** G1, gallery browse: the decided card on a shelf with its browse controls. Live data from scratch. */
export function BrowseVariant({
  shelf,
  onShelf,
  options,
}: {
  shelf: Shelf
  onShelf: (shelf: Shelf) => void
  options: BrowseOptions
}) {
  // A fixed list, so the hook order never changes.
  const shelfCounts = Object.fromEntries(
    // eslint-disable-next-line react-hooks/rules-of-hooks
    CATEGORIES.map(({ key }) => [key, useCategoryCount(key)]),
  ) as Record<CategoryKey, number | undefined>
  const cards = useShelf(shelf)
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [sort, setSort] = useState<Sort>('added')
  const [genre, setGenre] = useState<string>('any')
  const [again, setAgain] = useState(false)
  const [shown, setShown] = useState(48)
  // The sheet stays mounted while it slides away: `sheet` is what it shows, `sheetOpen` drives the motion.
  const [sheet, setSheet] = useState<'category' | 'status' | 'filters' | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  // The bottom bar hides while you scroll down and comes back as soon as you scroll up.
  const [barHidden, setBarHidden] = useState(false)
  const lastScroll = useRef(0)
  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const top = event.currentTarget.scrollTop
    if (Math.abs(top - lastScroll.current) < 8) return
    setBarHidden(top > lastScroll.current && top > 48)
    lastScroll.current = top
  }
  const openSheet = (kind: 'category' | 'status' | 'filters') => {
    setSheet(kind)
    requestAnimationFrame(() => requestAnimationFrame(() => setSheetOpen(true)))
  }
  const closeSheet = () => {
    setSheetOpen(false)
    setTimeout(() => setSheet(null), 100)
  }
  const end = useRef<HTMLDivElement>(null)

  const inStatus = (cards ?? []).filter((card) => status === 'all' || card.status === status)
  const genreCounts = new Map<string, number>()
  for (const card of inStatus) for (const name of card.genres) genreCounts.set(name, (genreCounts.get(name) ?? 0) + 1)
  const genres = [...genreCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const withGenres = inStatus.filter((card) => card.genres.length > 0).length
  const rewatchable = status === 'completed'
  const filtered = sortCards(
    inStatus.filter(
      (card) => (genre === 'any' || card.genres.includes(genre)) && (!rewatchable || !again || card.revisit === true),
    ),
    sortsFor(status).includes(sort) ? sort : defaultSort(status),
  )
  const visible = filtered.slice(0, shown)

  // Scroll-loading: the next 48 arrive as the end of the shelf comes into view.
  useEffect(() => {
    const node = end.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setShown((count) => count + 48)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [filtered.length])

  const pickStatus = (next: Status | 'all') => {
    setStatus(next)
    setSort(defaultSort(next))
    setGenre('any')
    setAgain(false)
    setShown(48)
  }
  const clear = () => {
    setGenre('any')
    setAgain(false)
  }

  const filters = (
    <>
      <Menu
        icon={<Tag size={14} aria-hidden="true" />}
        label={genre === 'any' ? 'Genre' : genre}
        value={genre}
        active={genre !== 'any'}
        onChange={(next) => {
          setGenre(next)
          setShown(48)
        }}
        options={[['any', `Any genre`] as const, ...genres.map(([name, n]) => [name, `${name} · ${n}`] as const)]}
      />
      {rewatchable && (
        <button
          type="button"
          aria-pressed={again}
          onClick={() => setAgain((value) => !value)}
          className={cn(control, again && 'border-selected-border bg-selected')}
        >
          {again ? <Check size={14} aria-hidden="true" /> : <Repeat2 size={14} aria-hidden="true" />}
          {AGAIN[shelf]}
        </button>
      )}
    </>
  )
  const currentSort = sortsFor(status).includes(sort) ? sort : defaultSort(status)
  const activeFilters = (genre !== 'any' ? 1 : 0) + (rewatchable && again ? 1 : 0)
  const count = cards ? filtered.length : undefined
  const tabs: (Status | 'all')[] = ['all', ...STATUSES]
  const tabWord = (tab: Status | 'all') => (tab === 'all' ? 'All' : statusWord(tab, shelf))

  // Phones: every picker is a bottom sheet, the same component whichever button opened it. Two buttons (status;
  // sort & filter) or one button for all of it.
  const statusCounts = new Map<Status | 'all', number>([['all', cards?.length ?? 0]])
  for (const card of cards ?? []) statusCounts.set(card.status, (statusCounts.get(card.status) ?? 0) + 1)
  const sheetRow = (selected: boolean) =>
    cn(
      't-body flex h-10 w-full items-center justify-between rounded-md px-3 text-left transition-colors duration-150',
      selected ? 'bg-selected text-foreground' : 'text-muted-foreground hover:bg-hover hover:text-foreground',
    )
  const statusSection = (
    <section className="flex flex-col gap-1">
      <h3 className="t-label px-3">Status</h3>
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          onClick={() => {
            pickStatus(tab)
            closeSheet()
          }}
          className={sheetRow(tab === status)}
        >
          {tabWord(tab)}
          <span className="flex items-center gap-2">
            <span className="t-value text-xs text-muted-foreground">{statusCounts.get(tab) ?? 0}</span>
            {tab === status ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
          </span>
        </button>
      ))}
    </section>
  )
  const filterSections = (
    <>
      <section className="flex flex-col gap-1">
        <h3 className="t-label px-3">Sort</h3>
        {sortsFor(status).map((key) => (
          <button key={key} type="button" onClick={() => setSort(key)} className={sheetRow(key === currentSort)}>
            {SORT_LABEL[key]}
            {key === currentSort && <Check size={15} aria-hidden="true" />}
          </button>
        ))}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="t-label px-3">Genre</h3>
        <div className="flex flex-wrap gap-1.5 px-1">
          {[['any', 'Any'] as const, ...genres.slice(0, 12).map(([name, n]) => [name, `${name} ${n}`] as const)].map(
            ([key, text]) => (
              <button
                key={key}
                type="button"
                aria-pressed={genre === key}
                onClick={() => setGenre(key)}
                className={cn(
                  't-body h-8 rounded-md border px-2.5 transition-colors duration-150',
                  genre === key
                    ? 'border-selected-border bg-selected text-foreground'
                    : 'border-border text-muted-foreground hover:bg-hover hover:text-foreground',
                )}
              >
                {text}
              </button>
            ),
          )}
        </div>
        {withGenres < inStatus.length && (
          <p className="t-label px-3 pt-1">
            {withGenres} of {inStatus.length} have genres
          </p>
        )}
      </section>
      {rewatchable && (
        <button
          type="button"
          aria-pressed={again}
          onClick={() => setAgain((value) => !value)}
          className={sheetRow(again)}
        >
          {AGAIN[shelf]}
          {again && <Check size={15} aria-hidden="true" />}
        </button>
      )}
      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <button
          type="button"
          onClick={clear}
          className="t-body h-9 rounded-md px-3 text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          Clear filters
        </button>
        <button
          type="button"
          onClick={closeSheet}
          className="t-body h-9 rounded-md bg-primary px-4 text-primary-foreground transition-colors duration-150 hover:bg-primary/85"
        >
          Show {count ?? ''} {count === 1 ? 'title' : 'titles'}
        </button>
      </div>
    </>
  )
  // Phones: two labelled buttons, each opening a bottom sheet; the title shows the status picked.
  // Phones: three pickers, each a bottom sheet. The category is the page's title (tap it to switch); the status
  // button names the status picked, with its count where the desktop tab shows it.
  const shelfName = shelf === 'all' ? 'All' : getCategoryLabel(shelf)
  const statusFace = (
    <>
      <span className="truncate">{status === 'all' ? 'All statuses' : tabWord(status)}</span>
      {count !== undefined && <span className="t-value text-xs text-muted-foreground">{count}</span>}
      <ChevronDown size={13} aria-hidden="true" className="shrink-0 text-muted-foreground" />
    </>
  )
  const statusButton = (
    <button
      type="button"
      aria-label="Status"
      onClick={() => openSheet('status')}
      className={cn(control, 'min-w-0 justify-center')}
    >
      {statusFace}
    </button>
  )
  const filterButton = (
    <button
      type="button"
      aria-label="Sort and filter"
      onClick={() => openSheet('filters')}
      className={cn(control, 'min-w-0 justify-center', activeFilters > 0 && 'border-selected-border bg-selected')}
    >
      <SlidersHorizontal size={14} aria-hidden="true" className="shrink-0" />
      {options.phoneHeader === 'three' ? (
        <span className="truncate">Filter</span>
      ) : (
        <span className="truncate">Sort &amp; filter</span>
      )}
      {activeFilters > 0 && <span className="t-value text-xs">· {activeFilters}</span>}
    </button>
  )
  const categoryIcon = (key: Shelf) => (key === 'all' ? LibraryBig : CATEGORIES.find((c) => c.key === key)?.icon)
  const categorySection = (
    <section className="flex flex-col gap-1">
      <h3 className="t-label px-3">Category</h3>
      {(['all', ...CATEGORIES.map((c) => c.key)] as Shelf[]).map((key) => {
        const Icon = categoryIcon(key)
        const n =
          key === 'all'
            ? Object.values(shelfCounts).every((v) => v !== undefined)
              ? Object.values(shelfCounts).reduce<number>((sum, v) => sum + (v ?? 0), 0)
              : undefined
            : shelfCounts[key]
        return (
          <button
            key={key}
            type="button"
            onClick={() => {
              closeSheet()
              if (key !== shelf) setTimeout(() => onShelf(key), 100)
            }}
            className={sheetRow(key === shelf)}
          >
            <span className="flex items-center gap-2.5">
              {Icon && <Icon size={16} aria-hidden="true" />}
              {key === 'all' ? 'All' : getCategoryLabel(key)}
            </span>
            <span className="flex items-center gap-2">
              <span className="t-value text-xs text-muted-foreground">{n ?? ''}</span>
              {key === shelf ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
            </span>
          </button>
        )
      })}
    </section>
  )
  // Quiet: the three app-bar actions as plain icons of one size and weight (the usual phone app bar); Add keeps the
  // accent color on its glyph only.
  const quietIcon =
    'grid size-10 shrink-0 place-items-center rounded-md text-foreground transition-colors duration-150 hover:bg-hover'
  const menuButton = (
    <button type="button" aria-label="Menu" className={quietIcon}>
      <MenuIcon size={18} aria-hidden="true" />
    </button>
  )
  const phoneHeader =
    options.phoneHeader === 'title' ? (
      <>
        {/* Top: the title row is the app bar too (Search, Add, menu as plain icons). Bottom: the title stands alone
            and a bottom bar carries the destinations. */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openSheet('category')}
            aria-label={`Category: ${shelfName}`}
            className={cn(
              '-ml-1.5 mr-auto flex min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-150 hover:bg-hover',
            )}
          >
            <span className="t-title truncate">{shelfName}</span>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          </button>
          {options.nav === 'top' && (
            <>
              <button type="button" aria-label="Search" className={quietIcon}>
                <Search size={18} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Add" className={cn(quietIcon, 'text-primary hover:text-primary')}>
                <Plus size={20} aria-hidden="true" />
              </button>
              {menuButton}
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {statusButton}
          {filterButton}
        </div>
      </>
    ) : (
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          aria-label="Category"
          onClick={() => openSheet('category')}
          className={cn(control, 'min-w-0 justify-center')}
        >
          <span className="truncate">{shelfName}</span>
          <ChevronDown size={13} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </button>
        {statusButton}
        {filterButton}
      </div>
    )
  // Slides up in 150 ms and down in 100 ms; the backdrop fades with it. Reduced motion: a fade only.
  const phoneSheet = sheet && (
    <>
      <div
        className={cn(
          'absolute inset-0 z-10 bg-background/60 transition-opacity',
          sheetOpen ? 'opacity-100 duration-150 ease-out' : 'opacity-0 duration-100 ease-in',
        )}
        onClick={closeSheet}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label={sheet === 'category' ? 'Category' : sheet === 'status' ? 'Status' : 'Sort and filter'}
        className={cn(
          'absolute inset-x-0 bottom-0 z-20 flex max-h-[85%] flex-col gap-4 overflow-y-auto rounded-t-xl border-t border-border bg-card p-4 shadow-lg transition-[translate,opacity] motion-reduce:translate-y-0',
          sheetOpen
            ? 'translate-y-0 opacity-100 duration-150 ease-out'
            : 'translate-y-full duration-100 ease-in motion-reduce:opacity-0',
        )}
      >
        <span aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-border" />
        {sheet === 'category' ? categorySection : sheet === 'status' ? statusSection : filterSections}
      </div>
    </>
  )

  const sortMenu = (
    <Menu
      icon={<ArrowUpDown size={14} aria-hidden="true" />}
      label={SORT_LABEL[currentSort]}
      value={sort}
      onChange={setSort}
      options={sortsFor(status).map((key) => [key, SORT_LABEL[key]] as const)}
    />
  )

  return (
    <div className="relative flex h-[52rem] flex-col">
      <header className="flex flex-col gap-3 border-b border-border px-4 pt-4 pb-3 @xl:hidden">{phoneHeader}</header>
      <header className="hidden flex-col gap-3 border-b border-border px-4 pt-4 @xl:flex @3xl:px-5">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="t-title">{shelf === 'all' ? 'All' : getCategoryLabel(shelf)}</h2>
          {genre !== 'any' && withGenres < inStatus.length && (
            <p className="t-label">
              {withGenres} of {inStatus.length} have genres
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <StatusTabs shelf={shelf} value={status} count={cards ? filtered.length : undefined} onChange={pickStatus} />
          <div className="flex flex-wrap items-center gap-2 pb-1.5">
            {filters}
            {sortMenu}
          </div>
        </div>
      </header>
      {phoneSheet}
      {options.nav === 'bottom' && <BottomBar hidden={barHidden} />}
      <div
        onScroll={onScroll}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]',
          options.nav === 'bottom' && 'pb-16 @xl:pb-0',
        )}
      >
        {cards === undefined ? (
          <p className="t-body p-5 text-muted-foreground">Loading the shelf</p>
        ) : filtered.length === 0 ? (
          <div className="t-body flex flex-col items-start gap-2 p-5 text-muted-foreground">
            <p>
              {again && genre !== 'any'
                ? `Nothing in ${genre} you’d revisit.`
                : again
                  ? 'Nothing marked as one to revisit.'
                  : `Nothing in ${genre} here.`}
            </p>
            <button type="button" onClick={clear} className={control}>
              Clear filters
            </button>
          </div>
        ) : (
          <div
            className="grid gap-x-3.5 gap-y-5 p-3 @3xl:p-5"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(8.75rem, 1fr))' }}
          >
            {visible.map((card) => (
              <GalleryCardVariant
                key={card.id}
                card={card}
                filtered={status !== 'all'}
                options={CARD}
                yearLine={shelf === 'all' ? <AllYearLine card={card} /> : undefined}
              />
            ))}
          </div>
        )}
        {visible.length < filtered.length ? (
          <div ref={end} className="t-label p-5 text-center">
            Loading more
          </div>
        ) : (
          filtered.length > 0 && (
            <p className="t-label p-5 text-center">
              {filtered.length} {filtered.length === 1 ? 'title' : 'titles'}
            </p>
          )
        )}
      </div>
    </div>
  )
}
