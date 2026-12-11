// Bounds checks shared by all public functions. Public functions are callable
// without the UI, so every user-supplied value goes through one of these.

import { ConvexError } from 'convex/values'
import { normalizeGenres } from './genres'
import { isYear, YEAR_PROBLEM } from './year'

/** A value that passes its check, or null: a provider field that fails validation is skipped, never fatal. */
export function lenient<T>(check: () => T): T | null {
  try {
    return check()
  } catch {
    return null
  }
}

/** Rejects with a sentence meant for the person. A `ConvexError`, so it reaches the UI (`errorText`) and the agent
 * CLI as written; a plain `Error` arrives as "Server Error". Internal invariants (the UI never sends that) stay plain
 * `Error`s. */
export function fail(message: string): never {
  throw new ConvexError(message)
}

export function title(value: string) {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 500) fail('Title must be 1–500 characters')
  return trimmed
}

export function year(value: number | null) {
  if (value !== null && !isYear(value)) fail(YEAR_PROBLEM)
  return value
}

export function rating(value: number | null) {
  if (value !== null && (!Number.isInteger(value) || value < 0 || value > 10))
    fail('Rating must be a whole number from 0 to 10')
  return value
}

export function count(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 100_000) fail('Count must be a whole number of zero or more')
  return value
}

export function note(value: string) {
  if (value.length > 20_000) fail('Note is too long')
  return value
}

export function description(value: string | null) {
  const trimmed = value?.trim() || null
  if (trimmed && trimmed.length > 10_000) fail('Description is too long')
  return trimmed
}

export function genres(values: string[]) {
  if (values.length > 50 || values.some((g) => g.length > 100)) fail('Too many or too long genres')
  return normalizeGenres(values)
}

export function pageSize(numItems: number, max = 100) {
  if (!Number.isSafeInteger(numItems) || numItems < 1 || numItems > max) fail(`Page size must be 1–${max}`)
}

export function source<T extends { provider: string; id: string; url?: string }>(value: T): T {
  if (!value.provider || value.provider.length > 50 || !value.id || value.id.length > 200)
    fail('Invalid provider source')
  if (value.url !== undefined) httpsUrl(value.url)
  return value
}

export function httpsUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    fail('Enter a valid HTTPS URL')
  }
  if (url.protocol !== 'https:' || url.username || url.password || value.length > 2000)
    fail('URL must be HTTPS, without credentials')
  return value
}

/** Free-text and numeric fields inside `details`: short strings, finite non-negative numbers. */
export function details<T extends { category: string }>(value: T): T {
  for (const [key, field] of Object.entries(value)) {
    if (key === 'category') continue
    if (typeof field === 'string' && field.length > 500) fail(`${key} is too long`)
    if (typeof field === 'number' && (!Number.isFinite(field) || field < 0 || field > 1_000_000))
      fail(`${key} is out of range`)
  }
  return value
}

export function page(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 100_000) fail('Page must be a whole number of zero or more')
  return value
}

export function playtimeMinutes(value: number | null) {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > 6_000_000))
    fail('Playtime must be a whole number of minutes, up to 100,000 hours')
  return value
}

export function playedOn(value: string | null) {
  const trimmed = value?.trim() || null
  if (trimmed && trimmed.length > 100) fail('Played on is too long')
  return trimmed
}

export function episode(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 10_000)
    fail('Episode must be a whole number from 1 to 10,000')
  return value
}

export function season(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1_000) fail('Season must be a whole number from 1 to 1,000')
  return value
}

export function providerRating<T extends { label: string; value: number } | null>(value: T): T {
  if (
    value &&
    (!value.label || value.label.length > 50 || !Number.isFinite(value.value) || value.value < 0 || value.value > 10)
  )
    fail('Invalid provider rating')
  return value
}
