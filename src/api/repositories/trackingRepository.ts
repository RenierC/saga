import { nanoid } from 'nanoid'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index'
import { animeProgress, episodeMarks, items, seriesProgress, trackingActions, trackingRuns, trackingState } from '../../db/schema'
import type { EpisodicTrackingProjection, TrackingActionReceipt } from '@saga/shared/types/domain'
import type { TrackingCommandSchema } from '@saga/shared/types/api'
import { z } from 'zod'
import { activityLogRepository } from './activityLogRepository'
import { summarizeTrackingCompletions } from './trackingActionSummary'

export type TrackingCommand = z.infer<typeof TrackingCommandSchema>

export class TrackingConflictError extends Error { constructor(message = 'Tracking state changed; refresh and retry') { super(message) } }
export class TrackingNotFoundError extends Error { constructor(message = 'Item not found') { super(message) } }
export class TrackingCategoryError extends Error { constructor(message = 'Tracking is available for series and anime items') { super(message) } }

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`
  return JSON.stringify(value)
}

function seasonKey(category: 'series' | 'anime', season: number): string {
  return category === 'anime' ? 'anime:main' : `s:${season}`
}

function mapReceipt(row: typeof trackingActions.$inferSelect): TrackingActionReceipt {
  return {
    id: row.id, actionId: row.actionId, type: row.type, revision: row.revision,
    recordedAt: row.recordedAt, occurredAt: row.occurredAt,
    payload: JSON.parse(row.payload) as Record<string, unknown>, reversesActionId: row.reversesActionId,
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export class TrackingRepository {
  get(itemId: string): EpisodicTrackingProjection {
    const item = db.select().from(items).where(eq(items.id, itemId)).get()
    if (!item) throw new TrackingNotFoundError()
    if (item.category !== 'series' && item.category !== 'anime') throw new TrackingCategoryError()
    const state = db.select().from(trackingState).where(eq(trackingState.itemId, itemId)).get()
    const runs = db.select().from(trackingRuns).where(eq(trackingRuns.itemId, itemId)).orderBy(desc(trackingRuns.sequence)).all()
    const active = state ? runs.find(run => run.id === state.activeRunId) ?? null : null
    const marks = active ? db.select().from(episodeMarks).where(eq(episodeMarks.runId, active.id)).all() : []
    const currentSeasonKey = active?.activeSeasonKey ?? (item.category === 'anime' ? 'anime:main' : 's:1')
    const activeMarks = marks.filter(mark => mark.seasonKey === currentSeasonKey).map(mark => mark.episodeNumber).sort((a, b) => a - b)
    let frontier = 0
    for (const episode of activeMarks) { if (episode === frontier + 1) frontier++; else if (episode > frontier + 1) break }
    const actions = db.select().from(trackingActions).where(eq(trackingActions.itemId, itemId)).orderBy(trackingActions.revision).all()
    const explicitCompletionCount = summarizeTrackingCompletions(actions).count
    const baseline = state?.completionBaseline ?? null
    return {
      tracked: Boolean(state), category: item.category,
      revision: state?.revision ?? 0,
      activeRun: active ? { id: active.id, sequence: active.sequence, startedAt: active.startedAt, activeSeasonKey: active.activeSeasonKey } : null,
      runs: runs.map(run => ({ id: run.id, sequence: run.sequence, startedAt: run.startedAt, endedAt: run.endedAt, active: run.id === active?.id })),
      marks: marks.map(mark => ({ seasonKey: mark.seasonKey, episodeNumber: mark.episodeNumber })).sort((a, b) => a.seasonKey.localeCompare(b.seasonKey) || a.episodeNumber - b.episodeNumber),
      watchedCount: activeMarks.length, frontier,
      legacyPosition: state ? (state.legacySeason === null && state.legacyEpisode === null ? null : { season: state.legacySeason, episode: state.legacyEpisode }) : this.readLegacyPosition(item.category, itemId),
      completionCount: baseline === null ? null : baseline + explicitCompletionCount,
      explicitCompletionCount,
      actions: actions.map(mapReceipt),
    }
  }

  private readLegacyPosition(category: string, itemId: string): { season: number | null; episode: number | null } | null {
    if (category === 'series') {
      const row = db.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
      return row ? { season: row.season, episode: row.episode } : null
    }
    const row = db.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
    return row ? { season: null, episode: row.episode } : null
  }

  command(itemId: string, command: TrackingCommand): { projection: EpisodicTrackingProjection; action: TrackingActionReceipt; replayed: boolean } {
    const fingerprintData = { ...command, actionId: undefined, expectedRevision: undefined }
    const fingerprint = canonical(fingerprintData)
    const now = new Date().toISOString()
    const result = db.transaction((tx): { actionId: string; replayed: boolean } => {
      const item = tx.select().from(items).where(eq(items.id, itemId)).get()
      if (!item) throw new TrackingNotFoundError()
      if (item.category !== 'series' && item.category !== 'anime') throw new TrackingCategoryError()
      let state = tx.select().from(trackingState).where(eq(trackingState.itemId, itemId)).get()
      const existing = tx.select().from(trackingActions).where(and(eq(trackingActions.itemId, itemId), eq(trackingActions.actionId, command.actionId))).get()
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw new TrackingConflictError('Action ID was already used for a different command')
        return { actionId: existing.actionId, replayed: true }
      }
      if ((state?.revision ?? 0) !== command.expectedRevision) throw new TrackingConflictError()
      if (state && command.type === 'start_tracking') throw new TrackingConflictError('Tracking has already started')

      const category = item.category as 'series' | 'anime'
      if (!state && !['start_tracking', 'mark_next', 'mark_only', 'mark_through', 'activate_season', 'log_completion'].includes(command.type)) {
        throw new TrackingConflictError('Tracking has not started')
      }
      const initializing = !state && command.type !== 'start_tracking'
      let preserveLegacyPosition = false
      if (!state && command.type !== 'start_tracking') {
        const legacy = category === 'series'
          ? tx.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
          : tx.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
        preserveLegacyPosition = Boolean(legacy)
        const runId = nanoid()
        const activeSeasonKey = category === 'anime' ? 'anime:main' : 's:1'
        tx.insert(trackingRuns).values({ id: runId, itemId, sequence: 1, startedAt: now, activeSeasonKey }).run()
        tx.insert(trackingState).values({ itemId, activeRunId: runId, revision: 0, legacySeason: category === 'series' && legacy && 'season' in legacy ? legacy.season : null, legacyEpisode: legacy?.episode ?? null, completionBaseline: item.consumptionCount }).run()
        state = tx.select().from(trackingState).where(eq(trackingState.itemId, itemId)).get()!
      }
      let currentRun = state ? tx.select().from(trackingRuns).where(eq(trackingRuns.id, state.activeRunId)).get() : undefined
      let runId = currentRun?.id ?? ''
      let revision = (state?.revision ?? 0) + 1
      let payload: Record<string, unknown> = {}
      let occurredAt = command.occurredAt ?? null
      let reversesActionId: string | null = null
      const actionType = command.type

      if (command.type === 'start_tracking') {
        const legacy = category === 'series'
          ? tx.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
          : tx.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
        runId = nanoid()
        const startSeason = category === 'anime' ? 'anime:main' : 's:1'
        const legacySeason = legacy && 'season' in legacy ? legacy.season : null
        tx.insert(trackingRuns).values({ id: runId, itemId, sequence: 1, startedAt: now, activeSeasonKey: startSeason }).run()
        tx.insert(trackingState).values({ itemId, activeRunId: runId, revision, legacySeason: category === 'series' ? legacySeason : null, legacyEpisode: legacy?.episode ?? null, completionBaseline: item.consumptionCount }).run()
        if (!legacy) this.writeCompatibilityProgress(tx, category, itemId, startSeason, 0, now)
        payload = { legacyPosition: category === 'series' ? { season: legacySeason, episode: legacy?.episode ?? null } : { episode: legacy?.episode ?? null }, completionBaseline: item.consumptionCount }
      } else if (command.type === 'start_new_run') {
        const oldRun = currentRun!
        const sequence = tx.select().from(trackingRuns).where(eq(trackingRuns.itemId, itemId)).all().reduce((max, row) => Math.max(max, row.sequence), 0) + 1
        const newId = nanoid()
        tx.update(trackingRuns).set({ endedAt: now }).where(eq(trackingRuns.id, oldRun.id)).run()
        tx.insert(trackingRuns).values({ id: newId, itemId, sequence, startedAt: now, activeSeasonKey: category === 'anime' ? 'anime:main' : 's:1' }).run()
        this.writeCompatibilityProgress(tx, category, itemId, category === 'anime' ? 'anime:main' : 's:1', 0, now)
        runId = newId
        payload = { previousRunId: oldRun.id, previousSeasonKey: oldRun.activeSeasonKey }
        tx.update(trackingState).set({ activeRunId: newId, revision }).where(eq(trackingState.itemId, itemId)).run()
        currentRun = tx.select().from(trackingRuns).where(eq(trackingRuns.id, newId)).get()
      } else if (command.type === 'activate_season') {
        const key = seasonKey(category, command.season)
        if (category === 'anime' && command.season !== 1) throw new TrackingCategoryError('Anime uses one selected-record sequence')
        payload = { from: currentRun!.activeSeasonKey, seasonKey: key }
        tx.update(trackingRuns).set({ activeSeasonKey: key }).where(eq(trackingRuns.id, runId)).run()
        if (!initializing || !preserveLegacyPosition) this.writeCompatibilityProgress(tx, category, itemId, key, this.frontier(tx, runId, key), now)
      } else if (command.type === 'mark_only' || command.type === 'mark_next' || command.type === 'mark_through' || command.type === 'unmark') {
        if (category === 'anime' && command.type !== 'mark_next' && command.season !== 1) throw new TrackingCategoryError('Anime uses one selected-record sequence')
        const key = command.type === 'mark_next' ? currentRun!.activeSeasonKey : seasonKey(category, command.season)
        const present = new Set(tx.select().from(episodeMarks).where(and(eq(episodeMarks.runId, runId), eq(episodeMarks.seasonKey, key))).all().map(row => row.episodeNumber))
        const additions: number[] = []
        const removals: number[] = []
        const episode = command.type === 'mark_next' ? this.frontier(tx, runId, key) + 1 : command.episode
        if (command.type === 'mark_only' || command.type === 'mark_next') { if (!present.has(episode)) additions.push(episode) }
        if (command.type === 'mark_through') { for (let number = 1; number <= command.episode; number++) if (!present.has(number)) additions.push(number) }
        if (command.type === 'unmark' && present.has(command.episode)) removals.push(command.episode)
        if (additions.length) tx.insert(episodeMarks).values(additions.map(episodeNumber => ({ runId, seasonKey: key, episodeNumber }))).run()
        if (removals.length) tx.delete(episodeMarks).where(and(eq(episodeMarks.runId, runId), eq(episodeMarks.seasonKey, key), inArray(episodeMarks.episodeNumber, removals))).run()
        payload = { seasonKey: key, episode, additions, removals }
        if ((!initializing || !preserveLegacyPosition) && key === currentRun!.activeSeasonKey) this.writeCompatibilityProgress(tx, category, itemId, key, this.frontier(tx, runId, key), now)
      } else if (command.type === 'log_completion') {
        occurredAt = command.occurredAt === undefined ? now : command.occurredAt
        payload = { occurrence: occurredAt === null ? 'unknown' : 'just_finished_or_specified', completion: true }
      } else if (command.type === 'undo') {
        const target = tx.select().from(trackingActions).where(and(eq(trackingActions.itemId, itemId), eq(trackingActions.actionId, command.targetActionId))).get()
        if (!target || target.reversesActionId !== null || target.type === 'undo') throw new TrackingConflictError('Undo target is unavailable')
        if (target.type === 'log_completion') {
          const actions = tx.select().from(trackingActions).where(eq(trackingActions.itemId, itemId)).all()
          const later = summarizeTrackingCompletions(actions).latest
          if (later?.actionId !== target.actionId) throw new TrackingConflictError('Only the latest completion can be undone')
        } else if (target.type === 'start_new_run') {
          const runActions = tx.select().from(trackingActions).where(eq(trackingActions.runId, runId)).all()
          if (runId !== target.runId || runActions.some(row => row.actionId !== target.actionId && row.type !== 'undo')) throw new TrackingConflictError('This viewing has changed and cannot be undone safely')
          const targetPayload = JSON.parse(target.payload) as { previousRunId: string }
          const previousRun = tx.select().from(trackingRuns).where(eq(trackingRuns.id, targetPayload.previousRunId)).get()
          tx.update(trackingRuns).set({ endedAt: null }).where(eq(trackingRuns.id, targetPayload.previousRunId)).run()
          tx.update(trackingState).set({ activeRunId: targetPayload.previousRunId, revision }).where(eq(trackingState.itemId, itemId)).run()
          tx.update(trackingRuns).set({ endedAt: now }).where(eq(trackingRuns.id, runId)).run()
          if (previousRun) this.writeCompatibilityProgress(tx, category, itemId, previousRun.activeSeasonKey, this.frontier(tx, previousRun.id, previousRun.activeSeasonKey), now)
        } else if (target.type === 'mark_only' || target.type === 'mark_next' || target.type === 'mark_through' || target.type === 'unmark') {
          const p = JSON.parse(target.payload) as { seasonKey: string; additions: number[]; removals: number[] }
          const laterSeasonEdit = tx.select().from(trackingActions).where(and(eq(trackingActions.runId, runId), inArray(trackingActions.type, ['mark_only', 'mark_next', 'mark_through', 'unmark']))).all()
            .some(row => row.revision > target.revision && (JSON.parse(row.payload) as { seasonKey?: string }).seasonKey === p.seasonKey)
          if (laterSeasonEdit) throw new TrackingConflictError('This season changed after the action; Undo was declined')
          const current = new Set(tx.select().from(episodeMarks).where(and(eq(episodeMarks.runId, runId), eq(episodeMarks.seasonKey, p.seasonKey))).all().map(row => row.episodeNumber))
          if (p.additions.some(number => !current.has(number)) || p.removals.some(number => current.has(number))) throw new TrackingConflictError('Episode marks changed after this action')
          if (p.additions.length) tx.delete(episodeMarks).where(and(eq(episodeMarks.runId, runId), eq(episodeMarks.seasonKey, p.seasonKey), inArray(episodeMarks.episodeNumber, p.additions))).run()
          if (p.removals.length) tx.insert(episodeMarks).values(p.removals.map(episodeNumber => ({ runId, seasonKey: p.seasonKey, episodeNumber }))).run()
          if (p.seasonKey === currentRun!.activeSeasonKey) this.writeCompatibilityProgress(tx, category, itemId, p.seasonKey, this.frontier(tx, runId, p.seasonKey), now)
        } else throw new TrackingConflictError('This action cannot be undone safely')
        reversesActionId = target.actionId
        payload = { targetActionId: target.actionId, targetType: target.type }
      }

      if (state && command.type !== 'start_new_run') {
        tx.update(trackingState).set({ revision }).where(eq(trackingState.itemId, itemId)).run()
      }
      const action = {
        id: nanoid(), itemId, runId, actionId: command.actionId, fingerprint, type: actionType,
        payload: JSON.stringify(payload), recordedAt: now, occurredAt, revision, reversesActionId,
      }
      tx.insert(trackingActions).values(action).run()
      activityLogRepository.logEventInTransaction(tx, {
        itemId, eventType: 'progressed', eventTime: now,
        source: 'direct', sourceId: command.actionId,
        payload: { category, trackingAction: actionType, actionId: command.actionId, payload, occurredAt, reversesActionId },
      })
      this.recomputeCompletionCount(tx, itemId)
      return { actionId: command.actionId, replayed: false }
    }, { behavior: 'immediate' })

    const projection = this.get(itemId)
    const action = projection.actions.find(candidate => candidate.actionId === result.actionId)!
    return { projection, action, replayed: result.replayed }
  }

  private frontier(tx: Tx, runId: string, key: string): number {
    const values = tx.select().from(episodeMarks).where(and(eq(episodeMarks.runId, runId), eq(episodeMarks.seasonKey, key))).all().map(row => row.episodeNumber).sort((a, b) => a - b)
    let n = 0
    for (const value of values) { if (value === n + 1) n++; else if (value > n + 1) break }
    return n
  }

  private writeCompatibilityProgress(tx: Tx, category: 'series' | 'anime', itemId: string, key: string, frontier: number, now: string) {
    if (category === 'series') {
      const season = Number(key.slice(2))
      const existing = tx.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
      if (existing) tx.update(seriesProgress).set({ season, episode: frontier, updatedAt: now }).where(eq(seriesProgress.itemId, itemId)).run()
      else tx.insert(seriesProgress).values({ id: nanoid(), itemId, season, episode: frontier, updatedAt: now }).run()
    } else {
      const existing = tx.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
      if (existing) tx.update(animeProgress).set({ episode: frontier, updatedAt: now }).where(eq(animeProgress.itemId, itemId)).run()
      else tx.insert(animeProgress).values({ id: nanoid(), itemId, episode: frontier, updatedAt: now }).run()
    }
  }

  private recomputeCompletionCount(tx: Tx, itemId: string) {
    const state = tx.select().from(trackingState).where(eq(trackingState.itemId, itemId)).get()
    if (!state) return
    const rows = tx.select().from(trackingActions).where(eq(trackingActions.itemId, itemId)).all()
    const logs = summarizeTrackingCompletions(rows).count
    const total = state.completionBaseline === null ? null : state.completionBaseline + logs
    tx.update(items).set({ consumptionCount: total }).where(eq(items.id, itemId)).run()
  }
}

export const trackingRepository = new TrackingRepository()
