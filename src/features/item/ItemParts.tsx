import './item.css'
import { useRef, useState } from 'react'
import { ArrowUpRight, Ellipsis } from 'lucide-react'
import { controlHover, controlOpen } from '@/components/saga/Chip'
import { CoverImage } from '@/components/saga/CoverImage'
import { Lightbox } from '@/components/saga/Lightbox'
import { Picker } from '@/components/saga/Picker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { PROVIDER_LABELS } from '@/lib/categories'
import { cn } from '@/lib/utils'
import { itemFacts, type ItemDoc } from './facts'

/** The cover at its own shape (portrait box art for most, wide art for some old games); a click opens it full size.
 * Without a cover it's a portrait tile with the category icon. */
export function Cover({ item, className }: { item: ItemDoc; className?: string }) {
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)
  const ref = useRef<HTMLButtonElement>(null)
  const url = item.coverUrl !== null && broken !== item.coverUrl ? item.coverUrl : null
  return (
    <>
      <button
        ref={ref}
        type="button"
        disabled={!url}
        onClick={() => setOpen(true)}
        aria-label={url ? `View full-size cover for ${item.title}` : 'No cover artwork available'}
        className={cn(
          'cover-hover relative block cursor-zoom-in overflow-hidden rounded-cover bg-surface disabled:cursor-default',
          !url && 'aspect-[2/3]',
          className,
        )}
      >
        {url ? (
          <img src={url} alt="" onError={() => setBroken(url)} className="block h-auto w-full" />
        ) : (
          <CoverImage src={null} alt="" title={item.title} category={item.category} />
        )}
      </button>
      <Lightbox src={url} alt={item.title} open={open} onClose={() => setOpen(false)} returnFocusRef={ref} />
    </>
  )
}

/** A synopsis clamped to a few lines, with More / Less. */
export function Synopsis({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="item-synopsis" className="space-y-2">
      <h2 id="item-synopsis" className="t-section">
        Synopsis
      </h2>
      <p className={cn('t-body whitespace-pre-line text-muted-foreground', !open && 'line-clamp-3')}>{text}</p>
      {text.length > 200 && (
        <button type="button" className="t-label hover:text-foreground" onClick={() => setOpen((value) => !value)}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </section>
  )
}

/** Facts under the title: label over value, each as wide as its value, the label only quieter. */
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

/** The year line: `2016 · Movies · IMDb ↗`. The source is provenance, so it sits here and not among the facts. */
export function MetaLine({ item, label }: { item: ItemDoc; label: string }) {
  const provider = item.source ? (PROVIDER_LABELS[item.source.provider] ?? item.source.provider) : null
  return (
    <p className="t-value mt-1 text-muted-foreground">
      {[item.year, label].filter(Boolean).join(' · ')}
      {item.source?.url && provider && (
        <>
          {' · '}
          <a
            href={item.source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline"
          >
            {provider}
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </>
      )}
    </p>
  )
}

/** Where Back goes: the shelf the item was opened from, with the filters it had. */
export type BackLink = { to: string; label: string }

/** `find` (link to a provider result) is only for a linked item: an unlinked one finds through `refresh`. */
export type ItemActions = {
  /** Log a start or a finish on a past date (`PastDateDrawer`). */
  logDate: () => void
  edit: () => void
  changeCover: () => void
  refresh: () => void
  find: (() => void) | null
  remove: () => void
}

/** The rare actions on an item behind one outlined ⋯ button by the title: a menu on desktop, a bottom sheet on phones,
 * with Delete set apart at the end. */
export function ItemMenu({ actions }: { actions: ItemActions }) {
  const entries = [
    { value: 'edit', label: 'Edit details', run: actions.edit },
    { value: 'cover', label: 'Change cover', run: actions.changeCover },
    { value: 'refresh', label: 'Refresh details', run: actions.refresh },
    ...(actions.find ? [{ value: 'find', label: 'Find on a provider', run: actions.find }] : []),
    { value: 'delete', label: 'Delete', run: actions.remove, tone: 'text-destructive', apart: true },
  ]
  return (
    <Picker
      label="More actions"
      options={entries}
      onChange={(action) => entries.find((entry) => entry.value === action)?.run()}
      trigger={
        <button
          type="button"
          aria-label="More actions"
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-md border border-border bg-surface text-foreground transition-colors duration-fast ease-out max-md:size-touch',
            controlHover,
            controlOpen,
          )}
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      }
    />
  )
}

/** Asks before removing an item and its history. */
export function ConfirmRemove({
  title,
  busy,
  onConfirm,
  onClose,
}: {
  title: string
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl">
        <DialogTitle className="t-section pr-8 break-words">Delete {title}</DialogTitle>
        <DialogDescription className="t-body text-muted-foreground">
          This removes the item and its history. It can’t be undone.
        </DialogDescription>
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Keep
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
