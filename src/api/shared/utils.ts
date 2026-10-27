/**
 * Shared utilities for the API layer.
 * All route handlers and services should import from here — not from each other.
 */

// ─── Title normalization ───────────────────────────────────────────────────────

/**
 * Normalize a title for fuzzy matching and duplicate detection.
 * Strips punctuation, lowercases, and collapses whitespace.
 */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.'']/g, '')
}

// ─── Time conversion ───────────────────────────────────────────────────────────

/**
 * Convert an ISO-8601 timestamp to Unix seconds.
 * Returns null if the string is null/undefined or unparseable.
 */
export function toUnixSeconds(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  return Math.floor(ms / 1000)
}
