import { describe, expect, it } from 'vitest'
import { playtimeText } from './format'

describe('playtimeText', () => {
  it('shows whole hours and minutes, never a decimal', () => {
    expect(playtimeText(514)).toBe('8h 34m')
    expect(playtimeText(9.07 * 60)).toBe('9h 4m')
    expect(playtimeText(480)).toBe('8h')
    expect(playtimeText(34)).toBe('34m')
  })
})
