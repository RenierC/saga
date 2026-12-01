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
import type * as animeProvider from "../animeProvider.js";
import type * as gameProvider from "../gameProvider.js";
import type * as items from "../items.js";
import type * as model_covers from "../model/covers.js";
import type * as model_episodes from "../model/episodes.js";
import type * as model_events from "../model/events.js";
import type * as model_items from "../model/items.js";
import type * as model_progress from "../model/progress.js";
import type * as model_validators from "../model/validators.js";
import type * as movieProvider from "../movieProvider.js";
import type * as openLibrary from "../openLibrary.js";
import type * as progress from "../progress.js";
import type * as runtime from "../runtime.js";
import type * as seriesProvider from "../seriesProvider.js";
import type * as shared_categories from "../shared/categories.js";
import type * as shared_present from "../shared/present.js";
import type * as shared_status from "../shared/status.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  animeProvider: typeof animeProvider;
  gameProvider: typeof gameProvider;
  items: typeof items;
  "model/covers": typeof model_covers;
  "model/episodes": typeof model_episodes;
  "model/events": typeof model_events;
  "model/items": typeof model_items;
  "model/progress": typeof model_progress;
  "model/validators": typeof model_validators;
  movieProvider: typeof movieProvider;
  openLibrary: typeof openLibrary;
  progress: typeof progress;
  runtime: typeof runtime;
  seriesProvider: typeof seriesProvider;
  "shared/categories": typeof shared_categories;
  "shared/present": typeof shared_present;
  "shared/status": typeof shared_status;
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
