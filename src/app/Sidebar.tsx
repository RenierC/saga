import { Link } from 'react-router-dom'
import {
  BarChart2,
  LibraryBig,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Kbd, ShortcutTooltip, platformModifier } from '@/components/saga/ShortcutTooltip'
import { categoryOf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { cn } from '@/lib/utils'
import { ScratchLabel } from '@/components/saga/ScratchLabel'

interface SidebarProps {
  collapsed: boolean
  counts: Record<string, number | undefined>
  pathname: string
  onToggle: () => void
  onSearch: (element: HTMLButtonElement, query?: string) => void
  onAdd: (element: HTMLButtonElement) => void
}

/** The quiet sidebar (desktop): category rows with one active signal (a bar), Search as a field with a filled Add
 * beside it, Activity and Settings at the bottom. The toggle in its top row collapses it to a rail, where it stays
 * at the top above Search. */
export function Sidebar({ collapsed, counts, pathname, onToggle, onSearch, onAdd }: SidebarProps) {
  const { categoryOrder, isVisible } = useCategoryPreferences()
  const visible = categoryOrder.filter(isVisible)
  const total = visible.every((key) => counts[key] !== undefined)
    ? visible.reduce((sum, key) => sum + (counts[key] ?? 0), 0)
    : undefined
  const row = (href: string, label: string, Icon: LucideIcon, active: boolean, count?: number) => (
    <Link
      key={href}
      to={href}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        't-body relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-foreground/70 transition-colors duration-fast hover:bg-hover hover:text-foreground',
        active &&
          'bg-hover text-foreground before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-foreground',
        collapsed && 'w-8 justify-center px-0',
      )}
    >
      <Icon size={16} aria-hidden="true" />
      {!collapsed && <span>{label}</span>}
      {!collapsed && count !== undefined && <span className="t-value ml-auto text-muted-foreground">{count}</span>}
    </Link>
  )
  const searchLabel = 'Search your library'
  const searchShortcut = (
    <>
      <Kbd>/</Kbd>
      <span>or</span>
      <Kbd>{platformModifier()}</Kbd>
      <span>+</span>
      <Kbd>K</Kbd>
    </>
  )
  const add = (
    <ShortcutTooltip label="Quick add" shortcut={<Kbd>+</Kbd>}>
      <Button size="icon-sm" aria-label="Quick add" onClick={(event) => onAdd(event.currentTarget)}>
        <Plus aria-hidden="true" />
      </Button>
    </ShortcutTooltip>
  )
  return (
    <aside
      id="sidebar"
      className={cn(
        'relative z-10 hidden shrink-0 flex-col gap-2 border-r border-border bg-sidebar p-3 transition-[width] duration-base ease-out motion-reduce:transition-none md:flex',
        collapsed ? 'w-14 items-center' : 'w-56',
      )}
    >
      <div className={cn('mb-3', collapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-3')}>
        <div className={cn('flex items-center', collapsed ? 'flex-col' : 'justify-between')}>
          {!collapsed && (
            <div className="flex items-baseline gap-2">
              <Link to="/" className="t-title block pl-1 text-foreground">
                saga
              </Link>
              <ScratchLabel />
            </div>
          )}
          <ShortcutTooltip label="Sidebar" shortcut={<Kbd>[</Kbd>}>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Sidebar"
              aria-expanded={!collapsed}
              aria-controls="sidebar"
              onClick={onToggle}
            >
              {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </Button>
          </ShortcutTooltip>
        </div>
        <div className={cn('flex gap-1.5', collapsed ? 'flex-col items-center' : 'items-center')}>
          <ShortcutTooltip label={searchLabel} shortcut={searchShortcut}>
            <Button
              variant="secondary"
              data-palette-trigger
              aria-label={searchLabel}
              aria-haspopup="dialog"
              className={cn(
                'font-normal text-muted-foreground',
                collapsed ? 'size-8 px-0' : 'h-8 min-w-0 flex-1 justify-start px-2.5',
              )}
              onClick={(event) => onSearch(event.currentTarget)}
              // Search looks like a field, so typing into it works like one: the first letter opens the palette.
              onKeyDown={(event) => {
                const letter = event.key
                if (letter.length !== 1 || /[\s/+[]/.test(letter) || event.ctrlKey || event.metaKey || event.altKey)
                  return
                event.preventDefault()
                onSearch(event.currentTarget, letter)
              }}
            >
              <Search size={15} aria-hidden="true" />
              {!collapsed && (
                <>
                  <span className="mr-auto">Search</span>
                  <kbd className="t-micro rounded-sm border border-border px-1">/</kbd>
                </>
              )}
            </Button>
          </ShortcutTooltip>
          {add}
        </div>
      </div>
      <nav aria-label="Categories" className="flex flex-col gap-1">
        {row('/all', 'All', LibraryBig, pathname.startsWith('/all'), total)}
        {visible
          .map(categoryOf)
          .map((cat) => row(`/${cat.key}`, cat.label, cat.icon, pathname.startsWith(`/${cat.key}`), counts[cat.key]))}
      </nav>
      <nav aria-label="Utilities" className="mt-auto flex flex-col gap-1">
        {row('/activity', 'Activity', BarChart2, pathname === '/activity')}
        {row('/settings', 'Settings', Settings, pathname.startsWith('/settings'))}
      </nav>
    </aside>
  )
}
