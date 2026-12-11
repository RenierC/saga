import { describe, expect, it } from 'vitest'
import { getShelfViewKey } from './shelfContinuity'

describe('shelf view continuity identity', () => {
  it('uses effective filter and sort rather than query ordering', () => {
    expect(getShelfViewKey('anime', '?status=paused&sort=title')).toBe(
      getShelfViewKey('anime', '?sort=title&status=paused'),
    )
    expect(getShelfViewKey('anime', '')).toBe(getShelfViewKey('anime', '?sort=added&status='))
  })

  it('ignores unsupported filters, sorts and unrelated parameters', () => {
    expect(getShelfViewKey('anime', '?status=unknown&sort=unknown&extra=value')).toBe(getShelfViewKey('anime', ''))
  })

  it('separates library, category, selected filter and selected sort', () => {
    const views = [
      getShelfViewKey('anime', ''),
      getShelfViewKey('books', ''),
      getShelfViewKey('anime', '?status=paused'),
      getShelfViewKey('anime', '?status=completed'),
      getShelfViewKey('anime', '?sort=rating'),
      getShelfViewKey('anime', '?genre=Horror'),
      getShelfViewKey('anime', '?status=completed&revisit=1'),
      getShelfViewKey('all', ''),
    ]
    expect(new Set(views).size).toBe(views.length)
  })
})
