import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpDown, Check, ChevronDown, LibraryBig, Repeat2, SlidersHorizontal, Tag } from 'lucide-react'
import { Drawer, sheetRow } from '@/components/saga/Drawer'
import { Chip } from '@/components/saga/Chip'
import { Picker, pickerControl } from '@/components/saga/Picker'
import { StatusTabs } from '@/components/saga/StatusTabs'
import { Button } from '@/components/ui/button'
import { useFacets, useShelf } from '@/features/library/useShelf'
import { categoryOf, getShelfLabel, type CategoryKey, type Shelf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { againLabel, SORT_LABEL, sortsFor, type Sort } from '@/lib/galleryParams'
import { STATUSES, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { ScratchLabel } from './ScratchLabel'

const GENRES_ON_PHONE = 12

/** The shelf's header. Desktop: the title, status tabs (the count on the selected one), and genre, rewatch and sort
 * beside them. Phones: the shelf as the title (it opens the category sheet), then Status and Sort & filter buttons
 * that open sheets. The view lives in the URL. */
export function TopBar({ shelf, counts }: { shelf: Shelf; counts: Record<CategoryKey, number | undefined> }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [categoryOpen, setCategoryOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const { categoryOrder, isVisible } = useCategoryPreferences()
  const { params } = useShelf(shelf)
  const facets = useFacets(shelf)
  const { status, sort, genre, again } = params
  const label = getShelfLabel(shelf)
  const visible = categoryOrder.filter(isVisible)
  const total = visible.every((key) => counts[key] !== undefined)
    ? visible.reduce((sum, key) => sum + (counts[key] ?? 0), 0)
    : undefined

  // Change the view; anything left at its default stays out of the URL. A new status starts fresh.
  const update = (change: {
    status?: Status | undefined
    sort?: Sort
    genre?: string | undefined
    again?: boolean
  }) => {
    const next = new URLSearchParams(searchParams)
    if ('status' in change) {
      for (const key of ['sort', 'genre', 'again']) next.delete(key)
      if (change.status) next.set('status', change.status)
      else next.delete('status')
    }
    if (change.sort) {
      if (change.sort === sortsFor(shelf, status)[0]) next.delete('sort')
      else next.set('sort', change.sort)
    }
    if ('genre' in change) {
      if (change.genre) next.set('genre', change.genre)
      else next.delete('genre')
    }
    if ('again' in change) {
      if (change.again) next.set('again', '1')
      else next.delete('again')
    }
    setSearchParams(next, { replace: true })
  }

  const count = facets?.count
  const genres = facets?.genres ?? []
  const activeFilters = (genre ? 1 : 0) + (again ? 1 : 0)
  const tabWord = (value: Status | 'all') => (value === 'all' ? 'All' : statusWord(value, shelf))
  const statusOptions = [
    { value: 'all' as const, label: 'All', count: facets?.total },
    ...STATUSES.map((value) => ({ value, label: tabWord(value), count: facets?.byStatus[value] ?? 0 })),
  ]
  const pickStatus = (next: Status | 'all') => update({ status: next === 'all' ? undefined : next })
  const clear = () => update({ genre: undefined, again: false })

  const sortPicker = (
    <Picker
      icon={<ArrowUpDown size={14} aria-hidden="true" />}
      label="Sort"
      buttonLabel={SORT_LABEL[sort]}
      value={sort}
      onChange={(next: Sort) => update({ sort: next })}
      options={sortsFor(shelf, status).map((value) => ({ value, label: SORT_LABEL[value] }))}
    />
  )
  const genreNote =
    genre && facets && facets.withGenres < facets.inStatus ? (
      <p className="t-label">
        {facets.withGenres} of {facets.inStatus} have genres
      </p>
    ) : null

  return (
    <>
      <header className="hidden flex-col gap-3 border-b border-border px-5 pt-4 md:flex">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="t-title">{label}</h1>
          {genreNote}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <StatusTabs category={shelf} value={status ?? 'all'} count={count} onChange={pickStatus} />
          <div className="flex flex-wrap items-center gap-2 pb-1.5">
            <Picker
              icon={<Tag size={14} aria-hidden="true" />}
              label="Genre"
              buttonLabel={genre ?? 'Genre'}
              value={genre ?? 'any'}
              active={genre !== undefined}
              onChange={(next) => update({ genre: next === 'any' ? undefined : next })}
              options={[
                { value: 'any', label: 'Any genre' },
                ...genres.map(([name, n]) => ({ value: name, label: name, count: n })),
              ]}
            />
            {status === 'completed' && (
              <button
                type="button"
                aria-pressed={again}
                onClick={() => update({ again: !again })}
                className={cn(pickerControl, again && 'border-selected-border bg-selected')}
              >
                {again ? <Check size={14} aria-hidden="true" /> : <Repeat2 size={14} aria-hidden="true" />}
                {againLabel(shelf)}
              </button>
            )}
            {sortPicker}
          </div>
        </div>
      </header>
      <header className="flex flex-col gap-3 border-b border-border px-4 pt-4 pb-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={`Category: ${label}`}
            onClick={() => setCategoryOpen(true)}
            className="-ml-1.5 flex w-fit min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-fast hover:bg-hover"
          >
            <h1 className="t-title truncate">{label}</h1>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          </button>
          <ScratchLabel />
        </div>
        <div className="grid grid-cols-2 gap-2 [&>*]:justify-center">
          <Picker
            label="Status"
            buttonLabel={
              <>
                <span className="truncate">{status ? tabWord(status) : 'All statuses'}</span>
                {count !== undefined && <span className="t-value text-muted-foreground">{count}</span>}
              </>
            }
            value={status ?? 'all'}
            onChange={pickStatus}
            options={statusOptions}
          />
          <button
            type="button"
            aria-label="Sort and filter"
            onClick={() => setFiltersOpen(true)}
            className={cn(
              pickerControl,
              'min-w-0 justify-center',
              activeFilters > 0 && 'border-selected-border bg-selected',
            )}
          >
            <SlidersHorizontal size={14} aria-hidden="true" className="shrink-0" />
            <span className="truncate">Sort &amp; filter</span>
            {activeFilters > 0 && <span className="t-value">· {activeFilters}</span>}
          </button>
        </div>
      </header>
      <Drawer
        open={filtersOpen}
        title="Sort & filter"
        onClose={() => setFiltersOpen(false)}
        footer={
          <>
            <Button variant="quiet" onClick={clear} disabled={activeFilters === 0}>
              Clear filters
            </Button>
            <Button onClick={() => setFiltersOpen(false)}>
              {count === undefined ? 'Show titles' : `Show ${count} ${count === 1 ? 'title' : 'titles'}`}
            </Button>
          </>
        }
      >
        <section className="flex flex-col gap-1">
          <h3 className="t-label px-3">Sort</h3>
          {sortsFor(shelf, status).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => update({ sort: value })}
              className={sheetRow(value === sort)}
            >
              {SORT_LABEL[value]}
              {value === sort && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="t-label px-3">Genre</h3>
          <div className="flex flex-wrap gap-1.5 px-1">
            <Chip
              selected={genre === undefined}
              className="max-md:h-touch"
              onClick={() => update({ genre: undefined })}
            >
              Any
            </Chip>
            {genres.slice(0, GENRES_ON_PHONE).map(([name, n]) => (
              <Chip
                key={name}
                selected={genre === name}
                className="max-md:h-touch"
                onClick={() => update({ genre: name })}
              >
                {name} <span className="t-value text-muted-foreground">{n}</span>
              </Chip>
            ))}
          </div>
          {genreNote && <div className="px-3">{genreNote}</div>}
        </section>
        {status === 'completed' && (
          <button
            type="button"
            aria-pressed={again}
            onClick={() => update({ again: !again })}
            className={sheetRow(again)}
          >
            {againLabel(shelf)}
            {again && <Check size={15} aria-hidden="true" />}
          </button>
        )}
      </Drawer>
      <Drawer open={categoryOpen} title="Category" onClose={() => setCategoryOpen(false)}>
        <nav aria-label="Categories" className="flex flex-col gap-1">
          {(['all', ...visible] as Shelf[]).map((key) => {
            const Icon = key === 'all' ? LibraryBig : categoryOf(key).icon
            const n = key === 'all' ? total : counts[key]
            return (
              <Link
                key={key}
                to={`/${key}`}
                onClick={() => setCategoryOpen(false)}
                aria-current={key === shelf ? 'page' : undefined}
                className={sheetRow(key === shelf)}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={16} aria-hidden="true" />
                  {getShelfLabel(key)}
                </span>
                <span className="flex items-center gap-2">
                  <span className="t-value text-muted-foreground">{n}</span>
                  {key === shelf ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
                </span>
              </Link>
            )
          })}
        </nav>
      </Drawer>
    </>
  )
}
