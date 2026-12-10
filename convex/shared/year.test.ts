import { expect, test } from 'vitest'
import { isYear } from './year'

test('a year is a whole number from -3000 to 2100', () => {
  for (const year of [-3000, -800, 0, 1799, 2100]) expect(isYear(year)).toBe(true)
  for (const year of [-3001, 2101, 1999.5, NaN, Infinity]) expect(isYear(year)).toBe(false)
})
