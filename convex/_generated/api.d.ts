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
import type * as crons from "../crons.js";
import type * as demo from "../demo.js";
import type * as demoSeed from "../demoSeed.js";
import type * as genreBackfill from "../genreBackfill.js";
import type * as items from "../items.js";
import type * as library from "../library.js";
import type * as model_activity from "../model/activity.js";
import type * as model_covers from "../model/covers.js";
import type * as model_dates from "../model/dates.js";
import type * as model_days from "../model/days.js";
import type * as model_demo from "../model/demo.js";
import type * as model_details from "../model/details.js";
import type * as model_episodes from "../model/episodes.js";
import type * as model_events from "../model/events.js";
import type * as model_finishes from "../model/finishes.js";
import type * as model_items from "../model/items.js";
import type * as model_palette from "../model/palette.js";
import type * as model_progress from "../model/progress.js";
import type * as model_shelf from "../model/shelf.js";
import type * as progress from "../progress.js";
import type * as providers_animeGuide from "../providers/animeGuide.js";
import type * as providers_cinemeta from "../providers/cinemeta.js";
import type * as providers_fixtures from "../providers/fixtures.js";
import type * as providers_games from "../providers/games.js";
import type * as providers_index from "../providers/index.js";
import type * as providers_kitsu from "../providers/kitsu.js";
import type * as providers_openLibrary from "../providers/openLibrary.js";
import type * as providers_steam from "../providers/steam.js";
import type * as providers_tvmaze from "../providers/tvmaze.js";
import type * as providers_types from "../providers/types.js";
import type * as providers_util from "../providers/util.js";
import type * as providers_wikidata from "../providers/wikidata.js";
import type * as settings from "../settings.js";
import type * as shared_categories from "../shared/categories.js";
import type * as shared_details from "../shared/details.js";
import type * as shared_episodes from "../shared/episodes.js";
import type * as shared_finishes from "../shared/finishes.js";
import type * as shared_genres from "../shared/genres.js";
import type * as shared_providers from "../shared/providers.js";
import type * as shared_sources from "../shared/sources.js";
import type * as shared_status from "../shared/status.js";
import type * as shared_timeZone from "../shared/timeZone.js";
import type * as shared_titles from "../shared/titles.js";
import type * as shared_validators from "../shared/validators.js";
import type * as shared_year from "../shared/year.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  crons: typeof crons;
  demo: typeof demo;
  demoSeed: typeof demoSeed;
  genreBackfill: typeof genreBackfill;
  items: typeof items;
  library: typeof library;
  "model/activity": typeof model_activity;
  "model/covers": typeof model_covers;
  "model/dates": typeof model_dates;
  "model/days": typeof model_days;
  "model/demo": typeof model_demo;
  "model/details": typeof model_details;
  "model/episodes": typeof model_episodes;
  "model/events": typeof model_events;
  "model/finishes": typeof model_finishes;
  "model/items": typeof model_items;
  "model/palette": typeof model_palette;
  "model/progress": typeof model_progress;
  "model/shelf": typeof model_shelf;
  progress: typeof progress;
  "providers/animeGuide": typeof providers_animeGuide;
  "providers/cinemeta": typeof providers_cinemeta;
  "providers/fixtures": typeof providers_fixtures;
  "providers/games": typeof providers_games;
  "providers/index": typeof providers_index;
  "providers/kitsu": typeof providers_kitsu;
  "providers/openLibrary": typeof providers_openLibrary;
  "providers/steam": typeof providers_steam;
  "providers/tvmaze": typeof providers_tvmaze;
  "providers/types": typeof providers_types;
  "providers/util": typeof providers_util;
  "providers/wikidata": typeof providers_wikidata;
  settings: typeof settings;
  "shared/categories": typeof shared_categories;
  "shared/details": typeof shared_details;
  "shared/episodes": typeof shared_episodes;
  "shared/finishes": typeof shared_finishes;
  "shared/genres": typeof shared_genres;
  "shared/providers": typeof shared_providers;
  "shared/sources": typeof shared_sources;
  "shared/status": typeof shared_status;
  "shared/timeZone": typeof shared_timeZone;
  "shared/titles": typeof shared_titles;
  "shared/validators": typeof shared_validators;
  "shared/year": typeof shared_year;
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
