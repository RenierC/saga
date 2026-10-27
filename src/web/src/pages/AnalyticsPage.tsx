/**
 * AnalyticsPage — `/analytics`
 * Full activity stats: heat map, category breakdown, top items, streaks.
 */
import { useState, useMemo } from 'react'
import { BarChart2, ChevronLeft, ChevronRight, Flame, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HeatMap } from '@/components/ui/heatmap'
import { useActivityLog, useActivityHeatMap, useAllItems, type ActivityEvent, type HeatMapEntry } from '@/lib/queryhooks'
import { getCategoryMeta } from '@/lib/categories'
import { cn } from '@/lib/utils'

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = false,
}: {
  label: string
  value: string | number
  sub?: string
  icon?: React.ElementType
  accent?: boolean
}) {
  return (
    <div className={cn(
      'rounded-xl border border-border/70 bg-card/70 p-4 flex flex-col gap-1',
      accent && 'border-primary/40 bg-primary/5'
    )}>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-muted-foreground">
        {Icon && <Icon size={11} />}
        {label}
      </div>
      <div className="text-2xl font-bold tabular-nums text-foreground">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  )
}

// ── Month navigation ─────────────────────────────────────────────────────────

function MonthPicker({ year, month, onChange }: { year: number; month: number; onChange: (y: number, m: number) => void }) {
  const label = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => {
          const d = new Date(year, month - 2, 1)
          onChange(d.getFullYear(), d.getMonth() + 1)
        }}
        className="p-1.5 rounded-md hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft size={14} />
      </button>
      <span className="text-sm font-medium min-w-[120px] text-center capitalize">{label}</span>
      <button
        onClick={() => {
          const d = new Date(year, month, 1)
          onChange(d.getFullYear(), d.getMonth() + 1)
        }}
        className="p-1.5 rounded-md hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  )
}

// ── Category bar chart ────────────────────────────────────────────────────────

function CategoryBars({ entries }: { entries: HeatMapEntry[] }) {
  const byCategory = useMemo(() => {
    const acc: Record<string, number> = {}
    for (const e of entries) {
      for (const [cat, n] of Object.entries(e.categories)) {
        acc[cat] = (acc[cat] ?? 0) + n
      }
    }
    return Object.entries(acc).sort((a, b) => b[1] - a[1])
  }, [entries])

  const max = byCategory[0]?.[1] ?? 1

  return (
    <div className="space-y-2.5">
      {byCategory.map(([cat, count]) => {
        const meta = getCategoryMeta(cat)
        const pct = Math.round((count / max) * 100)
        return (
          <div key={cat} className="flex items-center gap-3">
            <span className="text-base w-6 text-center shrink-0">{meta?.emoji ?? '📦'}</span>
            <span className="text-xs text-muted-foreground w-16 shrink-0 capitalize">{cat}</span>
            <div className="flex-1 h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full rounded-full bg-primary/70 transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-xs tabular-nums text-muted-foreground w-8 text-right shrink-0">{count}</span>
          </div>
        )
      })}
      {byCategory.length === 0 && (
        <p className="text-xs text-muted-foreground py-4 text-center">No data for this period.</p>
      )}
    </div>
  )
}

// ── Top items ────────────────────────────────────────────────────────────────

function TopItems({ events }: { events: ActivityEvent[] }) {
  const { data: items } = useAllItems()
  if (!events || events.length === 0) return null

  // Build a fast lookup from itemId → category
  const itemMap: Record<string, string> = {}
  const itemTitleMap: Record<string, string> = {}
  for (const item of items ?? []) {
    itemMap[item.id] = item.category
    itemTitleMap[item.id] = item.title
  }

  const byItem: Record<string, { count: number; title: string; category: string }> = {}
  for (const e of events) {
    const item = (items ?? []).find(candidate => candidate.id === e.itemId)
    const category = item?.category ?? itemMap[e.itemId] ?? 'unknown'
    const current = byItem[e.itemId] ?? { count: 0, title: item?.title ?? itemTitleMap[e.itemId] ?? 'Unknown item', category }
    byItem[e.itemId] = { ...current, count: current.count + 1 }
  }

  const top = Object.entries(byItem)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 8)

  return (
    <div className="space-y-2">
      {top.map(([itemId, entry]) => {
        const meta = getCategoryMeta(entry.category)
        return (
          <Link
            key={itemId}
            to={`/${entry.category}/${itemId}`}
            className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-secondary/50 transition-colors"
          >
            <span className="text-base w-5 text-center shrink-0">{meta?.emoji ?? '📦'}</span>
            <span className="text-xs text-foreground truncate flex-1">{entry.title}</span>
            <span className="text-[10px] text-muted-foreground capitalize shrink-0">{entry.category}</span>
            <span className="text-xs tabular-nums font-semibold text-foreground shrink-0">{entry.count}</span>
          </Link>
        )
      })}
    </div>
  )
}

function eventCategory(event: ActivityEvent): string {
  const payloadCategory = (event.payload as Record<string, unknown> | null)?.category
  const joinedCategory = (event as ActivityEvent & { itemCategory?: string }).itemCategory
  return typeof payloadCategory === 'string' ? payloadCategory : joinedCategory ?? 'unknown'
}

// ── Heat map with month context ───────────────────────────────────────────────

function AnalyticsHeatMap({ year }: { year: number }) {
  // Always show the full year so the grid has 52 weeks of cells (~700px+ wide)
  const from = `${year}-01-01`
  const to = `${year}-12-31`

  const { data } = useActivityHeatMap({ from, to })

  return (
    <div>
      <HeatMap entries={data?.entries ?? []} className="pt-1" fullWidth />
    </div>
  )
}

// ── Main page ────────────────────────────────────────────────────────────────

export function AnalyticsPage() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)

  const handleMonthChange = (y: number, m: number) => {
    setYear(y)
    setMonth(m)
  }

  // Full-year heat map for stats
  const yearFrom = `${year}-01-01`
  const yearTo = `${year}-12-31`
  const { data: yearData } = useActivityHeatMap({ from: yearFrom, to: yearTo })

  // Month range for top items
  const monthLastDay = new Date(year, month, 0).getDate()
  const monthFrom = `${year}-${String(month).padStart(2, '0')}-01`
  const monthTo = `${year}-${String(month).padStart(2, '0')}-${monthLastDay}`
  const { data: monthLog } = useActivityLog({ from: monthFrom, to: monthTo, limit: 200 })

  // Stats
  const entries = yearData?.entries ?? []
  const yearTotal = entries.reduce((s, e) => s + e.count, 0)
  const today = now.toISOString().slice(0, 10)
  const todayCount = entries.find(e => e.date === today)?.count ?? 0

  // Streak
  const dateSet = new Set(entries.filter(e => e.count > 0).map(e => e.date))
  let streak = 0
  let check = today
  while (dateSet.has(check)) {
    streak++
    const d = new Date(check + 'T12:00:00')
    d.setDate(d.getDate() - 1)
    check = d.toISOString().slice(0, 10)
  }

  // Top category this month
  const monthEntries = monthLog?.events ?? []
  const monthByCat: Record<string, number> = {}
  for (const e of monthEntries) {
    const cat = eventCategory(e)
    monthByCat[cat] = (monthByCat[cat] ?? 0) + 1
  }
  const monthCategoryEntries: HeatMapEntry[] = monthEntries.length > 0
    ? [{ date: monthFrom, count: monthEntries.length, primaryCategory: null, categories: monthByCat }]
    : []
  const topCatEntry = Object.entries(monthByCat).sort((a, b) => b[1] - a[1])[0]
  const topCatMeta = topCatEntry ? getCategoryMeta(topCatEntry[0]) : null

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">

        {/* Header */}
        <div className="flex items-center gap-3">
          <BarChart2 size={20} className="text-primary" />
          <div>
            <h1 className="text-lg font-bold tracking-tight">Analytics</h1>
            <p className="text-xs text-muted-foreground">Activity patterns and engagement over time.</p>
          </div>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Current streak"
            value={`${streak}d`}
            icon={Flame}
            accent={streak >= 7}
          />
          <StatCard
            label="Events this year"
            value={yearTotal}
            sub={`${todayCount} today`}
          />
          <StatCard
            label={`Top category — ${new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' })}`}
            value={topCatMeta ? `${topCatMeta.emoji} ${topCatEntry?.[0]}` : '—'}
            sub={topCatEntry ? `${topCatEntry[1]} events` : ''}
            icon={TrendingUp}
          />
          <StatCard
            label="Active days"
            value={entries.filter(e => e.count > 0).length}
            sub={`of ${entries.length} total days`}
          />
        </div>

        {/* Heat map with month navigation */}
        <div className="rounded-xl border border-border/70 bg-card/70 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Activity</h2>
            <MonthPicker year={year} month={month} onChange={handleMonthChange} />
          </div>
          <AnalyticsHeatMap year={year} />
        </div>

        {/* Category breakdown + Top items */}
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-border/70 bg-card/70 p-5 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Category breakdown — {new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' })}
            </h2>
            <CategoryBars entries={monthCategoryEntries} />
          </div>

          <div className="rounded-xl border border-border/70 bg-card/70 p-5 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Most active items — {new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short' })}
            </h2>
            <TopItems events={monthLog?.events ?? []} />
          </div>
        </div>

      </div>
    </div>
  )
}
