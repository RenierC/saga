/**
 * ActivitySummaryStrip — shows streak, total events, and top category
 * at the top of HubPage.
 */
import { useActivityHeatMap } from '@/lib/queryhooks'
import { HeatMap } from '@/components/ui/heatmap'
import { cn } from '@/lib/utils'

export function ActivitySummaryStrip({ className }: { className?: string }) {
  const { data, isLoading } = useActivityHeatMap({})

  if (isLoading || !data) {
    return (
      <div className={cn('h-[68px] animate-pulse rounded-lg bg-secondary/30', className)} />
    )
  }

  const { entries } = data
  const totalEvents = entries.reduce((s, e) => s + e.count, 0)
  const topCategory = Object.entries(
    entries.reduce<Record<string, number>>((acc, e) => {
      for (const [cat, n] of Object.entries(e.categories)) {
        acc[cat] = (acc[cat] ?? 0) + n
      }
      return acc
    }, {})
  )
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  // Compute streak: consecutive days with count > 0 ending today
  const today = new Date().toISOString().slice(0, 10)
  let streak = 0
  const dateSet = new Set(entries.filter(e => e.count > 0).map(e => e.date))
  let check = today
  while (dateSet.has(check)) {
    streak++
    const d = new Date(check + 'T12:00:00')
    d.setDate(d.getDate() - 1)
    check = d.toISOString().slice(0, 10)
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* Stats row */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span>
          <span className="font-semibold text-foreground">{totalEvents}</span>{' '}
          events last 90 days
        </span>
        {streak > 0 && (
          <span>
            <span className="font-semibold text-foreground">{streak}</span>-day streak
          </span>
        )}
        {topCategory && (
          <span>
            Top: <span className="capitalize text-foreground">{topCategory}</span>
          </span>
        )}
      </div>

      {/* Heat map */}
      <HeatMap entries={entries} />
    </div>
  )
}
