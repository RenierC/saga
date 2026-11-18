import { describe, expect, it } from 'bun:test'
import { ActivityOverviewQuerySchema, ActivityOverviewTitleQuerySchema, ActivityOverviewSchema } from './activityOverview'

describe('activityOverview shared contract', () => {
  it('requires paired ordered ISO boundaries and applies pagination defaults', () => {
    expect(ActivityOverviewQuerySchema.safeParse({ from: '2026-01-01T00:00:00Z' }).success).toBe(false)
    expect(ActivityOverviewQuerySchema.safeParse({ from: '2026-01-01', to: '2026-02-01' }).success).toBe(false)
    expect(ActivityOverviewQuerySchema.safeParse({ from: '2026-02-01T00:00:00Z', to: '2026-01-01T00:00:00Z' }).success).toBe(false)
    expect(ActivityOverviewQuerySchema.parse({ category: 'books' })).toMatchObject({ offset: 0, limit: 10 })
    expect(ActivityOverviewTitleQuerySchema.parse({ from: '2026-01-01T00:00:00-04:00', to: '2026-02-01T00:00:00-04:00' }).offset).toBe(0)
  })
  it('validates the overview including zero rating and both title sections', () => {
    const page = { total: 0, offset: 0, limit: 10, hasMore: false, titles: [] }
    const result = ActivityOverviewSchema.safeParse({
      period: { from: null, to: null, basis: 'recordedAt', category: null },
      totals: { progressRecords: 0, completionLogs: 0, completedStatusRecords: 0, episodeMarksAdded: 0, additions: 0 },
      appreciation: { ratedCount: 1, unratedCount: 0, meanRating: 0, distribution: [{ rating: 0, count: 1 }] },
      genreCoverage: { basis: 'retained episode marks, completion evidence, and positive recorded positions', eligibleTitleCount: 0, missingGenreTitleCount: 0, genres: [] },
      journal: page, additions: page,
    })
    expect(result.success).toBe(true)
  })
})
