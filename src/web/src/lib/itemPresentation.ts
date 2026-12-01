// Labels stay as before the value rename; session 4 moves them to lib/status.ts.
export function formatStatusLabel(status: string) {
  return status === 'queued' ? 'watchlist' : status
}

export function isAnimeMovieFormat(value: unknown) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'movie'
}

export function formatCountLabel(value?: number | null, singular = 'item') {
  if (value == null) return null
  return `${value} ${singular}${value === 1 ? '' : 's'}`
}

export function formatSeriesStatusLabel(status?: string | null) {
  if (!status) return 'Unknown'
  return status
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

export function seriesStatusBadgeClass(status?: string | null) {
  const normalized = String(status ?? '').trim().toLowerCase()
  if (!normalized) return 'border-white/15 bg-white/10 text-foreground'
  if (['running', 'returning', 'ongoing', 'airing', 'in production'].includes(normalized)) {
    return 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
  }
  if (['ended', 'finished', 'completed'].includes(normalized)) {
    return 'border-slate-400/40 bg-slate-500/15 text-slate-200'
  }
  if (['cancelled', 'canceled', 'dropped'].includes(normalized)) {
    return 'border-rose-400/40 bg-rose-500/15 text-rose-200'
  }
  if (['paused', 'on hold', 'hiatus', 'stalled'].includes(normalized)) {
    return 'border-amber-400/40 bg-amber-500/15 text-amber-200'
  }
  return 'border-white/15 bg-white/10 text-foreground'
}



export function statusBadgeClass(status: string) {
  switch (status) {
    case 'queued':
      return 'border-amber-400/50 bg-amber-500 text-amber-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
    case 'active':
      return 'border-fuchsia-400/50 bg-fuchsia-600 text-fuchsia-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
    case 'completed':
      return 'border-emerald-500/50 bg-emerald-600 text-emerald-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
    case 'dropped':
      return 'border-rose-400/50 bg-rose-600 text-rose-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
    case 'paused':
      return 'border-yellow-400/50 bg-yellow-600 text-yellow-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
    default:
      return 'border-white/15 bg-white/10 text-foreground'
  }
}

export function formatRuntimeMinutes(runtime?: number | null) {
  if (!runtime && runtime !== 0) return null
  if (runtime < 60) return `${runtime}m`
  const hours = Math.floor(runtime / 60)
  const minutes = runtime % 60
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

export function formatTenPointRating(rating?: number | null) {
  if (rating == null) return null
  return `${rating}/10`
}
