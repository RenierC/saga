import { describe, expect, it } from 'vitest'
import { localDate, localKey, periodBounds, periodStart, shiftPeriod } from './period'

describe('local calendar periods', () => {
  it('starts weeks on Monday across years and shifts months without overflow', () => {
    expect(localKey(periodStart('week', localDate('2023-01-01')))).toBe('2022-12-26')
    expect(localKey(shiftPeriod('month', localDate('2024-01-31'), 1))).toBe('2024-02-01')
    expect(localKey(shiftPeriod('year', localDate('2024-02-29'), 1))).toBe('2025-01-01')
  })
  it('converts local boundaries to UTC rather than slicing UTC dates', () => {
    const bounds = periodBounds('week', '2024-03-10')
    expect(bounds.from).toBe(localDate('2024-03-04').toISOString())
    expect(bounds.to).toBe(localDate('2024-03-11').toISOString())
    expect(periodBounds('all', '2024-03-10')).toEqual({})
  })
})
