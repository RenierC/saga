import { v } from 'convex/values'

/** The only definition of item statuses, in lifecycle order. */
export const STATUSES = ['queued', 'active', 'paused', 'completed', 'dropped'] as const
export type Status = (typeof STATUSES)[number]
export const status = v.union(...STATUSES.map((s) => v.literal(s)))
export const isStatus = (value: unknown): value is Status => STATUSES.some((s) => s === value)
