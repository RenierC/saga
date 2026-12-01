import { Link } from 'react-router-dom'
import { BarChart2, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, X, type LucideIcon } from 'lucide-react'
import { Kbd, ShortcutTooltip, platformModifier } from '@/components/saga/ShortcutTooltip'
import { categoryOf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'

interface SidebarProps {
  variant: 'desktop' | 'mobile'
  collapsed?: boolean
  counts: Record<string, number | undefined>
  pathname: string
  onToggle: () => void
  onSearch?: (element: HTMLButtonElement) => void
  onAdd?: (element: HTMLButtonElement) => void
}

const searchLabel = 'Search your library'

/** Category navigation plus Search/Add launchers; a rail when collapsed, a sheet on phones. */
export function Sidebar({ variant, collapsed = false, counts, pathname, onToggle, onSearch, onAdd }: SidebarProps) {
  const { categoryOrder, isVisible } = useCategoryPreferences()
  const closeOnMobile = variant === 'mobile' ? onToggle : undefined
  const links = categoryOrder
    .filter(isVisible)
    .map(categoryOf)
    .map((cat) => ({ ...cat, Icon: cat.icon, href: `/${cat.key}`, count: counts[cat.key] }))
  const row = (href: string, label: string, Icon: LucideIcon, active: boolean, count?: number) => (
    <Link
      key={href}
      to={href}
      onClick={closeOnMobile}
      className={`sidebar-link ${active ? 'active' : ''}`}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? label : undefined}
    >
      <span className="cat-icon">
        <Icon size={16} aria-hidden="true" />
      </span>
      <span className="sidebar-label">{label}</span>
      {count !== undefined && <span className="sidebar-count ml-auto tabular-nums">{count}</span>}
      {collapsed && (
        <span className="rail-label" aria-hidden="true">
          {label}
        </span>
      )}
    </Link>
  )
  return (
    <>
      <div className="sidebar-header">
        {!collapsed && (
          <Link to="/" className="sidebar-logo" onClick={closeOnMobile}>
            saga
          </Link>
        )}
        <button
          type="button"
          className="sidebar-toggle"
          onClick={onToggle}
          aria-label={variant === 'mobile' ? 'Close sidebar' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={variant === 'mobile' ? 'Close sidebar' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {variant === 'mobile' ? (
            <X size={16} />
          ) : collapsed ? (
            <PanelLeftOpen size={16} />
          ) : (
            <PanelLeftClose size={16} />
          )}
        </button>
      </div>
      {variant === 'desktop' && (
        <div className="sidebar-launchers">
          <ShortcutTooltip
            label={searchLabel}
            shortcut={
              <>
                <Kbd>/</Kbd>
                <span>or</span>
                <Kbd>{platformModifier()}</Kbd>
                <span>+</span>
                <Kbd>K</Kbd>
              </>
            }
          >
            <button
              type="button"
              data-palette-trigger
              className="sidebar-launcher"
              aria-label={searchLabel}
              onClick={(e) => onSearch?.(e.currentTarget)}
            >
              <Search size={16} aria-hidden="true" />
              <span className="sidebar-label">Search</span>
            </button>
          </ShortcutTooltip>
          <ShortcutTooltip label="Quick add" shortcut={<Kbd>+</Kbd>}>
            <button
              type="button"
              className="sidebar-launcher sidebar-launcher-add"
              aria-label="Quick add"
              onClick={(e) => onAdd?.(e.currentTarget)}
            >
              <Plus size={16} aria-hidden="true" />
              <span className="sr-only">Add title</span>
            </button>
          </ShortcutTooltip>
        </div>
      )}
      <nav className="sidebar-nav" aria-label="Categories">
        {links.map((cat) => row(cat.href, cat.label, cat.Icon, pathname.startsWith(cat.href), cat.count))}
      </nav>
      <nav className="sidebar-utility-nav" aria-label="Utilities">
        {row('/activity', 'Activity', BarChart2, pathname === '/activity')}
        {row('/settings', 'Settings', Settings, pathname.startsWith('/settings'))}
      </nav>
    </>
  )
}
