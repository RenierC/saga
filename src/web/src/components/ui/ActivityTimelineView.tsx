import { formatStatusLabel } from '@/lib/itemPresentation'
export type ActivityViewEvent = { id: string; itemId: string; eventType: string; eventTime: string; payload: Record<string, unknown> | null; source: string; sourceId: string | null; createdAt: string }

const EVENT_LABELS: Record<string, string> = {
  item_added: 'Added to library',
  details_edited: 'Details updated',
  reading_position_changed: 'Reading position changed',
  rating_changed: 'Rated',
  revisit_changed: 'Revisit preference changed',
  note_removed: 'Note removed',
  read_count_corrected: 'Read count corrected',
  episode_marked: 'Episode marked',
  episodes_marked_through: 'Episodes marked',
  episode_unmarked: 'Episode unmarked',
  series_season_activated: 'Season activated',
  completion_logged: 'Completion logged',
  completion_count_corrected: 'Completion count corrected',
  action_reversed: 'Action undone',
  viewing_run_started: 'Viewing started',
  created:            'Added to library',
  read_logged:        'Read logged',
  count_corrected:    'Read count corrected',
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
    case 'episode_marked':
    case 'episodes_marked_through':
    case 'episode_unmarked':
    case 'series_season_activated':
    case 'completion_logged':
    case 'completion_count_corrected':
    case 'action_reversed':
    case 'viewing_run_started':
    case 'reading_position_changed':
    case 'progressed': {
      const trackingPayload = payload.payload as Record<string, unknown> | undefined
      const action = payload.trackingAction as string | undefined
      if (action && trackingPayload) {
        const episode = trackingPayload.episode
        const seasonKey = String(trackingPayload.seasonKey ?? '')
        const season = seasonKey.startsWith('s:') ? `S${seasonKey.slice(2)} ` : ''
        if (action === 'start_tracking') return 'Started an empty viewing'
        if (action === 'start_new_run') return 'Started a new viewing'
        if (action === 'activate_season') return season ? `Activated ${season.trim()}` : 'Activated season'
        if (action === 'mark_only' || action === 'mark_next') return `Marked ${season}E${episode} watched`
        if (action === 'mark_through') return `Marked through ${season}E${episode}`
        if (action === 'unmark') return `Unmarked ${season}E${episode}`
        if (action === 'log_completion') return `Logged completion${payload.occurredAt == null ? ' · date unknown' : ''}`
        if (action === 'correct_count') return trackingPayload.value == null ? 'Total set to unknown' : `Total set to ${trackingPayload.value}`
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
    case 'rating_changed':
    case 'rated': return `★ ${payload.rating}/10`
    case 'rating_cleared': return null
    case 'read_logged': return typeof payload.detail === 'string' ? payload.detail : payload.total != null ? `Total ${payload.total}` : null
    case 'read_count_corrected':
    case 'count_corrected': return `${payload.from ?? 'unknown'} → ${payload.to ?? 'unknown'}`
    case 'status_changed': return `${payload.from ? formatStatusLabel(String(payload.from)) : '?'} → ${payload.to ? formatStatusLabel(String(payload.to)) : '?'}`
    case 'revisit_changed': return `${payload.prevRevisit ?? 'unset'} → ${payload.revisit ?? 'unset'}`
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

function EventRow({ event }: { event: ActivityViewEvent }) {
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

export function ActivityTimelineView({ events, isLoading, isError, onRetry, expanded, onExpandedChange, hasMore = false, onLoadMore }: {
  events: ActivityViewEvent[]
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  hasMore?: boolean
  onLoadMore?: () => void
}) {
  if (isLoading) {
    return (
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Loading activity…</span>
      </div>
    )
  }

  if (isError) return <div role="alert" className="text-xs text-muted-foreground">Could not load activity. <button type="button" onClick={onRetry}>Retry</button></div>
  if (events.length === 0) return null

  return (
    <div>
      <h2 className="cmd-detail-section-label">History</h2>
      {(expanded ? events : events.slice(0, PREVIEW_LIMIT)).map(event => (
        <EventRow key={event.id} event={event} />
      ))}
      {events.length > PREVIEW_LIMIT && <button type="button" className="cmd-detail-disclosure" aria-expanded={expanded} onClick={() => onExpandedChange(!expanded)}>{expanded ? 'Show less' : events.length === 50 ? 'View up to 50 recent entries' : 'View all'}</button>}
      {expanded && hasMore && onLoadMore && <button type="button" className="cmd-detail-disclosure" onClick={onLoadMore}>Load older history</button>}
    </div>
  )
}
