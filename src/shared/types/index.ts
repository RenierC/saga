/**
 * Saga shared types — barrel re-export for backward compatibility.
 *
 * Import from here for all shared types across backend, CLI, and frontend.
 * For new code, prefer importing directly from the specific layer:
 *   import type { Item } from './domain'
 *   import { CreateItemSchema } from './api'
 *
 * Layout:
 *   domain/    — pure TypeScript types (Item, Category, Status, etc.)
 *   api/       — Zod schemas and HTTP request/response shapes
 */

// Re-export enums from domain/enums
export { CategoryEnum, StatusEnum, ExternalSourceEnum } from './domain/enums'

// Explicit type re-exports from domain (avoids tsc export * compatibility issue)
export type { Category, Status, ExternalSource, Item, ItemWithDetails, MovieDetails, BookDetails, SeriesDetails, AnimeDetails, GameDetails, SeriesProgress, BookProgress, AnimeProgress, ResolverDetails, ResolverResult, ExternalId } from './domain'

// Re-export everything from api (Zod schemas, validation helpers)
export * from './api'

// ─── Backward-compatibility re-exports ───────────────────────────────────────
// These re-exports from the old flat structure allow existing imports to keep working
// without requiring immediate updates across the codebase.

export {
  // API schemas
  CreateItemSchema,
  UpdateItemSchema,
  MovieDetailsSchema,
  BookDetailsSchema,
  SeriesDetailsSchema,
  AnimeDetailsSchema,
  GameDetailsSchema,
  SeriesProgressInputSchema,
  BookProgressInputSchema,
  AnimeProgressInputSchema,
  ExternalIdInputSchema,
  SearchQuerySchema,
  ResolveQuerySchema,
  ItemListQuerySchema,
  ItemIdParamSchema,
  // Derived types
  type CreateItemInput,
  type CreateItemRequest,
  type UpdateItemInput,
  type UpdateItemRequest,
  type ItemListQuery,
  type ItemIdParam,
  type MovieDetailsInput,
  type BookDetailsInput,
  type SeriesDetailsInput,
  type AnimeDetailsInput,
  type GameDetailsInput,
  type SearchQueryInput,
  type ResolveQueryInput,
  // Response types
  type ItemResponse,
  type ItemsListResponse,
  type SearchResult,
  type SearchResponse,
  type ResolveResult,
  type ResolveResponse,
  // Validation helpers
  formatZodIssues,
  validateCreateItem,
  validateUpdateItem,
  validateSeriesProgress,
  validateBookProgress,
  validateAnimeProgress,
  validateExternalId,
} from './api'

export * from './api/activityOverview'
