/**
 * ActivityTimeline — chronological event list for a single item.
 * Rendered as a compact event-type + timestamp list inside ItemDetailPage.
 */
import { useActivityLog } from '@/lib/queryhooks'
import type { ActivityEvent } from '@/lib/queryhooks'
import { useState } from 'react'

const EVENT_LABELS: Record<string, string> = {
  added_to_queue:   'Added to queue',
  removed_from_queue: 'Removed from queue',
  started:           'Started',
  progressed:        'Progress',
  completed:         'Completed',
  dropped:           'Dropped',
  paused:            'Paused',
  resumed:           'Resumed',
  rewatched:         'Rewatched',
  reread:           'Reread',
  replayed:         'Replayed',
  rated:            'Rated',
  rating_cleared:   'Rating cleared',
  note_added:       'Note added',
  note_edited:      'Note edited',
  note_deleted:     'Note deleted',
  tag_added:        'Tag added',
  tag_removed:      'Tag removed',
  cover_changed:     'Cover changed',
  revisit_toggled:  'Revisit toggled',
  status_changed:   'Status changed',
  visited:          'Visited',
  ordered:          'Ordered',
  consumed:         'Consumed',
  reordered:        'Reordered',
  session_logged:   'Session logged',
  playtime_adjusted: 'Playtime adjusted',
  achievement_unlocked: 'Achievement unlocked',
  platform_changed: 'Platform changed',
}

const EVENT_COLORS: Record<string, string> = Object.fromEntries(Object.keys(EVENT_LABELS).map(event => [event, `cmd-activity-event cmd-activity-event--${event}`]))
const PREVIEW_LIMIT = 5

function formatRelativeTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const mins = Math.floor(diff / 60_000)
  const hours = Math.floor(diff / 3_600_000)
  const days = Math.floor(diff / 86_400_000)

  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  if (hours < 24) return `${hours}h ago`
  if (days < 7) return `${days}d ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: days > 365 ? 'numeric' : undefined })
}

function formatPayload(eventType: string, payload: Record<string, unknown> | null): string | null {
  if (!payload) return null
  switch (eventType) {
    case 'progressed': {
      const trackingPayload = payload.payload as Record<string, unknown> | undefined
      const action = payload.trackingAction as string | undefined
      if (action && trackingPayload) {
        const episode = trackingPayload.episode
        const seasonKey = String(trackingPayload.seasonKey ?? '')
        const season = seasonKey.startsWith('s:') ? `S${seasonKey.slice(2)} ` : ''
        if (action === 'start_tracking') return 'Started an empty viewing'
        if (action === 'start_new_run') return 'Started a new viewing'
        if (action === 'activate_season') return `Activated ${String(trackingPayload.seasonKey ?? 'season')}`
        if (action === 'mark_only' || action === 'mark_next') return `Marked ${season}E${episode} watched`
        if (action === 'mark_through') return `Marked through ${season}E${episode}`
        if (action === 'unmark') return `Unmarked ${season}E${episode}`
        if (action === 'log_completion') return `Logged completion${payload.occurredAt == null ? ' · date unknown' : ''}`
        if (action === 'undo') return `Undid ${String(trackingPayload.targetType ?? 'tracking action').replace(/_/g, ' ')}`
        return 'Updated episode tracking'
      }
      const cat = payload.category as string
      if (cat === 'anime') return `Episode ${payload.episode ?? '?'}${payload.total != null ? ` / ${payload.total}` : ''}`
      if (cat === 'books') return payload.currentPage != null ? `Page ${payload.currentPage}${payload.totalPages != null ? ` / ${payload.totalPages}` : ''}` : `Chapter ${payload.chapter ?? '?'}${payload.total != null ? ` / ${payload.total}` : ''}`
      if (cat === 'series') return `S${payload.season ?? 1}:E${payload.episode ?? '?'}`
      if (cat === 'games') return payload.playtimeHours != null ? `${payload.playtimeHours}h played` : 'Played'
      if (cat === 'food') return [payload.restaurantName, payload.dishName].filter(Boolean).join(' — ') || 'Meal'
      if (cat === 'movies') return payload.runtimeMinutes != null ? `${payload.runtimeMinutes}min` : 'Watched'
      return null
    }
    case 'rated': return `★ ${payload.rating}/10`
    case 'status_changed': return `${payload.from ?? '?'} → ${payload.to ?? '?'}`
    case 'tag_added': return `+${payload.tag}`
    case 'tag_removed': return `−${payload.tag}`
    case 'note_added': return payload.contentLength != null ? `${payload.contentLength} chars` : null
    case 'note_edited': return 'Note updated'
    case 'revisit_toggled': return `${payload.prevRevisit ?? 'unset'} → ${payload.revisit}`
    case 'started': return payload.category as string
    case 'completed': return payload.category as string
    default: return null
  }
}

function EventRow({ event }: { event: ActivityEvent }) {
  const label = EVENT_LABELS[event.eventType] ?? event.eventType
  const color = EVENT_COLORS[event.eventType] ?? 'text-muted-foreground'
  const detail = formatPayload(event.eventType, event.payload)

  return (
    <div className="flex items-start gap-3 py-2">
      <span className={`text-[10px] font-medium capitalize mt-px shrink-0 ${color}`}>
        {label}
      </span>
      {detail && (
        <span className="text-[10px] text-muted-foreground truncate">
          {detail}
        </span>
      )}
      <span className="ml-auto text-[10px] text-muted-foreground/60 shrink-0">
        {formatRelativeTime(event.eventTime)}
      </span>
    </div>
  )
}

export function ActivityTimeline({ itemId, suppressAnimeProgress = false }: { itemId: string; suppressAnimeProgress?: boolean }) {
  const { data, isLoading, isError, refetch } = useActivityLog({ itemId, limit: 50 })
  const [expanded, setExpanded] = useState(false)

  if (isLoading) {
    return (
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Loading activity…</span>
      </div>
    )
  }

  if (isError) return <div role="alert" className="text-xs text-muted-foreground">Could not load activity. <button type="button" onClick={() => void refetch()}>Retry</button></div>

  const events = data?.events ?? []
  const visibleEvents = suppressAnimeProgress
    ? events.filter(event => !(event.eventType === 'progressed' && event.payload?.category === 'anime'))
    : events

  if (visibleEvents.length === 0) return null

  return (
    <div>
      <h2 className="cmd-detail-section-label">History</h2>
      {(expanded ? visibleEvents : visibleEvents.slice(0, PREVIEW_LIMIT)).map(event => (
        <EventRow key={event.id} event={event} />
      ))}
      {visibleEvents.length > PREVIEW_LIMIT && <button type="button" className="cmd-detail-disclosure" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Show less' : events.length === 50 ? 'View up to 50 recent entries' : 'View all'}</button>}
    </div>
  )
}
