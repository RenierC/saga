import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BarChart2, PanelLeftClose, Settings, X } from 'lucide-react'
import { PRIMARY_CATEGORIES } from '@/lib/categories'
import { useAllItems } from '@/lib/queryhooks'
import { LibraryModeIndicator } from '@/components/LibraryControls'
import { useLibrarySession } from '@/lib/LibrarySession'

interface SidebarContentProps {
  variant: 'desktop' | 'mobile'
  setSidebarCollapsed: (v: boolean) => void
}

export function SidebarContent({ variant, setSidebarCollapsed }: SidebarContentProps) {
  const location = useLocation()
  const [mobileViewport, setMobileViewport] = useState(() => window.matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)')
    const update = () => setMobileViewport(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const { data: items = [] } = useAllItems()
  const { library } = useLibrarySession()

  const categoryCounts = items.reduce<Record<string, number>>((counts, item) => {
    counts[item.category] = (counts[item.category] ?? 0) + 1
    return counts
  }, {})

  const closeSidebar = () => setSidebarCollapsed(true)
  const mobileLinkProps = variant === 'mobile' ? { onClick: closeSidebar } : {}

  return (
    <>
      <div className="cmd-sidebar-header">
        <div className="cmd-sidebar-brand">
          <Link to="/" className="cmd-sidebar-logo" {...mobileLinkProps}>saga</Link>
          {((variant === 'mobile') === mobileViewport) && <LibraryModeIndicator library={library} />}
        </div>
        {variant === 'desktop' && (
          <div className="cmd-sidebar-header-actions">
            <button
              className="cmd-sidebar-toggle"
              title="Hide sidebar"
              onClick={closeSidebar}
            >
              <PanelLeftClose size={15} />
            </button>
          </div>
        )}
        {variant === 'mobile' && (
          <button
            type="button"
            className="cmd-sidebar-toggle md:hidden"
            title="Close sidebar"
            aria-label="Close sidebar"
            onClick={closeSidebar}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <nav className="cmd-sidebar-nav">
        {PRIMARY_CATEGORIES.map(cat => (
          <Link
            key={cat.key}
            to={`/${cat.key}`}
            className={`cmd-sidebar-link ${location.pathname.startsWith(`/${cat.key}`) ? 'active' : ''}`}
            {...mobileLinkProps}
          >
            <span className="sidebar-label">{cat.label}</span>
            <span className="sidebar-count ml-auto text-xs text-muted-foreground tabular-nums">
              {categoryCounts[cat.key] ?? 0}
            </span>
          </Link>
        ))}
      </nav>

      <div className="cmd-sidebar-utility-nav" aria-label="Utilities">
        <Link
          to="/analytics"
          className={`cmd-sidebar-link cmd-sidebar-utility-link ${location.pathname === '/analytics' ? 'active' : ''}`}
          {...mobileLinkProps}
        >
          <span className="cat-icon"><BarChart2 size={16} /></span>
          <span className="sidebar-label">Analytics</span>
        </Link>
        <Link
          to="/settings"
          className={`cmd-sidebar-link cmd-sidebar-utility-link ${location.pathname.startsWith('/settings') ? 'active' : ''}`}
          {...mobileLinkProps}
        >
          <span className="cat-icon"><Settings size={16} /></span>
          <span className="sidebar-label">Settings</span>
        </Link>
      </div>
    </>
  )
}
