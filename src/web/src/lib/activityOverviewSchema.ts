// Replaced by live queries over the events log in milestone 4 step 4.
import { z } from 'zod'
const CategoryEnum = z.enum(['movies', 'books', 'series', 'anime', 'games'])

const boundary = z.string().datetime({ offset: true })
const periodFields = { from: boundary.optional(), to: boundary.optional(), category: CategoryEnum.optional() }
function validPeriod(value: { from?: string; to?: string }) {
  if ((value.from === undefined) !== (value.to === undefined)) return false
  return !value.from || !value.to || (Number.isFinite(Date.parse(value.from)) && Number.isFinite(Date.parse(value.to)) && Date.parse(value.from) < Date.parse(value.to))
}
export const ActivityOverviewQuerySchema = z.object({
  ...periodFields, offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(50).default(10),
}).refine(validPeriod, { message: 'from and to must be finite, ordered, and supplied together' })
export const ActivityOverviewTitleQuerySchema = z.object({
  ...periodFields, scope: z.enum(['all', 'activity', 'additions']).default('all'), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(100).default(25),
}).refine(validPeriod, { message: 'from and to must be finite, ordered, and supplied together' })
export const ActivityOverviewTitleParamSchema = z.object({ id: z.string().trim().min(1).max(200) })
export const ActivityOverviewRecordSchema = z.object({
  id: z.string(), recordedAt: z.string().nullable(), kind: z.enum(['progress', 'completion', 'status', 'reflection', 'rating', 'addition', 'correction']),
  description: z.string(), context: z.record(z.string(), z.unknown()).optional(),
})
const titleIdentity = {
  itemId: z.string(), title: z.string(), category: CategoryEnum, coverImage: z.string().nullable(),
  rating: z.number().min(0).max(10).nullable(), recordsEndpoint: z.string(),
}
export const ActivityOverviewTitleSchema = z.object({
  ...titleIdentity, records: z.array(ActivityOverviewRecordSchema), recordCount: z.number().int().nonnegative(),
  firstRecordedAt: z.string().nullable(), latestRecordedAt: z.string().nullable(),
  summary: z.string(), counts: z.record(z.string(), z.number().int().nonnegative()),
})
const appreciation = z.object({
  ratedCount: z.number().int().nonnegative(), unratedCount: z.number().int().nonnegative(), meanRating: z.number().nullable(),
  distribution: z.array(z.object({ rating: z.number().min(0).max(10), count: z.number().int().positive() })),
})
export const ActivityOverviewGenreSchema = z.object({
  genre: z.string(), titleCount: z.number().int().nonnegative(), appreciation,
  titles: z.array(z.object(titleIdentity)),
})
const titlePage = z.object({ total: z.number().int().nonnegative(), offset: z.number().int().nonnegative(), limit: z.number().int().positive(), hasMore: z.boolean(), titles: z.array(ActivityOverviewTitleSchema) })
export const ActivityOverviewSchema = z.object({
  period: z.object({ from: z.string().nullable(), to: z.string().nullable(), basis: z.literal('recordedAt'), category: CategoryEnum.nullable() }),
  totals: z.object({ progressRecords: z.number().int().nonnegative(), completionLogs: z.number().int().nonnegative(), completedStatusRecords: z.number().int().nonnegative(), episodeMarksAdded: z.number().int().nonnegative(), additions: z.number().int().nonnegative() }),
  appreciation, genreCoverage: z.object({ basis: z.literal('retained episode marks, completion evidence, and positive recorded positions'), eligibleTitleCount: z.number().int().nonnegative(), missingGenreTitleCount: z.number().int().nonnegative(), genres: z.array(ActivityOverviewGenreSchema) }),
  journal: titlePage, additions: titlePage,
})
export const ActivityOverviewTitleRecordsSchema = z.object({ itemId: z.string(), total: z.number().int().nonnegative(), offset: z.number().int().nonnegative(), limit: z.number().int().positive(), hasMore: z.boolean(), records: z.array(ActivityOverviewRecordSchema) })
export type ActivityOverviewQuery = z.infer<typeof ActivityOverviewQuerySchema>
export type ActivityOverviewTitleQuery = z.infer<typeof ActivityOverviewTitleQuerySchema>
export type ActivityOverview = z.infer<typeof ActivityOverviewSchema>
export type ActivityOverviewRecord = z.infer<typeof ActivityOverviewRecordSchema>
