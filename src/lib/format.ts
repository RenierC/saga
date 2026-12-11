/** "8h 34m", "8h", "34m": whole hours and minutes, never a decimal. */
export function playtimeText(minutes: number) {
  const whole = Math.round(minutes)
  const [h, m] = [Math.floor(whole / 60), whole % 60]
  return h && m ? `${h}h ${m}m` : m ? `${m}m` : `${h}h`
}

/** What a finish with no recorded date reads as (imported completions). */
export const DATES_UNKNOWN = 'dates unknown'

/** "4 Dec 2026". */
export const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** "4 Dec". */
export const dayDate = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** How far a date is known: to the day (the default), or only to the month or the year. */
export type Precision = 'month' | 'year' | undefined

/** A date as far as it is known: "4 Dec 2026" (or "4 Dec" with `short` and this year), "May 2019", "2019". */
export function eventDate(at: number, precision: Precision, { short = false } = {}) {
  const date = new Date(at)
  if (precision === 'year') return String(date.getFullYear())
  if (precision === 'month') return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  return short && date.getFullYear() === new Date().getFullYear() ? dayDate(at) : shortDate(at)
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}
