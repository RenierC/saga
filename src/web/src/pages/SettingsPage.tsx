/**
 * SettingsPage — `/settings`
 *
 * Houses the public edition's app settings (Theme, Data, Shortcuts, Library).
 * The active local Settings page; account sync is not part of this public edition.
 */
import type { ReactNode } from 'react'
import { FileJson, FileText, DatabaseBackup, Upload, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAllItems } from '@/lib/queryhooks'
import { useTheme } from '@/lib/ThemeContext'
import { LibraryControl, DemoResetControl } from '@/components/LibraryControls'
import { useLibrarySession } from '@/lib/LibrarySession'

// ── Theme definitions ────────────────────────────────────────────────────────
// Each entry matches a data-theme attribute value; colors are read at runtime
// from the CSS custom property so swatches always reflect the live theme.
const THEMES = [
  { id: 'command' as const,    name: 'Kanagawa',     cssVars: { bgVar: '--background', primaryVar: '--primary' } },
  { id: 'tokyo-night' as const, name: 'Tokyo Night', cssVars: { bgVar: '--background', primaryVar: '--primary' } },
  { id: 'catppuccin' as const,  name: 'Catppuccin',  cssVars: { bgVar: '--background', primaryVar: '--primary' } },
]

function getThemeColor(themeId: string, varName: string): string {
  const root = document.documentElement
  const prev = root.getAttribute('data-theme')
  root.setAttribute('data-theme', themeId)
  const value = getComputedStyle(root).getPropertyValue(varName).trim()
  root.setAttribute('data-theme', prev ?? 'command')
  return value || '#000000'
}

// ── Section card primitive ───────────────────────────────────────────────────
function SectionCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={`${title.toLowerCase().replace(/\s+/g, '-')}-settings-heading`}
      className="rounded-lg border border-border/60 bg-secondary/30 p-4 flex flex-col gap-4"
    >
      <header className="flex flex-col gap-0.5">
        <h2 id={`${title.toLowerCase().replace(/\s+/g, '-')}-settings-heading`} className="text-sm font-semibold text-foreground">{title}</h2>
        {description && (
          <p className="max-w-2xl text-[11px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </header>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

// ── Field row primitive ──────────────────────────────────────────────────────
function FieldRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 border-t border-border/40 pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 sm:max-w-[55%]">
        <p className="text-xs font-medium leading-tight text-foreground">{label}</p>
        {hint && <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">{children}</div>
    </div>
  )
}

// ── Section 2: Theme ─────────────────────────────────────────────────────────
export function ThemeSection() {
  const { theme: activeTheme, setTheme } = useTheme()
  return (
    <SectionCard title="Theme" description="Switch the entire interface palette. Stored per browser.">
      <div className="flex gap-3 flex-wrap">
        {THEMES.map((t) => {
          const isActive = activeTheme === t.id
          const bgColor = getThemeColor(t.id, t.cssVars.bgVar)
          const accentColor = getThemeColor(t.id, t.cssVars.primaryVar)
          return (
            <button
              key={t.id}
              onClick={() => setTheme(t.id)}
              className={[
                'flex flex-col items-center gap-2 rounded-lg p-3 cursor-pointer transition-all select-none',
                isActive ? 'bg-accent/60 ring-2 ring-primary' : 'bg-secondary hover:bg-accent/40',
              ].join(' ')}
              title={t.name}
            >
              <div
                className="w-16 h-10 rounded-md border flex items-center justify-center"
                style={{ backgroundColor: bgColor, borderColor: accentColor }}
              >
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: accentColor }} />
              </div>
              <span className={['text-xs font-medium', isActive ? 'text-foreground' : 'text-muted-foreground'].join(' ')}>
                {t.name}
              </span>
            </button>
          )
        })}
      </div>
    </SectionCard>
  )
}

// ── Section 4: Data ──────────────────────────────────────────────────────────
function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function DataSection() {
  const allItems = useAllItems()
  const items = allItems.data ?? []
  const count = items.length
  const exportedAt = new Date().toISOString()
  const exportDate = exportedAt.slice(0, 10)

  const downloadJson = () => {
    if (!items.length) {
      toast.info('Library is empty — nothing to export')
      return
    }

    triggerDownload(
      new Blob([JSON.stringify({ exportedAt, version: 1, items }, null, 2)], { type: 'application/json;charset=utf-8' }),
      `saga-export-${exportDate}.json`,
    )
    toast.success(`Exported ${count} items as JSON`)
  }

  const downloadCsv = () => {
    if (!items.length) {
      toast.info('Library is empty — nothing to export')
      return
    }

    const headers = ['id', 'category', 'title', 'status', 'rating', 'year', 'tags', 'createdAt']
    const escapeCell = (value: unknown) => {
      const cell = value == null ? '' : String(value)
      return /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
    }
    const rows = items.map((item) => [
      item.id,
      item.category,
      item.title,
      item.status,
      item.rating ?? '',
      item.year ?? '',
      item.tags ?? '',
      item.createdAt ?? '',
    ].map(escapeCell).join(','))

    triggerDownload(
      new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' }),
      `saga-export-${exportDate}.csv`,
    )
    toast.success(`Exported ${count} items as CSV`)
  }

  return (
    <SectionCard
      title="Data"
      description="Export works now; import and automatic backups are not available yet."
    >
      <FieldRow label="Export library" hint={`Download all ${count} items from this browser session.`}>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="settings-action gap-1.5"
            onClick={downloadJson}
            disabled={!count || allItems.isLoading}
          >
            <FileJson size={14} />
            JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="settings-action gap-1.5"
            onClick={downloadCsv}
            disabled={!count || allItems.isLoading}
          >
            <FileText size={14} />
            CSV
          </Button>
        </div>
      </FieldRow>

      <div className="h-px bg-border/40" />

      <FieldRow label="Import library">
        <Button variant="outline" size="sm" className="settings-action gap-1.5" disabled title="Import support is not available yet">
          <Upload size={14} />
          Choose file…
        </Button>
      </FieldRow>

      <FieldRow label="Automatic backups">
        <Button variant="outline" size="sm" className="settings-action gap-1.5" disabled title="Backup support is not available yet">
          <DatabaseBackup size={14} />
          Manage backups
        </Button>
      </FieldRow>

    </SectionCard>
  )
}

// ── Section 5: Shortcuts ─────────────────────────────────────────────────────
const SHORTCUTS: { keys: string[]; label: string; hint?: string }[] = [
  { keys: ['⌘/Ctrl', 'K'], label: 'Open command palette', hint: 'Search mode' },
  { keys: ['⌘/Ctrl', 'N'], label: 'Open command palette', hint: 'Add mode' },
  { keys: ['+'], label: 'Open command palette', hint: 'Add mode (outside text fields)' },
  { keys: ['/'], label: 'Open command palette', hint: 'Outside text fields' },
  { keys: ['Esc'], label: 'Close palette or dialog' },
  { keys: ['↑', '↓'], label: 'Move through palette results' },
  { keys: ['↵'], label: 'Open the selected result' },
  { keys: ['Backspace'], label: 'Remove the last palette scope', hint: 'When the query is empty' },
]

export function ShortcutsSection() {
  return (
    <SectionCard title="Shortcuts" description="Keyboard reference for the shortcuts currently wired in Saga.">
      <div className="overflow-hidden rounded-md border border-border/60 bg-background">
        <table className="w-full text-xs">
          <thead className="bg-secondary/40 text-muted-foreground">
            <tr>
              <th className="w-32 px-3 py-2 text-left font-medium">Keys</th>
              <th className="px-3 py-2 text-left font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {SHORTCUTS.map((shortcut) => (
              <tr key={`${shortcut.keys.join('+')}-${shortcut.label}`} className="border-t border-border/40">
                <td className="px-3 py-2 align-top">
                  <span className="inline-flex flex-wrap gap-1">
                    {shortcut.keys.map((key) => (
                      <kbd
                        key={key}
                        className="inline-flex h-5 min-w-6 items-center justify-center rounded border border-border/60 bg-secondary px-1.5 font-mono text-[10px] text-foreground"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </td>
                <td className="px-3 py-2 align-top">
                  <span className="text-foreground">{shortcut.label}</span>
                  {shortcut.hint && <span className="text-muted-foreground"> · {shortcut.hint}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FieldRow label="Custom bindings" hint="Remapping shortcuts will be added in a future release.">
        <Button variant="outline" size="sm" className="settings-action gap-1.5" disabled title="Shortcut customization is not available yet">
          <Settings2 size={14} />
          Customize
        </Button>
      </FieldRow>
    </SectionCard>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────
export function SettingsPage() {
  const { library } = useLibrarySession()
  return (
    <div className="flex flex-col gap-3 px-5 py-4 max-w-2xl">
      <header className="flex flex-col gap-1 mb-0">
        <h1 className="text-base font-semibold text-foreground">Settings</h1>
        <p className="text-xs text-muted-foreground">Appearance, data, keyboard shortcuts, and library.</p>
      </header>
      <SectionCard title="Library">
        <FieldRow label="Active library"><LibraryControl /></FieldRow>
        {library === 'demo' && <FieldRow label="Demo data"><DemoResetControl /></FieldRow>}
      </SectionCard>
      <ThemeSection />
      <DataSection />
      <ShortcutsSection />
    </div>
  )
}

