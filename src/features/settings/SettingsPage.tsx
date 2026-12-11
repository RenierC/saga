import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { controlHover } from '@/components/saga/Chip'
import { Kbd, platformModifier } from '@/components/saga/ShortcutTooltip'
import { categoryOf, isCategory, type Category } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { useTheme } from '@/lib/theme'
import { THEMES } from '@/lib/themes'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { useIsTouch } from '@/lib/useMediaQuery'

/** `/settings`: theme, which categories show and in what order, and the keyboard shortcuts (not on touch). On phones
 * the shell's top bar carries the title. */
export function SettingsPage() {
  useDocumentTitle('Settings')
  const { theme, setTheme } = useTheme()
  const { categoryOrder, visibleCategories, isVisible, setVisible, moveCategory, restoreDefaults } =
    useCategoryPreferences()
  const location = useLocation()
  const rowRefs = useRef(new Map<Category, HTMLLIElement>())
  const [announcement, setAnnouncement] = useState('')
  // Touch has no drag, no keyboard and a bottom bar: the grip, the shortcuts and the back link are desktop only.
  const touch = useIsTouch()
  useEffect(() => {
    if (location.hash !== '#visible-categories') return
    requestAnimationFrame(() => {
      const target = document.getElementById('visible-categories')
      target?.scrollIntoView({ block: 'start' })
      target?.focus({ preventScroll: true })
    })
  }, [location.hash])
  const move = (category: Category, index: number, direction: 'up' | 'down') => {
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
  const sectionHeading = 'mb-3 flex items-baseline justify-between gap-3'
  return (
    <main className="@container min-h-full px-4 py-6 @3xl:px-8 @3xl:py-8" aria-labelledby="settings-title">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl space-y-8">
          <h1 id="settings-title" className="t-title max-md:hidden">
            Settings
          </h1>
          <section aria-labelledby="appearance-title">
            <div className={sectionHeading}>
              <h2 id="appearance-title" className="t-section">
                Appearance
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4" role="radiogroup" aria-label="Appearance theme">
              {THEMES.map((option, index) => (
                <button
                  type="button"
                  key={option.id}
                  role="radio"
                  aria-checked={theme === option.id}
                  tabIndex={theme === option.id ? 0 : -1}
                  className={cn(
                    'flex min-w-0 flex-col gap-2 rounded-lg border p-2 text-left transition-colors duration-fast max-md:min-h-touch',
                    theme === option.id
                      ? 'border-selected-border bg-selected'
                      : cn('border-border bg-surface', controlHover),
                  )}
                  onClick={() => setTheme(option.id)}
                  onKeyDown={(event) => {
                    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
                    event.preventDefault()
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? THEMES.length - 1
                          : (index +
                              (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1) +
                              THEMES.length) %
                            THEMES.length
                    const picked = THEMES[next]
                    if (!picked) return
                    setTheme(picked.id)
                    const radios =
                      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                    radios?.[next]?.focus()
                  }}
                >
                  <span
                    data-theme={option.id}
                    aria-hidden="true"
                    className="flex h-12 w-full items-end gap-1 rounded-md border border-border bg-background p-1.5"
                  >
                    <span className="h-[46%] flex-1 rounded-sm bg-card" />
                    <span className="h-[68%] flex-1 rounded-sm bg-accent" />
                    <span className="h-[35%] flex-1 rounded-sm bg-primary" />
                  </span>
                  <span className="flex items-start justify-between gap-2 px-0.5">
                    <span className="t-body min-w-0 break-words">{option.label}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 size-3.5 shrink-0 rounded-full border',
                        theme === option.id ? 'border-4 border-primary' : 'border-muted-foreground',
                      )}
                    />
                  </span>
                </button>
              ))}
            </div>
          </section>
          <section
            id="visible-categories"
            tabIndex={-1}
            aria-labelledby="visible-categories-title"
            className="outline-none"
          >
            <div className={sectionHeading}>
              <h2 id="visible-categories-title" className="t-section">
                Visible categories
              </h2>
              <span className="t-label max-md:hidden pointer-coarse:hidden">Drag or use the arrows to reorder</span>
            </div>
            <ul className="grid gap-2" aria-label="Category visibility and order">
              {categoryOrder.map((key, index) => {
                const category = categoryOf(key)
                const Icon = category.icon
                const shown = isVisible(key)
                const locked = shown && visibleCategories.length === 1
                return (
                  <li
                    key={key}
                    ref={(node) => {
                      if (node) rowRefs.current.set(key, node)
                      else rowRefs.current.delete(key)
                    }}
                    className="flex min-h-touch items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1 pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing"
                    draggable={!touch}
                    // The whole row toggles the switch; the arrows keep their own taps.
                    onClick={(event) => {
                      if (!locked && !(event.target as HTMLElement).closest('button')) setVisible(key, !shown)
                    }}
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
                    <GripVertical
                      size={16}
                      aria-hidden="true"
                      className="shrink-0 text-muted-foreground pointer-coarse:hidden"
                    />
                    <Icon size={17} aria-hidden="true" className="shrink-0 text-primary" />
                    <span className="t-body min-w-0 flex-1 truncate" data-category-name>
                      {category.label}
                    </span>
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
                    <Switch
                      checked={shown}
                      aria-label={`Show ${category.label}`}
                      disabled={locked}
                      onCheckedChange={(checked) => setVisible(key, checked)}
                    />
                  </li>
                )
              })}
            </ul>
            <p className="t-label mt-3">
              These categories appear in navigation, Search, Add and Activity. Hidden items stay in your library; show
              their category again to see them.
            </p>
            {visibleCategories.length === 1 && (
              <p className="t-label mt-2" role="status">
                Keep at least one category visible. Show another category first to replace it.
              </p>
            )}
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              {announcement}
            </p>
            <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={restoreDefaults}>
              <RotateCcw size={15} /> Restore defaults
            </Button>
          </section>
          <section aria-labelledby="shortcuts-title" className="pointer-coarse:hidden">
            <div className={sectionHeading}>
              <h2 id="shortcuts-title" className="t-section">
                Keyboard shortcuts
              </h2>
            </div>
            <dl className="divide-y divide-border rounded-lg border border-border bg-surface">
              {SHORTCUTS(platformModifier()).map(([label, keys]) => (
                <div key={label} className="flex items-center justify-between gap-4 px-3 py-2.5">
                  <dt className="t-body">{label}</dt>
                  <dd className="flex shrink-0 items-center gap-1.5">
                    {keys.map((group, at) => (
                      <span key={at} className="flex items-center gap-1.5">
                        {at > 0 && <span className="t-label">or</span>}
                        {group.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <footer className="pointer-coarse:hidden">
            <Link to="/" className="t-body text-muted-foreground underline underline-offset-4 hover:text-foreground">
              Back to your library
            </Link>
          </footer>
        </div>
      </div>
    </main>
  )
}

/** Each shortcut: its label and the keys that do it (a list of alternatives, each a chord). */
const SHORTCUTS = (modifier: string): [string, string[][]][] => [
  ['Search your library', [['/'], [modifier, 'K']]],
  ['Add an item', [['+']]],
  ['Add and open the item', [['⇧', '↵']]],
  ['Change the status (on an item)', [['S']]],
  ['Collapse the sidebar', [['[']]],
  ['Close the palette', [['Esc']]],
]
