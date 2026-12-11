import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { ConvexError } from 'convex/values'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** A failed mutation's message when it is one of ours ("Title must be 1–500 characters", or a server's
 * `ConvexError` sentence such as "That date is in the future"), else `fallback`. Convex prefixes unexpected server
 * errors with "[CONVEX …]"; those never reach the user. */
export function errorText(cause: unknown, fallback: string) {
  if (cause instanceof ConvexError && typeof cause.data === 'string') return cause.data
  return cause instanceof Error && !cause.message.includes('[CONVEX') ? cause.message : fallback
}
