/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activity from "../activity.js";
import type * as activityOverview from "../activityOverview.js";
import type * as activityOverviewWrites from "../activityOverviewWrites.js";
import type * as anime from "../anime.js";
import type * as animeArtwork from "../animeArtwork.js";
import type * as animeCovers from "../animeCovers.js";
import type * as animeEnrichment from "../animeEnrichment.js";
import type * as animeProvider from "../animeProvider.js";
import type * as animeTracking from "../animeTracking.js";
import type * as bookCovers from "../bookCovers.js";
import type * as books from "../books.js";
import type * as coverImage from "../coverImage.js";
import type * as coverLifecycle from "../coverLifecycle.js";
import type * as coverUrl from "../coverUrl.js";
import type * as crons from "../crons.js";
import type * as episodicRanges from "../episodicRanges.js";
import type * as galleryQuery from "../galleryQuery.js";
import type * as gameCovers from "../gameCovers.js";
import type * as gameProvider from "../gameProvider.js";
import type * as games from "../games.js";
import type * as items from "../items.js";
import type * as model_covers from "../model/covers.js";
import type * as model_events from "../model/events.js";
import type * as model_items from "../model/items.js";
import type * as model_validators from "../model/validators.js";
import type * as movieProvider from "../movieProvider.js";
import type * as openLibrary from "../openLibrary.js";
import type * as progress from "../progress.js";
import type * as providerCover from "../providerCover.js";
import type * as runtime from "../runtime.js";
import type * as series from "../series.js";
import type * as seriesCovers from "../seriesCovers.js";
import type * as seriesProvider from "../seriesProvider.js";
import type * as seriesTracking from "../seriesTracking.js";
import type * as shared_categories from "../shared/categories.js";
import type * as shared_status from "../shared/status.js";
import type * as startedProgress from "../startedProgress.js";
import type * as titleSort from "../titleSort.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  activityOverview: typeof activityOverview;
  activityOverviewWrites: typeof activityOverviewWrites;
  anime: typeof anime;
  animeArtwork: typeof animeArtwork;
  animeCovers: typeof animeCovers;
  animeEnrichment: typeof animeEnrichment;
  animeProvider: typeof animeProvider;
  animeTracking: typeof animeTracking;
  bookCovers: typeof bookCovers;
  books: typeof books;
  coverImage: typeof coverImage;
  coverLifecycle: typeof coverLifecycle;
  coverUrl: typeof coverUrl;
  crons: typeof crons;
  episodicRanges: typeof episodicRanges;
  galleryQuery: typeof galleryQuery;
  gameCovers: typeof gameCovers;
  gameProvider: typeof gameProvider;
  games: typeof games;
  items: typeof items;
  "model/covers": typeof model_covers;
  "model/events": typeof model_events;
  "model/items": typeof model_items;
  "model/validators": typeof model_validators;
  movieProvider: typeof movieProvider;
  openLibrary: typeof openLibrary;
  progress: typeof progress;
  providerCover: typeof providerCover;
  runtime: typeof runtime;
  series: typeof series;
  seriesCovers: typeof seriesCovers;
  seriesProvider: typeof seriesProvider;
  seriesTracking: typeof seriesTracking;
  "shared/categories": typeof shared_categories;
  "shared/status": typeof shared_status;
  startedProgress: typeof startedProgress;
  titleSort: typeof titleSort;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
