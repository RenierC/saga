import { categoryFacts } from '@convex/shared/categories'
import { milestoneOf } from '@convex/shared/finishes'
import type { HistoryRow } from '@/components/saga/HistoryRows'
import { eventDate } from '@/lib/format'
import type { ItemDoc } from './facts'

export type PersonalItem = Pick<ItemDoc, 'category' | 'status' | 'completions' | 'progress'>

/** One row of your layer below the status, in order, with its label. Each layout draws its own control for a kind. */
export type PersonalRow = { kind: 'rating' | 'revisit' | 'page' | 'platform' | 'playtime' | 'count'; label: string }

/** A derived date: when you first started, when you last finished. `date` is null for a counted finish that was
 * never dated (imported counts): "dates unknown". */
export type DateRow = { label: string; date: string | null }

/** Which personal rows an item shows and what they say, the one decision both item pages lay out.
 *
 * - Page: a book, once it's past Queued or a page is set (a queued book has no page yet).
 * - Platform and playtime: a game's play log.
 * - The Count: only once it means something, Completed or finished before ("Watched 0×" mid-show reads as a bug).
 * - Dates: the first start and the last finish from History; a count with no dated finish says so, but only once
 *   History has fully loaded (`settled`), so a date still on its way isn't called unknown. */
export function personalRows(
  item: PersonalItem,
  history: { rows: HistoryRow[]; settled: boolean },
): { rows: PersonalRow[]; dates: DateRow[] } {
  const words = categoryFacts(item.category).words
  const { progress } = item
  const rows: PersonalRow[] = [
    { kind: 'rating', label: 'Rating' },
    { kind: 'revisit', label: words.revisit },
    ...(progress.kind === 'page' && (item.status !== 'queued' || progress.page > 0)
      ? [{ kind: 'page', label: 'Page' } as const]
      : []),
    ...(progress.kind === 'play'
      ? [{ kind: 'platform', label: 'Platform' } as const, { kind: 'playtime', label: 'Playtime' } as const]
      : []),
    ...(item.status === 'completed' || item.completions > 0 ? [{ kind: 'count', label: words.count } as const] : []),
  ]

  // History is newest first: the last start seen is the first one, the first finish seen the latest.
  let started: HistoryRow | undefined
  let finished: HistoryRow | undefined
  for (const row of history.rows) {
    const milestone = milestoneOf(row.change)
    if (milestone === 'started') started = row
    if (milestone === 'finished') finished ??= row
  }
  const date = (row: HistoryRow) => eventDate(row.at, row.precision)
  const dates: DateRow[] = [
    ...(started ? [{ label: 'Started', date: date(started) }] : []),
    ...(finished || (history.settled && item.completions > 0)
      ? [{ label: `Last ${words.count.toLowerCase()}`, date: finished ? date(finished) : null }]
      : []),
  ]
  return { rows, dates }
}
