import { v } from 'convex/values'

export const CATEGORIES = ['anime', 'movies', 'series', 'books', 'games'] as const
export type Category = (typeof CATEGORIES)[number]
export const category = v.union(...CATEGORIES.map((c) => v.literal(c)))
