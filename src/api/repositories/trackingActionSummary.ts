type ActionSummaryRow = {
  actionId: string
  type: string
  revision: number
  reversesActionId: string | null
}

/** Rows must belong to one item: action IDs are only unique within that item. */
export function summarizeTrackingCompletions<T extends ActionSummaryRow>(actions: readonly T[]) {
  const reversed = new Set(actions.flatMap(action => action.reversesActionId ? [action.reversesActionId] : []))
  let count = 0
  let latest: T | undefined
  for (const action of actions) {
    if (action.type !== 'log_completion' || reversed.has(action.actionId)) continue
    count++
    if (!latest || action.revision > latest.revision) latest = action
  }
  return { count, latest }
}
