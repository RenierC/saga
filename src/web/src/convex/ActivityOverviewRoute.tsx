import { ConvexLayout as Layout } from './ConvexLayout'

// Placeholder: the overview is rebuilt as live queries over `events` in the next chunk of milestone 4.
export function ActivityOverviewRoute() {
  return <Layout convexBooks={{ itemCount: null, categoryCounts: {} }} overrideContent={<div className="flex h-full items-center justify-center p-6 text-center">
    <section className="max-w-md space-y-2"><h1 className="text-lg font-semibold">Activity</h1><p className="text-sm text-muted-foreground">The monthly overview is being rebuilt from the event log. Each item's own history still works.</p></section>
  </div>} />
}
