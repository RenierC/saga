/** Legacy SQLite adapter for the shared Activity timeline presentation. */
import { useActivityLog } from '@/lib/queryhooks'
import type { ActivityEvent } from '@/lib/queryhooks'
import { useState } from 'react'
import { ActivityTimelineView } from './ActivityTimelineView'
export { ActivityTimelineView } from './ActivityTimelineView'

export function ActivityTimeline({ itemId, suppressAnimeProgress = false }: { itemId: string; suppressAnimeProgress?: boolean }) {
  const { data, isLoading, isError, refetch } = useActivityLog({ itemId, limit: 50 })
  const [expanded, setExpanded] = useState(false)
  const events: ActivityEvent[] = (data?.events ?? []).filter(event => !(suppressAnimeProgress && event.eventType === 'progressed' && event.payload?.category === 'anime'))
  return <ActivityTimelineView events={events} isLoading={isLoading} isError={isError} onRetry={() => { void refetch() }} expanded={expanded} onExpandedChange={setExpanded} />
}
