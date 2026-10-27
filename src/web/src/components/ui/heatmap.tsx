/**
 * HeatMap — GitHub-style contribution grid.
 *
 * Renders a 7-row (Mon–Sun) x N-columns grid of activity density cells.
 * Each cell is colored by event count using a 5-level intensity scale.
 */
import { useState, useEffect, useRef, useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { HeatMapEntry } from '@/lib/queryhooks'

interface HeatMapProps {
  entries: HeatMapEntry[]
  className?: string
  /** When true, cells expand to fill the container width. */
  fullWidth?: boolean
}

// 5-level color scale: empty → low → medium → high → peak
// Tokens defined in command.css --heatmap-level-0..4
const LEVELS = [
  'bg-[var(--heatmap-level-0)]',  // 0 — empty
  'bg-[var(--heatmap-level-1)]',  // 1 — low
  'bg-[var(--heatmap-level-2)]',  // 2 — medium
  'bg-[var(--heatmap-level-3)]',  // 3 — high
  'bg-[var(--heatmap-level-4)]',  // 4 — peak
]

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Map a count to a level (0–4) based on percentile buckets. */
function countToLevel(count: number, max: number): number {
  if (count === 0) return 0
  if (max === 0) return 0
  const ratio = count / max
  if (ratio <= 0.25) return 1
  if (ratio <= 0.5)  return 2
  if (ratio <= 0.75) return 3
  return 4
}

function getMonthLabel(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short' })
}

/**
 * Build a grid from flat date entries.
 * Returns { cells, months } where cells is a 2D array [week][day] and
 * months maps week index → label for the month label row.
 */
function buildGrid(entries: HeatMapEntry[]): {
  cells: (HeatMapEntry | null)[][]
  months: Record<number, string>
  maxCount: number
} {
  const map = new Map<string, HeatMapEntry>()
  let maxCount = 0
  for (const e of entries) {
    map.set(e.date, e)
    if (e.count > maxCount) maxCount = e.count
  }

  // Determine range from entries if available
  const dates = [...map.keys()].sort()
  if (dates.length === 0) {
    const now = new Date()
    const from = new Date(now); from.setDate(now.getDate() - 89)
    const to = new Date(now)
    const rangeStart = startOfWeek(from)
    const rangeEnd = startOfWeek(to)
    const weeks: Date[] = []
    const cursor = new Date(rangeStart)
    while (cursor <= rangeEnd) { weeks.push(new Date(cursor)); cursor.setDate(cursor.getDate() + 7) }
    const cells: (HeatMapEntry | null)[][] = weeks.map(() => Array(7).fill(null))
    return { cells, months: {}, maxCount: 0 }
  }

  const rangeStart = startOfWeek(new Date(dates[0] + 'T12:00:00'))
  const rangeEnd   = startOfWeek(new Date(dates[dates.length - 1] + 'T12:00:00'))

  const weeks: Date[][] = []
  const months: Record<number, string> = {}
  const cursor = new Date(rangeStart)
  let weekIdx = 0

  while (cursor <= rangeEnd) {
    const week: Date[] = []
    for (let d = 0; d < 7; d++) {
      const dt = new Date(cursor)
      dt.setDate(dt.getDate() + d)
      week.push(dt)
      const label = getMonthLabel(dt)
      if (!months[weekIdx] || months[weekIdx] !== label) months[weekIdx] = label
    }
    weeks.push(week)
    cursor.setDate(cursor.getDate() + 7)
    weekIdx++
  }

  const cells: (HeatMapEntry | null)[][] = weeks.map(week =>
    week.map(dt => {
      const key = dt.toISOString().slice(0, 10)
      return map.get(key) ?? null
    })
  )

  return { cells, months, maxCount }
}

function startOfWeek(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d
}

function formatCount(n: number): string {
  if (n === 0) return 'No activity'
  if (n === 1) return '1 event'
  return `${n} events`
}

export function HeatMap({ entries, className, fullWidth }: HeatMapProps) {
  const { cells, months, maxCount } = useMemo(() => buildGrid(entries), [entries])
  const containerRef = useRef<HTMLDivElement>(null)
  const [cellPx, setCellPx] = useState(13)

  // Measure the container width and compute cell size from it.
  // Uses ResizeObserver + requestAnimationFrame to guarantee measurement
  // after DOM paint (avoids the issue where the effect runs before the
  // ref is attached, or where clientWidth is 0 on first render).
  useEffect(() => {
    if (!fullWidth) return
    const el = containerRef.current
    if (!el) return

    let rafId: number

    const measure = () => {
      const labelWidth = 52
      const gap = 3
      const avail = el.clientWidth - labelWidth - gap
      const weekCount = cells.length
      if (avail > 0 && weekCount > 0) {
        const size = Math.max(10, Math.min(14, Math.floor(avail / weekCount - gap)))
        setCellPx(size)
      }
    }

    const ro = new ResizeObserver(() => {
      rafId = requestAnimationFrame(measure)
    })

    ro.observe(el)
    // Initial measure after paint
    rafId = requestAnimationFrame(measure)

    return () => {
      ro.disconnect()
      cancelAnimationFrame(rafId)
    }
  }, [fullWidth, cells.length])

  const cellStyle = { width: cellPx, height: cellPx }

  return (
    <div ref={containerRef} className={cn('overflow-x-auto', className)}>
      {/* Month labels row — each placeholder/slot is same pixel width as a grid column */}
      <div
        className="flex gap-[3px] mb-0.5 text-[10px] text-muted-foreground"
        style={{ paddingLeft: fullWidth ? 52 : 16 }}
      >
        {cells.map((_, wi) => {
          const label = months[wi]
          const prevLabel = wi > 0 ? months[wi - 1] : ''
          if (!label || label === prevLabel) {
            // Invisible placeholder — same width as a grid column so labels stay aligned
            return <div key={wi} style={{ width: cellPx, flex: '0 0 auto' }} />
          }
          return (
            <div key={wi} className="capitalize" style={{ width: cellPx, flex: '0 0 auto', textAlign: 'center' }}>
              {label}
            </div>
          )
        })}
      </div>

      {/* GitHub-style grid: 7 rows (Mon–Sun) × N columns (weeks) */}
      <div className="flex flex-col gap-[3px]">
        {cells[0]?.map((_, dayIdx) => (
          <div key={dayIdx} className="flex items-center gap-[3px]">
            {/* Day-of-week label */}
            <div
              className="text-[10px] text-muted-foreground leading-none"
              style={{
                width: fullWidth ? 52 : 16,
                textAlign: 'right',
                paddingRight: 4,
                fontSize: 10,
              }}
            >
              {dayIdx % 2 === 1 ? DAYS[dayIdx] : ''}
            </div>

            {/* Cells for this day-of-week across all weeks */}
            <div className="flex gap-[3px]">
              {cells.map((week, wi) => {
                const entry = week[dayIdx]
                const count = entry?.count ?? 0
                const level = countToLevel(count, maxCount)
                const date  = entry?.date ?? ''
                const cat   = entry?.primaryCategory ?? null
                const title = `${date ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}: ${formatCount(count)}${cat ? ` · ${cat}` : ''}`
                return (
                  <div
                    key={wi}
                    title={title}
                    className={cn(
                      'rounded-[2px] transition-opacity hover:opacity-80 cursor-default shrink-0',
                      LEVELS[level],
                    )}
                    style={cellStyle}
                  />
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div
        className="flex items-center gap-1.5 mt-2 text-[10px] text-muted-foreground"
        style={{ paddingLeft: fullWidth ? 52 : 16 }}
      >
        <span>Less</span>
        {LEVELS.map((cls, i) => (
          <div key={i} className={cn('rounded-[2px]', cls)} style={cellStyle} />
        ))}
        <span>More</span>
      </div>
    </div>
  )
}
