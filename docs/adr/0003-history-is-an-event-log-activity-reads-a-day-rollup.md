# History is an event log; Activity reads a day rollup

Every personal change is recorded as an **event** by one writer, and the item's state is kept alongside it, not rebuilt from events. Events are append-only with stated exceptions: undo deletes the event it reverses, removing a past date deletes that start or finish, a note's writing session replaces its one event, and removing an item removes its events. Activity never scans events: each mutation that records or removes an event recounts that item's **day** in a per-day rollup (at most 366 rows a year), so reading a year of Activity stays bounded.

## Considered Options

- **Derive Activity from events on read**: correct by construction, but a year of a busy library means thousands of reads per query in Convex.
- **Increment counters in the rollup**: cheaper writes, but undo and deletes then need exact reversal logic. Recounting the item's day from its events makes record, undo and delete the same operation.
- **Strictly immutable events with compensating entries**: an undone mistake would stay in History forever, which a personal tracker doesn't want.
