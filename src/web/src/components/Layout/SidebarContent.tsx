import { Link, useLocation } from 'react-router-dom'
import { BarChart2, BookOpen, Clapperboard, Film, Gamepad2, PanelLeftClose, PanelLeftOpen, Settings, Sparkles, X, Search, Plus } from 'lucide-react'
import { PRIMARY_CATEGORIES, type CategoryKey } from '@/lib/categories'
import { useAllItems } from '@/lib/queryhooks'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { Kbd, ShortcutTooltip, platformModifier } from '@/components/ui/shortcut-tooltip'
import { useCategoryPreferences } from '@/lib/CategoryPreferences'

const icons = { anime: Sparkles, movies: Film, books: BookOpen, series: Clapperboard, games: Gamepad2 }

interface SidebarPresentationProps {
  variant: 'desktop' | 'mobile'
  collapsed?: boolean
  counts: Record<string, number | undefined>
  pathname: string
  onToggle: () => void
  onSearch?: (element: HTMLButtonElement) => void
  onAdd?: (element: HTMLButtonElement) => void
  searchLabel?: string
  showLaunchers?: boolean
}

export function SidebarPresentation({ variant, collapsed = false, counts, pathname, onToggle, onSearch, onAdd, searchLabel = 'Search your library', showLaunchers = true }: SidebarPresentationProps) {
  const { categoryOrder, isVisible } = useCategoryPreferences()
  const closeOnMobile = variant === 'mobile' ? onToggle : undefined
  const links = categoryOrder.filter(isVisible).map(key => PRIMARY_CATEGORIES.find(cat => cat.key === key)!).map(cat => ({ ...cat, Icon: icons[cat.key], href: `/${cat.key}`, count: counts[cat.key] }))
  const row = (href: string, label: string, Icon: typeof Film, active: boolean, count?: number) => (
    <Link key={href} to={href} onClick={closeOnMobile} className={`cmd-sidebar-link ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={collapsed ? label : undefined}>
      <span className="cat-icon"><Icon size={16} aria-hidden="true" /></span>
      <span className="sidebar-label">{label}</span>
      {count !== undefined && <span className="sidebar-count ml-auto tabular-nums">{count}</span>}
      {collapsed && <span className="cmd-rail-label" aria-hidden="true">{label}</span>}
    </Link>
  )
  return <>
    <div className="cmd-sidebar-header">
      {!collapsed && <Link to="/" className="cmd-sidebar-logo" onClick={closeOnMobile}>saga</Link>}
      <button type="button" className="cmd-sidebar-toggle" onClick={onToggle} aria-label={variant === 'mobile' ? 'Close sidebar' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={variant === 'mobile' ? 'Close sidebar' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {variant === 'mobile' ? <X size={16} /> : collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
      </button>
    </div>
    {variant === 'desktop' && showLaunchers && <div className="cmd-sidebar-launchers">
      <ShortcutTooltip label={searchLabel} shortcut={<><Kbd>/</Kbd><span>or</span><Kbd>{platformModifier()}</Kbd><span>+</span><Kbd>K</Kbd></>}>
        <button type="button" className="cmd-sidebar-launcher" aria-label={searchLabel} onClick={e => onSearch?.(e.currentTarget)}><Search size={16} aria-hidden="true" /><span className="sidebar-label">Search</span></button>
      </ShortcutTooltip>
      <ShortcutTooltip label="Quick add" shortcut={<Kbd>+</Kbd>}>
        <button type="button" className="cmd-sidebar-launcher cmd-sidebar-launcher-add" aria-label="Quick add" onClick={e => onAdd?.(e.currentTarget)}><Plus size={16} aria-hidden="true" /><span className="sr-only">Add title</span></button>
      </ShortcutTooltip>
    </div>}
    <nav className="cmd-sidebar-nav" aria-label="Categories">{links.map(cat => row(cat.href, cat.label, cat.Icon, pathname.startsWith(cat.href), cat.count))}</nav>
    <nav className="cmd-sidebar-utility-nav" aria-label="Utilities">
      {row('/activity', 'Activity', BarChart2, pathname === '/activity')}
      {row('/settings', 'Settings', Settings, pathname.startsWith('/settings'))}
    </nav>
  </>
}

export function SidebarContent(props: Omit<SidebarPresentationProps, 'counts' | 'pathname' | 'onSearch' | 'onAdd'> & { addCategory?: CategoryKey }) {
  const { data: items = [] } = useAllItems()
  const { openCmdK } = useCommandPalette()
  const { pathname } = useLocation()
  const counts = items.reduce<Record<string, number>>((result, item) => { result[item.category] = (result[item.category] ?? 0) + 1; return result }, Object.fromEntries(PRIMARY_CATEGORIES.map(category => [category.key, 0])))
  return <SidebarPresentation {...props} pathname={pathname} counts={counts}
    onSearch={element => openCmdK({ mode: 'default', returnFocusTo: element })}
    onAdd={element => openCmdK({ mode: 'add', addCategory: props.addCategory, returnFocusTo: element })} />
}
