import { useState } from 'react'
import { useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { localKey, periodBounds } from '@/components/activityOverview/period'
import { ActivityOverviewPage, type ActivityFilters } from '@/pages/ActivityOverviewPage'
import { ConvexLayout as Layout } from './ConvexLayout'

/** Activity: the chosen period and category, read live from the event log. */
export function ActivityOverviewRoute() {
  const [filters, setFilters] = useState<ActivityFilters>(() => ({ mode: 'month', dateKey: localKey(new Date()), category: 'all' }))
  const { mode, dateKey, category } = filters
  const period = { ...periodBounds(mode, dateKey), ...(category === 'all' ? {} : { category }) }
  const overview = useQuery(api.activity.overview, period)
  const genres = useQuery(api.activity.genres, period)
  return <Layout convexBooks={{ itemCount: null, categoryCounts: {} }} overrideContent={
    <ActivityOverviewPage filters={filters} onFilters={change => setFilters(current => ({ ...current, ...change }))} overview={overview} genres={genres} />
  } />
}
