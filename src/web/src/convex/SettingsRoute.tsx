import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Clapperboard, Film, Gamepad2, GripVertical, RotateCcw, Sparkles } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { platformModifier } from '@/components/ui/shortcut-tooltip'
import { useCategoryPreferences } from '@/lib/CategoryPreferences'
import { useTheme } from '@/lib/ThemeContext'
import { PRIMARY_CATEGORIES, type CategoryKey } from '@/lib/categories'
import { Layout } from '@/components/Layout'
import type { ConvexBooksShellData } from '@/components/Layout'
import './settings.css'

const categoryIcons = { anime: Sparkles, movies: Film, books: BookOpen, series: Clapperboard, games: Gamepad2 }
const themes = [
  { key: 'command', label: 'Kanagawa' },
  { key: 'tokyo-night', label: 'Tokyo Night' },
  { key: 'catppuccin', label: 'Catppuccin' },
] as const

function SettingsContent() {
  const { theme, setTheme } = useTheme()
  const { categoryOrder, visibleCategories, isVisible, setVisible, moveCategory, restoreDefaults } = useCategoryPreferences()
  const location = useLocation()
  const rowRefs = useRef(new Map<CategoryKey, HTMLLIElement>())
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (location.hash !== '#visible-categories') return
    requestAnimationFrame(() => {
      const target = document.getElementById('visible-categories')
      target?.scrollIntoView({ block: 'start' })
      target?.focus({ preventScroll: true })
    })
  }, [location.hash])
  const move = (category: CategoryKey, index: number, direction: 'up' | 'down') => {
    const nextIndex = Math.max(0, Math.min(categoryOrder.length - 1, index))
    if (nextIndex === categoryOrder.indexOf(category)) return
    moveCategory(category, nextIndex)
    setAnnouncement(`${PRIMARY_CATEGORIES.find(value => value.key === category)?.label} moved to position ${nextIndex + 1} of ${categoryOrder.length}.`)
    const focusDirection = nextIndex === 0 ? 'down' : nextIndex === categoryOrder.length - 1 ? 'up' : direction
    requestAnimationFrame(() => rowRefs.current.get(category)?.querySelector<HTMLButtonElement>(`[aria-label="Move ${PRIMARY_CATEGORIES.find(value => value.key === category)?.label} ${focusDirection}"]`)?.focus())
  }
  const shell: ConvexBooksShellData = { itemCount: null, categoryCounts: {}, onAdd: () => {}, onSearch: () => {}, enableEntry: false }
  return <Layout convexBooks={shell} overrideContent={<main className="saga-settings" aria-labelledby="settings-title">
    <header className="saga-settings-header"><div><p className="saga-settings-eyebrow">Preferences</p><h1 id="settings-title">Settings</h1><p>Make Saga feel like yours.</p></div></header>
    <section className="saga-settings-section" aria-labelledby="appearance-title">
    <div className="saga-settings-section-heading"><h2 id="appearance-title">Appearance</h2></div>
      <div className="saga-settings-theme-list" role="radiogroup" aria-label="Appearance theme">
        {themes.map((option, index) => <button type="button" key={option.key} role="radio" aria-checked={theme === option.key} tabIndex={theme === option.key ? 0 : -1} className="saga-settings-theme" onClick={() => setTheme(option.key)} onKeyDown={event => {
          if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? themes.length - 1 : (index + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1) + themes.length) % themes.length
          setTheme(themes[next].key)
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
        }}>
          <span className="saga-settings-theme-swatch" data-theme={option.key} aria-hidden="true"><span /><span /><span /></span><span className="saga-settings-theme-copy"><strong>{option.label}</strong><span className="saga-settings-radio" aria-hidden="true" /></span>
        </button>)}
      </div>
    </section>
    <section className="saga-settings-section" id="visible-categories" tabIndex={-1} aria-labelledby="visible-categories-title">
      <div className="saga-settings-section-heading"><h2 id="visible-categories-title">Visible categories</h2><span className="saga-settings-section-note">Drag or use arrows to reorder</span></div>
      <ul className="saga-settings-category-list" aria-label="Category visibility and order">
        {categoryOrder.map((key, index) => {
          const category = PRIMARY_CATEGORIES.find(value => value.key === key)!
          const Icon = categoryIcons[key]
          const shown = isVisible(key)
          return <li key={key} ref={node => { if (node) rowRefs.current.set(key, node); else rowRefs.current.delete(key) }} className="saga-settings-category-row" draggable onDragStart={event => { event.dataTransfer.setData('text/plain', key); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }} onDrop={event => { event.preventDefault(); const dragged = PRIMARY_CATEGORIES.find(value => value.key === event.dataTransfer.getData('text/plain'))?.key; if (!dragged || dragged === key) return; moveCategory(dragged, index); setAnnouncement(`${PRIMARY_CATEGORIES.find(value => value.key === dragged)?.label} moved to position ${index + 1} of ${categoryOrder.length}.`) }}>
            <span className="saga-settings-drag-handle" aria-hidden="true"><GripVertical size={16} /></span><span className="saga-settings-category-icon"><Icon size={17} /></span><span className="saga-settings-category-name">{category.label}</span>
            <div className="saga-settings-order-buttons" aria-label={`Reorder ${category.label}`}><Button type="button" variant="ghost" size="icon" aria-label={`Move ${category.label} up`} disabled={index === 0} onClick={() => move(key, index - 1, 'up')}><ArrowUp size={15} /></Button><Button type="button" variant="ghost" size="icon" aria-label={`Move ${category.label} down`} disabled={index === categoryOrder.length - 1} onClick={() => move(key, index + 1, 'down')}><ArrowDown size={15} /></Button></div>
            <Switch checked={shown} aria-label={`Show ${category.label}`} disabled={shown && visibleCategories.length === 1} onCheckedChange={checked => setVisible(key, checked)} />
          </li>
        })}
      </ul>
      <p className="saga-settings-category-explanation">Choose which categories appear in navigation, Search, Add and Activity. Hidden items stay in your library. Show their category again here to see them.</p>
      {visibleCategories.length === 1 && <p className="saga-settings-hint" role="status">Keep at least one category visible. Show another category first to replace it.</p>}
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
      <Button type="button" variant="ghost" className="saga-settings-restore" onClick={restoreDefaults}><RotateCcw size={15} /> Restore defaults</Button>
    </section>
    <section className="saga-settings-section" aria-labelledby="shortcuts-title">
      <div className="saga-settings-section-heading"><h2 id="shortcuts-title">Keyboard shortcuts</h2><span className="saga-settings-section-note">Quick access</span></div>
      <dl className="saga-settings-shortcuts"><div><dt>Search your library</dt><dd><kbd>/</kbd><span>or</span><kbd>{platformModifier()} K</kbd></dd></div><div><dt>Quick add</dt><dd><kbd>+</kbd></dd></div></dl>
    </section>
    <footer className="saga-settings-footer"><Link to="/">Back to your library</Link></footer>
  </main>} />
}

export function SettingsRoute() { return <SettingsContent /> }
