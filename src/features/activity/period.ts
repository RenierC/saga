export type PeriodMode = 'week' | 'month' | 'year' | 'all'

export function localKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function localDate(key: string) {
  // A missing part is NaN, so a key that isn't YYYY-MM-DD makes an Invalid Date.
  const [year = NaN, month = NaN, day = NaN] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

export function periodStart(mode: PeriodMode, date: Date) {
  if (mode === 'week') return addDays(date, -((date.getDay() + 6) % 7))
  if (mode === 'month') return new Date(date.getFullYear(), date.getMonth(), 1)
  if (mode === 'year') return new Date(date.getFullYear(), 0, 1)
  return date
}

export function shiftPeriod(mode: PeriodMode, date: Date, amount: number) {
  const start = periodStart(mode, date)
  if (mode === 'week') return addDays(start, amount * 7)
  if (mode === 'month') return new Date(start.getFullYear(), start.getMonth() + amount, 1)
  if (mode === 'year') return new Date(start.getFullYear() + amount, 0, 1)
  return start
}

export function periodBounds(mode: PeriodMode, key: string) {
  if (mode === 'all') return {}
  const start = periodStart(mode, localDate(key))
  return { from: start.getTime(), to: shiftPeriod(mode, start, 1).getTime() }
}

export function periodLabel(mode: PeriodMode, key: string) {
  const start = periodStart(mode, localDate(key))
  if (mode === 'week')
    return `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} – ${addDays(start, 6).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
  if (mode === 'month') return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return String(start.getFullYear())
}
