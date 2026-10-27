/**
 * Frontend validation layer — re-exports Zod schemas and helpers from shared.
 *
 * Shared types live in the @saga/shared package and are consumed via its
 * public API exports. The frontend validation layer re-exports the same schemas
 * so existing component imports don't need to change.
 */

export {
  CategoryEnum,
  StatusEnum,
  ExternalSourceEnum,
  CreateItemSchema,
  UpdateItemSchema,
  MovieDetailsSchema,
  BookDetailsSchema,
  SeriesDetailsSchema,
  AnimeDetailsSchema,
  GameDetailsSchema,
  SearchQuerySchema,
} from '@saga/shared/types/api'

export type {
  CreateItemInput,
  UpdateItemInput,
  MovieDetailsInput,
  BookDetailsInput,
  SeriesDetailsInput,
  AnimeDetailsInput,
  GameDetailsInput,
  SearchQueryInput,
} from '@saga/shared/types/api'

export type {
  Category,
  Status,
  ExternalSource,
  ResolverDetails,
  ResolverResult,
} from '@saga/shared/types/domain'

export { formatZodIssues, validateCreateItem, validateUpdateItem } from '@saga/shared/types/api'
