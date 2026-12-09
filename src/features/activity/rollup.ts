import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/_generated/api'
import { localDate } from './period'
import type { MonthGroup } from './PeriodTitles'

export type Day = FunctionReturnType<typeof api.activity.days>[number]

/** The distinct titles touched, grouped by a key of the day (a year, a month); groups with none are left out. */
function distinctBy<K>(days: Day[], key: (row: Day) => K) {
  const sets = new Map<K, Set<string>>()
  for (const row of days) {
    if (!row.touched.length) continue
    const set = sets.get(key(row)) ?? new Set<string>()
    for (const id of row.touched) set.add(id)
    sets.set(key(row), set)
  }
  return sets
}

/** Titles touched per day, keyed 'YYYY-MM-DD': what the heatmaps shade. Month and year rows ('2019-05', '2019')
 * match no day, so they shade nothing. */
export const perDay = (days: Day[]) => new Map(days.map((row) => [row.day, row.touched.length]))

/** The period in one line: distinct titles touched, episodes watched, finishes, titles added. */
export function totals(days: Day[]) {
  const titles = new Set(days.flatMap((row) => row.touched))
  return {
    titles: titles.size,
    episodes: days.reduce((sum, row) => sum + row.episodes, 0),
    finished: days.reduce((sum, row) => sum + row.finished, 0),
    added: days.reduce((sum, row) => sum + row.added, 0),
  }
}

/** Distinct titles touched in each calendar year. */
export function titlesPerYear(days: Day[]) {
  const sets = distinctBy(days, (row) => Number(row.day.slice(0, 4)))
  return new Map([...sets].map(([year, ids]) => [year, ids.size]))
}

/** The months that have titles touched, newest first, with each month's bounds for loading its titles. Titles
 * known only to the year come after that year's months, in a group of their own. */
export function monthGroups(days: Day[]): MonthGroup[] {
  const sets = distinctBy(days, (row) => row.day.slice(0, 7))
  return [...sets]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, ids]) => {
      if (key.length === 4) {
        const year = Number(key)
        return {
          key,
          label: `${key}, month unknown`,
          count: ids.size,
          span: { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() },
          yearOnly: true,
        }
      }
      const start = localDate(`${key}-01`)
      return {
        key,
        label: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        count: ids.size,
        span: { from: start.getTime(), to: new Date(start.getFullYear(), start.getMonth() + 1, 1).getTime() },
      }
    })
}

/** One day's bounds, for loading just that day's titles. */
export function daySpan(key: string) {
  const start = localDate(key)
  return { from: start.getTime(), to: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).getTime() }
}
