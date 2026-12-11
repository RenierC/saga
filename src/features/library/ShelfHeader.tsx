import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpDown, Check, LibraryBig, Repeat2, SlidersHorizontal, Tag } from 'lucide-react'
import { Drawer } from '@/components/saga/Drawer'
import { Chip, ChipRow, chipClass, controlSelected } from '@/components/saga/Chip'
import { Picker, PickerButton, PickerRows, pickerControl, sheetRow } from '@/components/saga/Picker'
import { ScratchLabel } from '@/components/saga/ScratchLabel'
import { StatusTabs } from '@/components/saga/StatusTabs'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { categoryOf, getShelfLabel, type Shelf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { revisitLabel, SORT_LABEL, sortsFor, type Sort } from '@/lib/shelfParams'
import { STATUSES, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useFacets, useShelf } from './useShelf'

const GENRES_ON_PHONE = 12

/** The shelf's view as the header sees it, and the one way to change it: the view lives in the URL, anything left at
 * its default stays out, and a new status starts fresh. */
function useShelfView(shelf: Shelf) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { params } = useShelf(shelf)
  const facets = useFacets(shelf)
  const update = (change: {
    status?: Status | undefined
    sort?: Sort
    genre?: string | undefined
    revisit?: boolean
  }) => {
    const next = new URLSearchParams(searchParams)
    next.delete('again') // the revisit filter's old name, read by `parseShelfParams`; any change writes `revisit`
    if ('status' in change) {
      for (const key of ['sort', 'genre', 'revisit']) next.delete(key)
      if (change.status) next.set('status', change.status)
      else next.delete('status')
    }
    if (change.sort) {
      if (change.sort === sortsFor(shelf, params.status)[0]) next.delete('sort')
      else next.set('sort', change.sort)
    }
    if ('genre' in change) {
      if (change.genre) next.set('genre', change.genre)
      else next.delete('genre')
    }
    if ('revisit' in change) {
      if (change.revisit) next.set('revisit', '1')
      else next.delete('revisit')
    }
    setSearchParams(next, { replace: true })
  }
  const word = (value: Status | 'all') => (value === 'all' ? 'All' : statusWord(value, shelf))
  const statusOptions = [
    { value: 'all' as const, label: 'All', count: facets?.total },
    ...STATUSES.map((value) => ({ value, label: word(value), count: facets?.byStatus[value] ?? 0 })),
  ]
  const genreNote =
    params.genre && facets && facets.withGenres < facets.inStatus ? (
      <p className="t-label">
        {facets.withGenres} of {facets.inStatus} have genres
      </p>
    ) : null
  return {
    ...params,
    facets,
    update,
    word,
    statusOptions,
    genreNote,
    pickStatus: (next: Status | 'all') => update({ status: next === 'all' ? undefined : next }),
  }
}

/** The desktop shelf header: the title, status tabs (the count on the selected one), and genre, revisit and sort
 * beside them. Categories live in the sidebar. */
export function ShelfHeader({ shelf }: { shelf: Shelf }) {
  const { status, sort, genre, revisit, facets, update, genreNote, pickStatus } = useShelfView(shelf)
  return (
    <header className="hidden flex-col gap-3 border-b border-border px-5 pt-4 md:flex">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="t-title">{getShelfLabel(shelf)}</h1>
        {genreNote}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <StatusTabs category={shelf} value={status ?? 'all'} count={facets?.count} onChange={pickStatus} />
        <div className="flex flex-wrap items-center gap-2 pb-1.5">
          <Picker
            label="Genre"
            trigger={
              <PickerButton
                label="Genre"
                value={genre ?? 'Any genre'}
                icon={<Tag size={14} aria-hidden="true" />}
                active={genre !== undefined}
              >
                {genre ?? 'Genre'}
              </PickerButton>
            }
            value={genre ?? 'any'}
            onChange={(next) => update({ genre: next === 'any' ? undefined : next })}
            options={[
              { value: 'any', label: 'Any genre' },
              ...(facets?.genres ?? []).map(([name, n]) => ({ value: name, label: name, count: n })),
            ]}
          />
          {status === 'completed' && (
            <button
              type="button"
              aria-pressed={revisit}
              onClick={() => update({ revisit: !revisit })}
              className={cn(pickerControl, revisit && controlSelected)}
            >
              {revisit ? <Check size={14} aria-hidden="true" /> : <Repeat2 size={14} aria-hidden="true" />}
              {revisitLabel(shelf)}
            </button>
          )}
          <Picker
            label="Sort"
            trigger={
              <PickerButton label="Sort" value={SORT_LABEL[sort]} icon={<ArrowUpDown size={14} aria-hidden="true" />} />
            }
            value={sort}
            onChange={(next: Sort) => update({ sort: next })}
            options={sortsFor(shelf, status).map((value) => ({ value, label: SORT_LABEL[value] }))}
          />
        </div>
      </div>
    </header>
  )
}

/** The phone shelf header, inside the shelf's scroll box: the title with a compact Status (its count) and a Sort &
 * filter icon, then the categories as one row of chips. The title row scrolls away; the chip row pins. */
export function ShelfHeaderPhone({ shelf }: { shelf: Shelf }) {
  const { status, sort, genre, revisit, facets, update, word, statusOptions, genreNote, pickStatus } =
    useShelfView(shelf)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const { visibleCategories } = useCategoryPreferences()
  const chips = useRef<HTMLDivElement>(null)
  const count = facets?.count
  const activeFilters = (genre ? 1 : 0) + (revisit ? 1 : 0)

  // The row starts at its left edge; bring a category that sits past the fade into view.
  useLayoutEffect(() => {
    const row = chips.current
    const chip = row?.querySelector<HTMLElement>('[aria-current="page"]')
    if (row && chip && chip.offsetLeft + chip.offsetWidth > row.clientWidth - 32) row.scrollLeft = chip.offsetLeft - 16
  }, [shelf])

  return (
    // `contents`, so the chip row sticks inside the whole scroll box rather than inside this wrapper.
    <div className="contents md:hidden">
      <div className="flex items-center gap-2 px-4 pt-4">
        <h1 className="t-title min-w-0 flex-1 truncate">{getShelfLabel(shelf)}</h1>
        <ScratchLabel />
        <Picker
          label="Status"
          trigger={
            <PickerButton
              label="Status"
              value={status ? word(status) : 'All'}
              active={status !== undefined}
              className="max-w-40 shrink-0"
            >
              <span className="truncate">{status ? word(status) : 'All'}</span>
              {count !== undefined && <span className="t-value text-muted-foreground">{count}</span>}
            </PickerButton>
          }
          value={status ?? 'all'}
          onChange={pickStatus}
          options={statusOptions}
        />
        <button
          type="button"
          aria-label={activeFilters > 0 ? `Sort and filter, ${activeFilters} on` : 'Sort and filter'}
          onClick={() => setFiltersOpen(true)}
          className={cn(pickerControl, 'shrink-0 justify-center', activeFilters > 0 && controlSelected)}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          {activeFilters > 0 && <span className="t-value">{activeFilters}</span>}
        </button>
      </div>
      <nav aria-label="Categories" className="sticky top-0 z-10 border-b border-border bg-background">
        <ChipRow ref={chips} className="px-4 pt-3 pb-3">
          {(['all', ...visibleCategories] satisfies Shelf[]).map((key) => {
            const Icon = key === 'all' ? LibraryBig : categoryOf(key).icon
            return (
              <Link
                key={key}
                to={`/${key}`}
                aria-current={key === shelf ? 'page' : undefined}
                className={chipClass(key === shelf)}
              >
                <Icon size={14} aria-hidden="true" />
                {getShelfLabel(key)}
              </Link>
            )
          })}
        </ChipRow>
      </nav>
      <Drawer
        open={filtersOpen}
        title="Sort & filter"
        onClose={() => setFiltersOpen(false)}
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => update({ genre: undefined, revisit: false })}
              disabled={activeFilters === 0}
            >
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
          <PickerRows
            value={sort}
            options={sortsFor(shelf, status).map((value) => ({ value, label: SORT_LABEL[value] }))}
            onChange={(next) => update({ sort: next })}
          />
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="t-label px-3">Genre</h3>
          <ChipRow role="group" aria-label="Genre" className="-mx-5 px-5">
            <Chip selected={genre === undefined} onClick={() => update({ genre: undefined })}>
              Any
            </Chip>
            {(facets?.genres ?? []).slice(0, GENRES_ON_PHONE).map(([name, n]) => (
              <Chip key={name} selected={genre === name} onClick={() => update({ genre: name })}>
                {name} <span className="t-value text-muted-foreground">{n}</span>
              </Chip>
            ))}
          </ChipRow>
          {genreNote && <div className="px-3">{genreNote}</div>}
        </section>
        {status === 'completed' && (
          // The whole row toggles: the label wraps the switch.
          <label className={cn(sheetRow(false), 'cursor-pointer text-foreground')}>
            {revisitLabel(shelf)}
            <Switch checked={revisit} onCheckedChange={(checked) => update({ revisit: checked })} />
          </label>
        )}
      </Drawer>
    </div>
  )
}
