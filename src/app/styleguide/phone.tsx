import { BarChart2, LibraryBig, Plus, Search, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'

/* The phone bottom bar for the item page prototype (decided in D4), drawn inside the framed phone. */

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
