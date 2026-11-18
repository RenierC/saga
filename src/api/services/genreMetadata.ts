const GENRE_ALIASES = new Map<string, string>([
  ['sci-fi', 'Science Fiction'],
  ['sci fi', 'Science Fiction'],
  ['science-fiction', 'Science Fiction'],
  ['science fiction', 'Science Fiction'],
])

/** Normalize persisted JSON text or provider arrays without guessing missing genres. */
export function normalizeGenres(value: unknown): string[] {
  let candidate = value
  if (typeof candidate === 'string') {
    try { candidate = JSON.parse(candidate) as unknown } catch { return [] }
  }
  if (!Array.isArray(candidate)) return []

  const result: string[] = []
  const seen = new Set<string>()
  for (const entry of candidate) {
    if (typeof entry !== 'string') continue
    const label = entry.trim()
    if (!label) continue
    const normalized = GENRE_ALIASES.get(label.toLocaleLowerCase()) ?? label
    const key = normalized.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}
