export type RunMode = 'plan' | 'apply'
export type BaselineArgs = { source: string; endpoint: string; mode: RunMode; confirmedTaskOwned: boolean; confirmedResume: boolean; reviewedJumanjiId?: string }

export function parseBaselineArgs(argv: string[]): BaselineArgs {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--plan' || arg === '--apply' || arg === '--confirm-task-owned-demo' || arg === '--confirm-baseline-resume') {
      if (flags.has(arg)) throw new Error(`Duplicate argument: ${arg}`)
      flags.add(arg)
    } else if (arg === '--source' || arg === '--endpoint' || arg === '--review-jumanji-id') {
      if (values.has(arg) || !argv[i + 1] || argv[i + 1]!.startsWith('--')) throw new Error(`Expected one value after ${arg}`)
      values.set(arg, argv[++i]!)
    } else throw new Error(`Unknown argument: ${arg}`)
  }
  if (flags.has('--plan') === flags.has('--apply')) throw new Error('Choose exactly one of --plan or --apply.')
  const source = values.get('--source')
  const endpoint = values.get('--endpoint')
  if (!source || !endpoint) throw new Error('Usage: --source ABSOLUTE_SOURCE --endpoint http://127.0.0.1:3210 --confirm-task-owned-demo --plan|--apply')
  if (endpoint !== 'http://127.0.0.1:3210') throw new Error('Expected the explicit Saga local demo endpoint http://127.0.0.1:3210; refusing other targets.')
  if (!flags.has('--confirm-task-owned-demo')) throw new Error('Confirm that this is the approved, task-owned disposable demo source with --confirm-task-owned-demo.')
  if (flags.has('--confirm-baseline-resume') && !flags.has('--apply')) throw new Error('--confirm-baseline-resume is only valid with --apply.')
  const reviewedJumanjiId = values.get('--review-jumanji-id')
  if (flags.has('--apply') && !reviewedJumanjiId) throw new Error('Applying requires --review-jumanji-id copied exactly from a reviewed live plan result for Jumanji (1995).')
  if (flags.has('--plan') && reviewedJumanjiId) throw new Error('--review-jumanji-id is only valid with --apply; first inspect the live plan result.')
  return { source, endpoint, mode: flags.has('--plan') ? 'plan' : 'apply', confirmedTaskOwned: true, confirmedResume: flags.has('--confirm-baseline-resume'), ...(reviewedJumanjiId ? { reviewedJumanjiId } : {}) }
}

export function normalizeTitle(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function selectExactCandidate<T extends { title: string; year?: number | null }>(rows: T[], wanted: string, qualifier?: { year: number }): T {
  const exact = rows.filter(row => normalizeTitle(row.title) === normalizeTitle(wanted) && (qualifier === undefined || row.year === qualifier.year))
  if (exact.length !== 1) throw new Error(`Expected one live provider result exactly matching “${wanted}”${qualifier ? ` (${qualifier.year})` : ''}; found ${exact.length}.`)
  return exact[0]!
}

export type ExistingIdentity = { category: string; title: string; provider: string | null; providerId: string | null }
export type ExpectedIdentity = { category: string; title: string; provider: string; providerId: string }

/** Existing rows may only be a subset of this run's stable category/provider identities. */
export function assertResumeSafe(existing: ExistingIdentity[], expected: ExpectedIdentity[]): void {
  const keyOf = (row: ExistingIdentity | ExpectedIdentity) => `${row.category}\u0000${normalizeTitle(row.title)}\u0000${row.provider ?? ''}\u0000${row.providerId ?? ''}`
  const keys = new Set(expected.map(keyOf))
  const seen = new Set<string>()
  for (const row of existing) {
    const key = keyOf(row)
    if (!keys.has(key) || seen.has(key)) throw new Error('Demo is not empty and contains data outside this baseline; refusing to modify it.')
    seen.add(key)
  }
}

export type PersonalBaselineState = { status?: string; rating?: number | null; note?: string; consumptionCount?: number | null; page?: number }
export function assertBaselinePersonalState(category: string, item: PersonalBaselineState, role: 'untouched' | 'exercised', title: string): void {
  const note = role === 'exercised' ? `Illustrative demo note for ${title}; not personal data.` : ''
  const allowed = <T>(value: T | undefined, values: T[]) => values.some(candidate => Object.is(candidate, value))
  if (!allowed(item.note, ['', note]) || !allowed(item.status, role === 'untouched' ? ['watchlist'] : ['watchlist', 'in_progress']) || !allowed(item.rating, [null, ...(role === 'exercised' ? [8] : [])])) {
    throw new Error(`Existing ${category} ${title} has conflicting personal fields; refusing to overwrite them.`)
  }
  if (category === 'books' && (!allowed(item.page, [undefined, ...(role === 'exercised' ? [1] : [])]) || !allowed(item.consumptionCount, [null]))) {
    throw new Error(`Existing book ${title} has conflicting reading progress; refusing to overwrite it.`)
  }
  if (category === 'movies' && !allowed(item.consumptionCount, [0, ...(role === 'exercised' ? [1] : [])])) {
    throw new Error(`Existing movie ${title} has conflicting viewing count; refusing to overwrite it.`)
  }
}

export type AnimeProviderDetails = { description: string | null; totalEpisodes: number | null; animeType: string | null; airingStatus: string | null }
export function validateAnimeProviderDetails(value: unknown): AnimeProviderDetails {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Kitsu returned invalid anime details.')
  const row = value as Record<string, unknown>
  const fields = ['description', 'totalEpisodes', 'animeType', 'airingStatus']
  if (Object.keys(row).length !== fields.length || fields.some(field => !Object.prototype.hasOwnProperty.call(row, field))) throw new Error('Kitsu anime details do not match the create contract.')
  if (!(row.description === null || typeof row.description === 'string') || !(row.totalEpisodes === null || Number.isSafeInteger(row.totalEpisodes) && (row.totalEpisodes as number) >= 0) || !(row.animeType === null || typeof row.animeType === 'string') || !(row.airingStatus === null || typeof row.airingStatus === 'string')) throw new Error('Kitsu anime details do not match the create contract.')
  return { description: row.description as string | null, totalEpisodes: row.totalEpisodes as number | null, animeType: row.animeType as string | null, airingStatus: row.airingStatus as string | null }
}
