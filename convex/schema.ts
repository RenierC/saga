import { defineSchema, defineTable } from "convex/server";
import { status } from "./shared/status";
import { category } from "./shared/categories";
import { v } from "convex/values";

const coverState = v.union(v.literal("none"), v.literal("loading"), v.literal("failed"), v.literal("absent"), v.literal("ready"), v.literal("custom_loading"), v.literal("custom_failed"));
const coverMode = v.union(v.literal("provider"), v.literal("custom"), v.literal("removed"));
const source = v.object({ provider: v.string(), id: v.string(), summary: v.string(), canonicalUrl: v.optional(v.string()), coverId: v.optional(v.string()) });
const scalar = v.union(v.string(), v.number(), v.boolean(), v.null());
const episodeRange = v.object({ from: v.number(), to: v.number() });
const animeActionPayload = v.object({
  runId: v.optional(v.string()), sequence: v.optional(v.number()), meaning: v.optional(v.literal("viewing_run_started")),
  previousRunId: v.optional(v.string()), previousSeasonKey: v.optional(v.string()), previousBaseline: v.optional(v.union(v.number(), v.null())), completionBaseline: v.optional(v.union(v.number(), v.null())), value: v.optional(v.union(v.number(), v.null())), previousLatestCompletionActionId: v.optional(v.union(v.string(), v.null())), previousCountCorrectionActionId: v.optional(v.union(v.string(), v.null())),
  targetActionId: v.optional(v.string()), targetType: v.optional(v.string()),
  occurrence: v.optional(v.union(v.literal("unknown"), v.literal("just_finished"), v.literal("specified"))), completion: v.optional(v.boolean()), previousEndedAt: v.optional(v.union(v.string(), v.null())),
  seasonKey: v.optional(v.string()), episode: v.optional(v.number()), additions: v.optional(v.array(episodeRange)), removals: v.optional(v.array(episodeRange)), watchedCount: v.optional(v.number()), activated: v.optional(v.boolean()),
});
const activityPayload = v.object({
  status: v.optional(v.string()), currentPage: v.optional(v.number()), totalPages: v.optional(v.union(v.number(), v.null())), detailsEdited: v.optional(v.boolean()),
  from: v.optional(scalar), to: v.optional(scalar), rating: v.optional(v.union(v.number(), v.null())), prevRevisit: v.optional(v.union(v.boolean(), v.null())), revisit: v.optional(v.union(v.boolean(), v.null())), contentLength: v.optional(v.number()), total: v.optional(v.number()),
  trackingAction: v.optional(v.union(v.literal("start_tracking"), v.literal("mark_next"), v.literal("mark_only"), v.literal("mark_through"), v.literal("unmark"), v.literal("activate_season"), v.literal("start_new_run"), v.literal("log_completion"), v.literal("correct_count"), v.literal("undo"))), actionId: v.optional(v.string()), payload: v.optional(animeActionPayload), occurredAt: v.optional(v.union(v.string(), v.null())), reversesActionId: v.optional(v.union(v.string(), v.null())),
});
const seriesDetails = v.object({
  totalSeasons: v.optional(v.union(v.number(), v.null())), totalEpisodes: v.optional(v.union(v.number(), v.null())),
  network: v.optional(v.union(v.string(), v.null())), showStatus: v.optional(v.union(v.string(), v.null())),
  officialSite: v.optional(v.union(v.string(), v.null())), tvmazeRating: v.optional(v.union(v.number(), v.null())),
  description: v.optional(v.union(v.string(), v.null())), genres: v.optional(v.union(v.array(v.string()), v.null())),
  descriptionChecked: v.optional(v.boolean()), genresChecked: v.optional(v.boolean()), providerCleared: v.optional(v.array(v.string())),
});
const animeDetails = v.object({
  description: v.optional(v.union(v.string(), v.null())), studio: v.optional(v.union(v.string(), v.null())),
  animeType: v.optional(v.union(v.string(), v.null())), sourceMaterial: v.optional(v.union(v.string(), v.null())),
  airingStatus: v.optional(v.union(v.string(), v.null())), genres: v.optional(v.union(v.array(v.string()), v.null())),
  descriptionChecked: v.optional(v.boolean()), genresChecked: v.optional(v.boolean()), providerCleared: v.optional(v.array(v.string())),
});
const seriesFields = {
  year: v.union(v.number(), v.null()), details: v.optional(seriesDetails), detailsRevision: v.optional(v.number()),
  coverMode: v.optional(coverMode), remoteCoverUrl: v.optional(v.string()), providerPosterUrl: v.optional(v.string()),
  customCover: v.optional(v.object({ detailId: v.id("_storage"), galleryId: v.id("_storage") })),
  customCoverJob: v.optional(v.object({ revision: v.number(), startedAt: v.number(), intentId: v.string(), fingerprint: v.string() })),
  coverRevision: v.optional(v.number()), yearCleared: v.optional(v.boolean()),
};
const commonItem = {
  title: v.string(), originalCreationTime: v.optional(v.number()), titleSortV1: v.optional(v.string()), ratingSortV1: v.optional(v.number()), galleryUpdatedAtV1: v.optional(v.number()), searchText: v.optional(v.string()), status,
  rating: v.union(v.number(), v.null()), consumptionCount: v.union(v.number(), v.null()), revisit: v.union(v.boolean(), v.null()), note: v.string(),
  source: v.union(source, v.null()), sourceKey: v.optional(v.string()), coverStorageId: v.optional(v.id("_storage")),
};
const gameDetails = v.object({
  platform: v.optional(v.union(v.string(), v.null())), description: v.optional(v.union(v.string(), v.null())),
  genres: v.optional(v.union(v.array(v.string()), v.null())), descriptionChecked: v.optional(v.boolean()),
  genresChecked: v.optional(v.boolean()), steamPortraitChecked: v.optional(v.boolean()), providerCleared: v.optional(v.array(v.string())),
  playtime: v.optional(v.union(v.number(), v.null())), playedOn: v.optional(v.union(v.string(), v.null())),
});
const gameFields = {
  details: v.optional(gameDetails), detailsRevision: v.optional(v.number()), yearCleared: v.optional(v.boolean()), coverRevision: v.optional(v.number()),
  coverMode: v.optional(coverMode), customCover: v.optional(v.object({ detailId: v.id("_storage"), galleryId: v.id("_storage") })),
  providerPosterUrl: v.optional(v.string()), remoteCoverUrl: v.optional(v.string()),
  customCoverJob: v.optional(v.object({ revision: v.number(), startedAt: v.number(), intentId: v.string(), fingerprint: v.string() })),
};
const bookDetails = {
  author: v.optional(v.string()), publishedYear: v.optional(v.number()), publisher: v.optional(v.string()), totalPages: v.optional(v.number()),
  isbn: v.optional(v.string()), edition: v.optional(v.string()), language: v.optional(v.string()), description: v.optional(v.string()), genres: v.optional(v.array(v.string())), page: v.optional(v.number()), detailsRevision: v.optional(v.number()),
  coverMode: v.optional(coverMode), coverRevision: v.optional(v.number()),
  coverJob: v.optional(v.object({ kind: v.union(v.literal("custom"), v.literal("provider"), v.literal("restore")), revision: v.number(), startedAt: v.number(), expiresAt: v.number(), previousMode: v.optional(coverMode), previousState: v.optional(coverState), coverId: v.optional(v.string()), intentId: v.optional(v.string()) })),
  coverState: v.optional(coverState), coverPreviousState: v.optional(coverState), providerCoverRetries: v.optional(v.number()),
  customCover: v.optional(v.object({ detailId: v.id("_storage"), galleryId: v.id("_storage") })),
  providerCover: v.optional(v.object({ detailId: v.id("_storage"), galleryId: v.id("_storage"), coverId: v.string() })),
  remoteCoverUrl: v.optional(v.string()),
};

const range = v.object({ from: v.number(), to: v.number() });

// Metadata the user edits in "Edit details". The provider fills it; user edits win.
export const details = v.union(
  v.object({ category: v.literal("movies"), runtime: v.optional(v.number()), director: v.optional(v.string()), imdbRating: v.optional(v.number()) }),
  v.object({ category: v.literal("series"), network: v.optional(v.string()), airingStatus: v.optional(v.string()), totalSeasons: v.optional(v.number()), totalEpisodes: v.optional(v.number()) }),
  v.object({ category: v.literal("anime"), studio: v.optional(v.string()), format: v.optional(v.string()), airingStatus: v.optional(v.string()), totalEpisodes: v.optional(v.number()) }),
  v.object({ category: v.literal("books"), author: v.optional(v.string()), publisher: v.optional(v.string()), totalPages: v.optional(v.number()), isbn: v.optional(v.string()) }),
  v.object({ category: v.literal("games"), platform: v.optional(v.string()) }),
);
// Personal progress that isn't episodes.
const progress = v.union(
  v.object({ kind: v.literal("none") }),
  v.object({ kind: v.literal("page"), page: v.number() }),
  v.object({ kind: v.literal("play"), playtimeHours: v.optional(v.number()), playedOn: v.optional(v.string()) }),
);
export const cover = v.union(
  v.object({ kind: v.literal("url"), url: v.string() }), // the provider's, or one the user pasted
  v.object({ kind: v.literal("upload"), storageId: v.id("_storage") }),
  v.null(),
);
// One Activity event.
export const change = v.union(
  v.object({ type: v.literal("added") }),
  v.object({ type: v.literal("status"), from: status, to: status }),
  v.object({ type: v.literal("rating"), to: v.union(v.number(), v.null()) }),
  v.object({ type: v.literal("note"), action: v.union(v.literal("added"), v.literal("edited"), v.literal("removed")) }),
  v.object({ type: v.literal("details") }),
  v.object({ type: v.literal("progress"), page: v.optional(v.number()), playtimeHours: v.optional(v.number()) }),
  v.object({ type: v.literal("episodes"), viewing: v.number(), season: v.number(), added: v.array(range), removed: v.array(range) }),
  v.object({ type: v.literal("viewing_started"), viewing: v.number() }),
  v.object({ type: v.literal("completed"), count: v.number() }), // count after; also written when status → completed
);
// Transition (milestone 4): only movies use this shape so far. Session 3 widens
// `category` to all five and deletes the old per-category shapes below.
export const migratedCategory = v.literal("movies");
const item = v.object({
  category: migratedCategory, title: v.string(), titleSort: v.string(), searchText: v.string(),
  year: v.union(v.number(), v.null()), description: v.union(v.string(), v.null()), genres: v.array(v.string()),
  details, progress,
  status, rating: v.union(v.number(), v.null()), revisit: v.union(v.boolean(), v.null()), note: v.string(),
  completions: v.number(), // times finished
  source: v.union(v.object({ provider: v.string(), id: v.string(), url: v.optional(v.string()) }), v.null()),
  sourceKey: v.union(v.string(), v.null()), // `${category}:${provider}:${id}`, unique per library
  cover, providerCoverUrl: v.union(v.string(), v.null()), // providerCoverUrl backs "Use provider artwork"
  enrichedAt: v.union(v.number(), v.null()),
  addedAt: v.number(), updatedAt: v.number(), // addedAt survives the milestone 6 import (not _creationTime)
});

const activityCategory = v.union(v.literal("anime"), v.literal("movies"), v.literal("series"), v.literal("books"), v.literal("games"));

export default defineSchema({
  activityOverviewControl: defineTable({ revision: v.number() }),
  activityOverviewJobs: defineTable({
    key: v.string(), revision: v.number(), category: v.union(activityCategory, v.null()), categories: v.optional(v.array(activityCategory)), from: v.union(v.string(), v.null()), to: v.union(v.string(), v.null()),
    status: v.union(v.literal("preparing"), v.literal("ready"), v.literal("retryable_error")), phase: v.string(),
    itemCursor: v.union(v.string(), v.null()), currentItemId: v.optional(v.id("items")), activityCursor: v.optional(v.union(v.string(), v.null())), actionCursor: v.optional(v.union(v.string(), v.null())),
    phaseCursor: v.optional(v.union(v.string(), v.null())), phaseIndex: v.number(), actionReplayCursor: v.optional(v.union(v.string(), v.null())), pendingActionId: v.optional(v.string()), actionRangeIndex: v.optional(v.number()), actionEpisode: v.optional(v.number()), actionOperation: v.optional(v.string()),
    titleCount: v.number(), additionTitleCount: v.number(), genreCount: v.number(), progressRecords: v.number(), completionLogs: v.number(), completedStatusRecords: v.number(), episodeMarksAdded: v.number(), additions: v.number(), eligibleTitleCount: v.number(), missingGenreTitleCount: v.number(), ratedCount: v.number(), unratedCount: v.number(), ratingSum: v.number(), ratingDistribution: v.optional(v.array(v.number())),
    error: v.optional(v.string()), updatedAt: v.number(), generation: v.optional(v.number()),
  }).index("by_key_revision", ["key", "revision"]).index("by_revision", ["revision"]).index("by_status_updated", ["status", "updatedAt"]),
  activityOverviewTitles: defineTable({ jobId: v.id("activityOverviewJobs"), itemId: v.id("items"), scope: v.union(v.literal("activity"), v.literal("additions")), category: activityCategory, title: v.string(), titleSort: v.string(), coverImage: v.union(v.string(), v.null()), rating: v.union(v.number(), v.null()), genreState: v.union(v.literal("known"), v.literal("missing")), recordCount: v.number(), latestRecordedAt: v.union(v.string(), v.null()), firstRecordedAt: v.union(v.string(), v.null()), counts: v.any(), preview: v.array(v.any()), summary: v.string(), eligible: v.boolean() }).index("by_job_item_scope", ["jobId", "itemId", "scope"]).index("by_job_scope_latest", ["jobId", "scope", "latestRecordedAt", "itemId"]),
  activityOverviewRecords: defineTable({ jobId: v.id("activityOverviewJobs"), itemId: v.id("items"), recordId: v.string(), recordedAt: v.union(v.string(), v.null()), kind: v.string(), description: v.string(), context: v.optional(v.any()), addition: v.boolean(), sortKey: v.string() }).index("by_job_item_sort", ["jobId", "itemId", "addition", "sortKey"]).index("by_job_item_all_sort", ["jobId", "itemId", "sortKey"]).index("by_job_scope_sort", ["jobId", "addition", "sortKey"]),
  activityOverviewGenres: defineTable({ jobId: v.id("activityOverviewJobs"), key: v.string(), genre: v.string(), titleCount: v.number(), ratedCount: v.number(), unratedCount: v.number(), ratingSum: v.number(), distribution: v.optional(v.array(v.number())) }).index("by_job_key", ["jobId", "key"]).index("by_job_genre", ["jobId", "genre"]),
  activityOverviewGenreTitles: defineTable({ jobId: v.id("activityOverviewJobs"), genreKey: v.string(), itemId: v.id("items"), title: v.string(), titleSort: v.string(), category: activityCategory, coverImage: v.union(v.string(), v.null()), rating: v.union(v.number(), v.null()) }).index("by_job_genre_title", ["jobId", "genreKey", "titleSort", "itemId"]),
  activityOverviewGenreQueue: defineTable({ jobId: v.id("activityOverviewJobs"), itemId: v.id("items"), cursor: v.number() }).index("by_job_item", ["jobId", "itemId"]),
  activityOverviewActions: defineTable({ jobId: v.id("activityOverviewJobs"), itemId: v.id("items"), category: activityCategory, actionId: v.string(), revision: v.number(), type: v.string(), runId: v.union(v.string(), v.null()), seasonKey: v.optional(v.string()), occurredAt: v.union(v.string(), v.null()), reversesActionId: v.union(v.string(), v.null()), eventId: v.optional(v.id("activity")), payload: v.any(), recordedAt: v.string() }).index("by_job_item_revision", ["jobId", "itemId", "revision"]).index("by_job_recorded", ["jobId", "recordedAt", "itemId", "revision"]).index("by_job_item_action", ["jobId", "itemId", "actionId"]).index("by_job_item_event", ["jobId", "itemId", "eventId"]).index("by_job_item_reversal", ["jobId", "itemId", "reversesActionId"]),
  activityOverviewMarks: defineTable({ jobId: v.id("activityOverviewJobs"), itemId: v.id("items"), runId: v.string(), seasonKey: v.string(), episode: v.number(), actionId: v.string(), recordedAt: v.string() }).index("by_job_episode", ["jobId", "itemId", "runId", "seasonKey", "episode"]).index("by_job_recorded", ["jobId", "recordedAt", "itemId", "runId", "seasonKey", "episode"]).index("by_job_item", ["jobId", "itemId"]),
  items: defineTable(v.union(
    v.object({ ...commonItem, category: v.literal("books"), ...bookDetails }),
    v.object({ ...commonItem, category: v.literal("anime"), year: v.union(v.number(), v.null()), totalEpisodes: v.union(v.number(), v.null()),
      details: v.optional(animeDetails), detailsRevision: v.optional(v.number()), yearCleared: v.optional(v.boolean()),
      coverRevision: v.optional(v.number()), coverMode: v.optional(coverMode), providerPosterUrl: v.optional(v.string()), remoteCoverUrl: v.optional(v.string()),
      customCover: v.optional(v.object({ detailId: v.id("_storage"), galleryId: v.id("_storage") })),
      customCoverJob: v.optional(v.object({ revision: v.number(), startedAt: v.number(), intentId: v.string(), fingerprint: v.string() })),
    }),
    item,
    v.object({ ...commonItem, category: v.literal("games"), year: v.union(v.number(), v.null()), ...gameFields }),
    v.object({ ...commonItem, category: v.literal("series"), ...seriesFields }),
  ))
    .index("by_category_added", ["category", "addedAt"])
    .index("by_category_status_added", ["category", "status", "addedAt"])
    .index("by_category_title", ["category", "titleSort"])
    .index("by_category_status_title", ["category", "status", "titleSort"])
    .index("by_category_rating", ["category", "rating"])
    .index("by_category_status_rating", ["category", "status", "rating"])
    .index("by_category_year", ["category", "year"])
    .index("by_category_status_year", ["category", "status", "year"])
    .index("by_source", ["sourceKey"])
    .searchIndex("search", { searchField: "searchText", filterFields: ["category"] })
    // Old shapes, until session 3:
    .index("by_category", ["category"])
    .index("by_category_status", ["category", "status"])
    .index("by_category_title_sort_v1", ["category", "titleSortV1"])
    .index("by_category_status_title_sort_v1", ["category", "status", "titleSortV1"])
    .index("by_category_rating_v1", ["category", "ratingSortV1", "galleryUpdatedAtV1"])
    .index("by_category_status_rating_v1", ["category", "status", "ratingSortV1", "galleryUpdatedAtV1"])
    .searchIndex("search_title", { searchField: "title", filterFields: ["category"] }),
  itemIntents: defineTable({ intentId: v.string(), fingerprint: v.string(), category: v.union(v.literal("books"), v.literal("anime"), v.literal("movies"), v.literal("games"), v.literal("series")), itemId: v.optional(v.id("items")), deleted: v.boolean() }).index("by_intent", ["intentId"]).index("by_item", ["itemId"]),
  bookCoverIntents: defineTable({ intentId: v.string(), itemId: v.id("items"), fingerprint: v.string(), revision: v.number(), state: v.union(v.literal("running"), v.literal("failed"), v.literal("done")) }).index("by_intent", ["intentId"]).index("by_item", ["itemId"]),
  bookLogIntents: defineTable({ itemId: v.id("items"), intentId: v.string() }).index("by_item_intent", ["itemId", "intentId"]),
  providerRecords: defineTable({ category: v.union(v.literal("books"), v.literal("anime"), v.literal("movies"), v.literal("games"), v.literal("series")), provider: v.string(), providerId: v.string(), itemId: v.id("items") }).index("by_exact_record", ["category", "provider", "providerId"]).index("by_item", ["itemId"]),
  coverReferences: defineTable({ storageId: v.id("_storage"), itemId: v.id("items") }).index("by_storage", ["storageId"]).index("by_item", ["itemId"]),
  animeRuns: defineTable({ itemId: v.id("items"), runId: v.string(), sequence: v.number(), startedAt: v.string(), endedAt: v.union(v.string(), v.null()), marks: v.array(episodeRange) }).index("by_item_sequence", ["itemId", "sequence"]).index("by_run", ["runId"]),
  seriesRuns: defineTable({ itemId: v.id("items"), runId: v.string(), sequence: v.number(), startedAt: v.string(), endedAt: v.union(v.string(), v.null()), activeSeasonKey: v.string() }).index("by_item_sequence", ["itemId", "sequence"]).index("by_run", ["runId"]),
  seriesSeasonMarks: defineTable({ itemId: v.id("items"), runId: v.string(), seasonKey: v.string(), marks: v.array(episodeRange) }).index("by_run_season", ["runId", "seasonKey"]).index("by_item_run", ["itemId", "runId"]),
  seriesTracking: defineTable({ itemId: v.id("items"), revision: v.number(), runSequence: v.number(), runId: v.union(v.string(), v.null()), activeSeasonKey: v.string(), completionBaseline: v.union(v.number(), v.null()), explicitCompletionCount: v.number(), latestCompletionActionId: v.union(v.string(), v.null()), latestCountCorrectionActionId: v.union(v.string(), v.null()) }).index("by_item", ["itemId"]),
  seriesActions: defineTable({ itemId: v.id("items"), runId: v.union(v.string(), v.null()), seasonKey: v.optional(v.string()), actionId: v.string(), fingerprint: v.string(), type: v.union(v.literal("mark_next"), v.literal("mark_only"), v.literal("mark_through"), v.literal("unmark"), v.literal("activate_season"), v.literal("start_tracking"), v.literal("start_new_run"), v.literal("log_completion"), v.literal("correct_count"), v.literal("undo")), revision: v.number(), payload: animeActionPayload, occurredAt: v.union(v.string(), v.null()), recordedAt: v.optional(v.number()), reversesActionId: v.union(v.string(), v.null()), eventId: v.optional(v.id("activity")) }).index("by_item_action", ["itemId", "actionId"]).index("by_item_revision", ["itemId", "revision"]).index("by_item_type_revision", ["itemId", "type", "revision"]).index("by_item_reversal", ["itemId", "reversesActionId"]).index("by_item_run_season_revision", ["itemId", "runId", "seasonKey", "revision"]),
  activity: defineTable({ itemId: v.id("items"), category: v.union(v.literal("books"), v.literal("anime"), v.literal("movies"), v.literal("games"), v.literal("series")), meaning: v.union(v.literal("item_added"), v.literal("reading_position_changed"), v.literal("details_edited"), v.literal("status_changed"), v.literal("rating_changed"), v.literal("rating_cleared"), v.literal("revisit_changed"), v.literal("note_added"), v.literal("note_edited"), v.literal("note_removed"), v.literal("read_logged"), v.literal("read_count_corrected"), v.literal("completion_count_corrected"), v.literal("episode_marked"), v.literal("episode_unmarked"), v.literal("episodes_marked_through"), v.literal("series_season_activated"), v.literal("completion_logged"), v.literal("action_reversed"), v.literal("viewing_run_started"), v.literal("game_play_logged")), payload: activityPayload, occurredAt: v.union(v.string(), v.null()), recordedAt: v.optional(v.number()), reversesEventId: v.optional(v.id("activity")) }).index("by_item_recorded", ["itemId"]).index("by_category_recorded", ["category"]),
  animeTracking: defineTable({ itemId: v.id("items"), revision: v.number(), runSequence: v.number(), runId: v.string(), startedAt: v.string(), endedAt: v.union(v.string(), v.null()), activeSeasonKey: v.string(), marks: v.array(episodeRange), completionCount: v.number(), completionBaseline: v.optional(v.union(v.number(), v.null())), explicitCompletionCount: v.optional(v.number()), latestCompletionActionId: v.optional(v.union(v.string(), v.null())), latestCountCorrectionActionId: v.optional(v.union(v.string(), v.null())) }).index("by_item", ["itemId"]),
  animeActions: defineTable({ itemId: v.id("items"), actionId: v.string(), fingerprint: v.string(), type: v.union(v.literal("mark_next"), v.literal("mark_only"), v.literal("mark_through"), v.literal("unmark"), v.literal("log_completion"), v.literal("correct_count"), v.literal("start_new_run"), v.literal("undo")), revision: v.number(), payload: animeActionPayload, occurredAt: v.union(v.string(), v.null()), recordedAt: v.optional(v.number()), reversesActionId: v.union(v.string(), v.null()), eventId: v.optional(v.id("activity")) }).index("by_item_action", ["itemId", "actionId"]).index("by_item_revision", ["itemId", "revision"]).index("by_item_reversal", ["itemId", "reversesActionId"]),
  // One row per time through an episodic title (anime = season 1 only).
  viewings: defineTable({
    itemId: v.id("items"), number: v.number(), startedAt: v.number(), endedAt: v.union(v.number(), v.null()),
    season: v.number(), // the season being watched now
    marks: v.array(v.object({ season: v.number(), ranges: v.array(range) })),
  }).index("by_item_number", ["itemId", "number"]),
  // The Activity log. Append-only, except "undo" removes the event it reverses.
  events: defineTable({
    itemId: v.id("items"), category, at: v.number(), // when it happened (backdatable)
    change,
  }).index("by_item_at", ["itemId", "at"]).index("by_at", ["at"]).index("by_category_at", ["category", "at"]),
});
