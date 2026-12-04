import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { platformModifier } from '@/components/saga/ShortcutTooltip'
import { categoryOf, isCategory, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { useTheme } from '@/lib/theme'
import { THEMES } from '@/lib/themes'
import './settings.css'

/** `/settings`: theme, which categories show and in what order, and the keyboard shortcuts. */
export function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const { categoryOrder, visibleCategories, isVisible, setVisible, moveCategory, restoreDefaults } =
    useCategoryPreferences()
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
    setAnnouncement(`${categoryOf(category).label} moved to position ${nextIndex + 1} of ${categoryOrder.length}.`)
    const focusDirection = nextIndex === 0 ? 'down' : nextIndex === categoryOrder.length - 1 ? 'up' : direction
    requestAnimationFrame(() =>
      rowRefs.current
        .get(category)
        ?.querySelector<HTMLButtonElement>(`[aria-label="Move ${categoryOf(category).label} ${focusDirection}"]`)
        ?.focus(),
    )
  }
  return (
    <main className="settings" aria-labelledby="settings-title">
      <header className="settings-header">
        <div>
          <p className="settings-eyebrow">Preferences</p>
          <h1 id="settings-title">Settings</h1>
          <p>Make Saga feel like yours.</p>
        </div>
      </header>
      <section className="settings-section" aria-labelledby="appearance-title">
        <div className="settings-section-heading">
          <h2 id="appearance-title">Appearance</h2>
        </div>
        <div className="settings-theme-list" role="radiogroup" aria-label="Appearance theme">
          {THEMES.map((option, index) => (
            <button
              type="button"
              key={option.id}
              role="radio"
              aria-checked={theme === option.id}
              tabIndex={theme === option.id ? 0 : -1}
              className="settings-theme"
              onClick={() => setTheme(option.id)}
              onKeyDown={(event) => {
                if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                const next =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? THEMES.length - 1
                      : (index + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1) + THEMES.length) %
                        THEMES.length
                setTheme(THEMES[next].id)
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
              }}
            >
              <span className="settings-theme-swatch" data-theme={option.id} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="settings-theme-copy">
                <strong>{option.label}</strong>
                <span className="settings-radio" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </section>
      <section
        className="settings-section"
        id="visible-categories"
        tabIndex={-1}
        aria-labelledby="visible-categories-title"
      >
        <div className="settings-section-heading">
          <h2 id="visible-categories-title">Visible categories</h2>
          <span className="settings-section-note">Drag or use arrows to reorder</span>
        </div>
        <ul className="settings-category-list" aria-label="Category visibility and order">
          {categoryOrder.map((key, index) => {
            const category = categoryOf(key)
            const Icon = category.icon
            const shown = isVisible(key)
            return (
              <li
                key={key}
                ref={(node) => {
                  if (node) rowRefs.current.set(key, node)
                  else rowRefs.current.delete(key)
                }}
                className="settings-category-row"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData('text/plain', key)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const dragged = event.dataTransfer.getData('text/plain')
                  if (!isCategory(dragged) || dragged === key) return
                  moveCategory(dragged, index)
                  setAnnouncement(
                    `${categoryOf(dragged).label} moved to position ${index + 1} of ${categoryOrder.length}.`,
                  )
                }}
              >
                <span className="settings-drag-handle" aria-hidden="true">
                  <GripVertical size={16} />
                </span>
                <span className="settings-category-icon">
                  <Icon size={17} />
                </span>
                <span className="settings-category-name">{category.label}</span>
                <div className="settings-order-buttons" aria-label={`Reorder ${category.label}`}>
                  <Button
                    type="button"
                    variant="quiet"
                    size="icon"
                    aria-label={`Move ${category.label} up`}
                    disabled={index === 0}
                    onClick={() => move(key, index - 1, 'up')}
                  >
                    <ArrowUp size={15} />
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    size="icon"
                    aria-label={`Move ${category.label} down`}
                    disabled={index === categoryOrder.length - 1}
                    onClick={() => move(key, index + 1, 'down')}
                  >
                    <ArrowDown size={15} />
                  </Button>
                </div>
                <Switch
                  checked={shown}
                  aria-label={`Show ${category.label}`}
                  disabled={shown && visibleCategories.length === 1}
                  onCheckedChange={(checked) => setVisible(key, checked)}
                />
              </li>
            )
          })}
        </ul>
        <p className="settings-category-explanation">
          Choose which categories appear in navigation, Search, Add and Activity. Hidden items stay in your library.
          Show their category again here to see them.
        </p>
        {visibleCategories.length === 1 && (
          <p className="settings-hint" role="status">
            Keep at least one category visible. Show another category first to replace it.
          </p>
        )}
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
        <Button type="button" variant="quiet" className="settings-restore" onClick={restoreDefaults}>
          <RotateCcw size={15} /> Restore defaults
        </Button>
      </section>
      <section className="settings-section" aria-labelledby="shortcuts-title">
        <div className="settings-section-heading">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
          <span className="settings-section-note">Quick access</span>
        </div>
        <dl className="settings-shortcuts">
          <div>
            <dt>Search your library</dt>
            <dd>
              <kbd>/</kbd>
              <span>or</span>
              <kbd>{platformModifier()} K</kbd>
            </dd>
          </div>
          <div>
            <dt>Quick add</dt>
            <dd>
              <kbd>+</kbd>
            </dd>
          </div>
        </dl>
      </section>
      <footer className="settings-footer">
        <Link to="/">Back to your library</Link>
      </footer>
    </main>
  )
}
