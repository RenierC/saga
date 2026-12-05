import { useRef, useState } from 'react'
import { ArrowUpRight, Ellipsis } from 'lucide-react'
import { CoverImage } from '@/components/saga/CoverImage'
import { Lightbox } from '@/components/saga/Lightbox'
import { StatusPicker } from '@/components/saga/StatusPicker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { itemFacts, type ItemDoc } from '@/features/item/facts'
import { categoryOf, PROVIDER_LABELS } from '@/lib/categories'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  CountValue,
  Field,
  HistoryList,
  NoteEditor,
  PlatformValue,
  PlaytimeValue,
  RatingValue,
  RevisitValue,
  revisitLabel,
  SAMPLE_PLATFORMS,
  useItemDates,
  usePersonal,
} from './parts'
import { EpisodeTracker } from '@/features/item/progress/EpisodeTracker'

export type ItemOptions = {
  trackerData: 'real' | 'none'
  /** Stand-in for a provider's platform list, since the scratch games were imported without one. */
  gamePlatforms: 'stored' | 'sample'
}

/** The cover at its own shape (decided: portrait box art for most, wide art for some old games); a click opens it
 * full size. Without a cover it's a portrait tile with the category icon. */
export function Cover({ item, className }: { item: ItemDoc; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={ref}
        type="button"
        disabled={!item.coverUrl}
        onClick={() => setOpen(true)}
        aria-label={`View full-size cover for ${item.title}`}
        className={cn(
          'sg-cover-hover relative block cursor-zoom-in overflow-hidden rounded-cover bg-surface disabled:cursor-default',
          !item.coverUrl && 'aspect-[2/3]',
          className,
        )}
      >
        <CoverImage src={item.coverUrl} alt="" category={item.category} className="static block h-auto w-full" />
      </button>
      <Lightbox src={item.coverUrl} alt={item.title} open={open} onClose={() => setOpen(false)} returnFocusRef={ref} />
    </>
  )
}

/** A synopsis clamped to a few lines, with More / Less. */
export function Synopsis({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="sg-synopsis" className="space-y-2">
      <h2 id="sg-synopsis" className="t-section">
        Synopsis
      </h2>
      <p className={cn('t-body max-w-[66ch] whitespace-pre-line text-muted-foreground', !open && 'line-clamp-3')}>
        {text}
      </p>
      {text.length > 200 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setOpen((value) => !value)}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </section>
  )
}

/** Facts under the title (decided): label over value, each as wide as its value, the label only quieter. */
export function Facts({ facts }: { facts: ReturnType<typeof itemFacts> }) {
  if (facts.length === 0) return null
  return (
    <dl className="t-body flex flex-wrap gap-x-8 gap-y-3">
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The rare actions on an item (decided) behind one outlined ⋯ button by the title. Prototype: they do nothing. */
export function ItemMenu() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="More actions"
          className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-surface text-foreground transition-colors duration-fast ease-out hover:border-selected-border hover:bg-hover data-[state=open]:border-selected-border data-[state=open]:bg-selected"
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-48 p-1.5">
        {['Edit details', 'Change cover', 'Delete'].map((label) => (
          <button
            key={label}
            type="button"
            className={cn(
              't-body block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-hover',
              label === 'Delete' && 'text-destructive',
            )}
          >
            {label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/** The item page on desktop (decided, D-5 shape B): a reading column (title, synopsis, note, History) with a rail on the right (cover, your state).
 * On a phone the rail becomes the same controls above the note. Grain on the canvas only. */
export function ItemPageDesktop({ item, options }: { item: ItemDoc; options: ItemOptions }) {
  const personal = usePersonal(item._id)
  const { started, finished, rows } = useItemDates(item._id)
  const copy = categoryOf(item.category).completion
  const episodic = item.category === 'series' || item.category === 'anime'
  const providerLabel = item.source ? (PROVIDER_LABELS[item.source.provider] ?? item.source.provider) : null
  // Editable values first, then the derived dates (plain text: they aren't controls).
  const state = (
    <>
      <Field label="Status">
        <StatusPicker
          value={item.status}
          category={item.category}
          onSelect={(value) => void personal({ field: 'status', value })}
        />
      </Field>
      <Field label="Rating">
        <RatingValue item={item} />
      </Field>
      <Field label={revisitLabel(item.category)}>
        <RevisitValue item={item} />
      </Field>
      {item.category === 'games' && (
        <>
          <Field label="Platform">
            <PlatformValue
              item={item}
              gamePlatforms={
                options.gamePlatforms === 'sample' ? SAMPLE_PLATFORMS : (item.details as { platform?: string }).platform
              }
            />
          </Field>
          <Field label="Playtime">
            <PlaytimeValue item={item} />
          </Field>
        </>
      )}
      <Field label={copy.done}>
        <CountValue item={item} />
      </Field>
      {started && (
        <Field label="Started">
          <span className="t-value text-muted-foreground">{shortDate(started)}</span>
        </Field>
      )}
      {finished && (
        <Field label={`Last ${copy.done.toLowerCase()}`}>
          <span className="t-value text-muted-foreground">{shortDate(finished)}</span>
        </Field>
      )}
    </>
  )
  const source = item.source?.url && (
    <a
      href={item.source.url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline"
    >
      {providerLabel}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  )
  return (
    <div className="grain min-h-full px-4 py-6 @3xl:px-8 @3xl:py-8">
      <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_17rem]">
        <main className="min-w-0 space-y-8">
          <header className="space-y-4">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
              <Cover item={item} className="w-16 shrink-0 self-start @4xl:hidden" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h1 className="t-display">{item.title}</h1>
                </div>
                <p className="t-value mt-1 text-muted-foreground">
                  {[item.year, categoryOf(item.category).label].filter(Boolean).join(' · ')}
                  {source && <> · {source}</>}
                </p>
              </div>
              <ItemMenu />
            </div>
            <Facts facts={itemFacts(item)} />
            {item.description && <Synopsis text={item.description} />}
          </header>
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 @4xl:hidden">{state}</dl>
          {episodic && (
            <EpisodeTracker
              key={`tracker-${item._id}`}
              item={
                options.trackerData === 'none'
                  ? ({ ...item, source: null, details: { category: item.category } } as ItemDoc)
                  : item
              }
            />
          )}
          <NoteEditor key={`note-${item._id}`} note={item.note} />
          {rows.length > 0 && <HistoryList rows={rows} category={item.category} />}
        </main>
        <aside className="hidden min-w-0 space-y-6 @4xl:block" aria-label="Your state">
          <Cover item={item} className="w-full" />
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">{state}</dl>
        </aside>
      </div>
    </div>
  )
}
