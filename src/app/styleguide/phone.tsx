import { useRef, useState, type ReactNode } from 'react'
import { BarChart2, LibraryBig, Plus, Search, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'

/* Shared by the shelf and the item page prototypes: the bottom sheet and the bottom bar (decided in D4). */

/** A bottom sheet's state. It stays mounted while it slides away: `kind` is what it shows, `open` drives the motion. */
export function useSheet<K extends string>() {
  const [kind, setKind] = useState<K | null>(null)
  const [open, setOpen] = useState(false)
  // A sheet opened while the last one is still sliding away must not be unmounted by that one's timer.
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  return {
    kind,
    open,
    show: (next: K) => {
      clearTimeout(closing.current)
      setKind(next)
      requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)))
    },
    hide: () => {
      setOpen(false)
      closing.current = setTimeout(() => setKind(null), 100)
    },
  }
}

/** The bottom sheet (phones): slides up in 150 ms and down in 100 ms, the backdrop fading with it; reduced motion
 * fades only. Positioned in the nearest `relative` frame (the build uses the shared Drawer). */
export function Sheet({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean
  label: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <>
      <div
        className={cn(
          'absolute inset-0 z-10 bg-background/60 transition-opacity',
          open ? 'opacity-100 duration-fast ease-out' : 'opacity-0 duration-exit ease-in',
        )}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label={label}
        className={cn(
          'absolute inset-x-0 bottom-0 z-20 flex max-h-[85%] flex-col gap-4 overflow-y-auto rounded-t-xl border-t border-border bg-card p-4 shadow-lg transition-[translate,opacity] motion-reduce:translate-y-0',
          open
            ? 'translate-y-0 opacity-100 duration-fast ease-out'
            : 'translate-y-full duration-exit ease-in motion-reduce:opacity-0',
        )}
      >
        <span aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-border" />
        {children}
      </div>
    </>
  )
}

/** Phones: Shelf, Search, Add (centred, the one accented item), Activity, Settings. Icons over short labels, 56 px
 * tall, hidden while scrolling down. Replaces the floating button and the menu. */
export function BottomBar({ hidden, current }: { hidden: boolean; current: 'Shelf' | null }) {
  const items = [
    ['Shelf', LibraryBig],
    ['Search', Search],
    ['Add', Plus],
    ['Activity', BarChart2],
    ['Settings', Settings],
  ] as const
  return (
    <nav
      aria-label="Main"
      className={cn(
        'absolute inset-x-0 bottom-0 z-[5] grid h-14 grid-cols-5 border-t border-border bg-sidebar transition-[translate] duration-fast ease-out motion-reduce:transition-none @xl:hidden',
        hidden && 'translate-y-full',
      )}
    >
      {items.map(([label, Icon]) =>
        label === 'Add' ? (
          <button key={label} type="button" aria-label="Add" className="grid place-items-center">
            <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground transition-colors duration-fast hover:bg-primary/85">
              <Icon size={20} aria-hidden="true" />
            </span>
          </button>
        ) : (
          <button
            key={label}
            type="button"
            aria-current={label === current ? 'page' : undefined}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 t-micro transition-colors duration-fast',
              label === current ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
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
