/**
 * Domain enums — shared enum types used across all layers.
 * Re-exported from domain/index.ts.
 */

import { z } from 'zod'

export const CategoryEnum = z.enum(['movies', 'books', 'series', 'anime', 'games'])
export const StatusEnum = z.enum(['watchlist', 'in_progress', 'completed', 'dropped', 'paused'])
export const ExternalSourceEnum = z.enum(['anilist', 'kitsu', 'openlibrary', 'tvmaze', 'omdb', 'cinemeta', 'rawg', 'steam'])

export type Category = z.infer<typeof CategoryEnum>
export type Status = z.infer<typeof StatusEnum>
export type ExternalSource = z.infer<typeof ExternalSourceEnum>