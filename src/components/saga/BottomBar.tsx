import { useEffect, useRef, useState, type UIEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BarChart2, LibraryBig, Plus, Search, Settings, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Where you are: a page, or the palette's mode while it's open. */
export type BottomBarPage = 'shelf' | 'activity' | 'settings' | 'search' | 'add'

const item = 'flex flex-col items-center justify-center gap-0.5 t-micro transition-colors duration-fast'

/** The icon's slot. On the current page it fills with `selected`, a pill that marks the place without the accent. */
function Indicator({ on, Icon }: { on: boolean; Icon: LucideIcon }) {
  return (
    <span
      className={cn(
        'grid h-7 w-14 place-items-center rounded-full transition-colors duration-fast',
        on && 'bg-selected',
      )}
    >
      <Icon size={20} aria-hidden="true" />
    </span>
  )
}

/** Phones: Shelf, Search, Add (centred, the one accented item), Activity, Settings. Icons over short labels, 56 px
 * tall, hidden while you scroll down. The current page's icon sits in a pill and its label is in full foreground.
 * It replaces the menu button and the floating button. While the palette is open (`overPalette`) the bar sits above
 * its backdrop, Search or Add is the current one, and tapping the other switches the palette's mode. */
export function BottomBar({
  hidden,
  overPalette = false,
  current,
  shelfHref,
  onSearch,
  onAdd,
}: {
  hidden: boolean
  overPalette?: boolean
  current: BottomBarPage | null
  shelfHref: string
  onSearch: (element: HTMLButtonElement) => void
  onAdd: (element: HTMLButtonElement) => void
}) {
  const page = (key: BottomBarPage, label: string, href: string, Icon: LucideIcon) => (
    <Link
      to={href}
      aria-current={current === key ? 'page' : undefined}
      className={cn(item, current === key ? 'text-foreground' : 'text-foreground/70 hover:text-foreground')}
    >
      <Indicator on={current === key} Icon={Icon} />
      {label}
    </Link>
  )
  return (
    <nav
      aria-label="Main"
      className={cn(
        'fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] transition-[translate] duration-fast ease-out motion-reduce:transition-none md:hidden',
        hidden && 'translate-y-full',
        // The open palette's modal turns off pointer events outside it; the bar takes them back.
        overPalette && 'pointer-events-auto z-[60]',
      )}
    >
      {page('shelf', 'Shelf', shelfHref, LibraryBig)}
      <button
        type="button"
        data-palette-trigger
        aria-current={current === 'search' ? 'page' : undefined}
        className={cn(item, current === 'search' ? 'text-foreground' : 'text-foreground/70 hover:text-foreground')}
        onClick={(e) => onSearch(e.currentTarget)}
      >
        <Indicator on={current === 'search'} Icon={Search} />
        Search
      </button>
      <button
        type="button"
        data-palette-trigger
        aria-label="Add"
        aria-current={current === 'add' ? 'page' : undefined}
        className="grid place-items-center"
        onClick={(e) => onAdd(e.currentTarget)}
      >
        <span
          className={cn(
            'grid size-10 place-items-center rounded-full bg-primary text-primary-foreground transition-colors duration-fast hover:bg-primary/85',
            current === 'add' && 'outline-2 outline-offset-2 outline-primary',
          )}
        >
          <Plus size={20} aria-hidden="true" />
        </span>
      </button>
      {page('activity', 'Activity', '/activity', BarChart2)}
      {page('settings', 'Settings', '/settings', Settings)}
    </nav>
  )
}

/** Hides the bottom bar while you scroll down and shows it again on the first scroll up. Put `onScrollCapture` on
 * the column that holds the scrolling pages; scrolling inside sheets (portals) is ignored. */
export function useHideOnScroll() {
  const [hidden, setHidden] = useState(false)
  // The last position lives in a ref: scrolling re-renders only when `hidden` flips.
  const last = useRef(0)
  // A new page starts at the top with the bar showing.
  const { pathname } = useLocation()
  useEffect(() => {
    setHidden(false)
    last.current = 0
  }, [pathname])
  const onScrollCapture = (event: UIEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (!event.currentTarget.contains(target)) return
    const top = target.scrollTop
    if (Math.abs(top - last.current) < 8) return
    setHidden(top > last.current && top > 48)
    last.current = top
  }
  return { hidden, onScrollCapture }
}
