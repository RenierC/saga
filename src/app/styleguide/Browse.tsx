import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePaginatedQuery } from 'convex/react'
import { ArrowUpDown, Check, ChevronDown, Repeat2, Tag } from 'lucide-react'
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
import { GalleryCardVariant, type Card, type GalleryOptions } from './Sections'

export type BrowseOptions = {
  filters: 'bar' | 'row'
}

type Shelf = CategoryKey | 'all'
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

/** G1, gallery browse: the decided card on a shelf with its browse controls. Live data from scratch. */
export function BrowseVariant({ shelf, options }: { shelf: Shelf; options: BrowseOptions }) {
  const cards = useShelf(shelf)
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [sort, setSort] = useState<Sort>('added')
  const [genre, setGenre] = useState<string>('any')
  const [again, setAgain] = useState(false)
  const [shown, setShown] = useState(48)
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
  const sortMenu = (
    <Menu
      icon={<ArrowUpDown size={14} aria-hidden="true" />}
      label={SORT_LABEL[sortsFor(status).includes(sort) ? sort : defaultSort(status)]}
      value={sort}
      onChange={setSort}
      options={sortsFor(status).map((key) => [key, SORT_LABEL[key]] as const)}
    />
  )

  return (
    <div className="flex h-[52rem] flex-col">
      <header className="flex flex-col gap-3 border-b border-border px-4 pt-4 @3xl:px-5">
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
          {options.filters === 'bar' && (
            <div className="flex flex-wrap items-center gap-2 pb-1.5">
              {filters}
              {sortMenu}
            </div>
          )}
        </div>
        {options.filters === 'row' && (
          <div className="-mt-1 flex flex-wrap items-center gap-2 pb-3">
            {filters}
            <span className="ml-auto">{sortMenu}</span>
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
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
