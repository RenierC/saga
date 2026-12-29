# Saga architecture

This is the module map, the seams between modules and the files to copy when you add something. The words (item, details, finish, viewing and so on) mean what [GLOSSARY.md](GLOSSARY.md) says they mean. The decisions behind the shape are written up in [docs/adr/](docs/adr/).

Saga tracks one person's media, so there are no users or accounts ([ADR 0006](docs/adr/0006-single-user-per-deployment.md)). It is a React client over a local Convex backend ([ADR 0001](docs/adr/0001-convex-for-data-and-server-logic.md)). All five categories share one `items` table ([ADR 0002](docs/adr/0002-one-items-table-across-categories.md)). A category differs in three things only, its details fields, its provider and its kind of progress, and everything else is written once. An earlier design gave each category its own tables, and every feature ended up built several times over.

| Category | Provider                                 | Progress                       |
| -------- | ---------------------------------------- | ------------------------------ |
| movies   | Cinemeta                                 | finishes only                  |
| series   | TVmaze                                   | episodes, by season            |
| anime    | Kitsu (episode names also from TVmaze)   | episodes, one season           |
| books    | Open Library                             | page                           |
| games    | Wikidata (any platform), Steam the floor | play log (playtime, played on) |

## How Convex is used

Queries only read. The UI subscribes with `useQuery`, and Convex pushes a new result whenever something the query read changes. Mutations are one transaction each, and every user change is exactly one mutation. Actions are the only place `fetch` runs, which in practice means providers: an action fetches, then calls one internal mutation to write.

Public functions stay thin. They validate their arguments, because anything public can be called without the UI, and then call plain helpers in `convex/model/` that run inside the caller's transaction. Those helpers are where the logic lives.

A few smaller rules hold everywhere. Only `internal.*` functions are scheduled or called from other functions. Queries never call `Date.now()`; the client passes the period it wants. `ctx.db.get/patch/replace/delete` always name the table, and reads go through an index with a bound (`withIndex`, `take`, pagination).

## Tables (`convex/schema.ts`)

- `items` has one row per item. It holds the details (a union with one variant per category), your personal layer (status, rating, revisit, note, progress and count), the source and the cover. `sourceKey` is `category:provider:id` and is unique in a library. A cover is a URL, an upload in Convex storage, or nothing.
- `viewings` has one row per time through a series or anime, with its episode marks stored as ranges per season.
- `events` is the History log. It is append-only with two exceptions. Undo removes the event it reverses, and a note keeps replacing its one event while you're still writing. Past dates carry a precision of day, month or year ([ADR 0004](docs/adr/0004-past-dates-with-precision.md)).
- `days` is the Activity rollup, one row per local day (or month or year, for dates known only that far). A year of heatmaps reads at most 366 rows ([ADR 0003](docs/adr/0003-history-is-an-event-log-activity-reads-a-day-rollup.md)).
- `settings` is a single row. Its time zone decides which day an event belongs to.

## Backend (`convex/`)

```
convex/
├── schema.ts
├── shared/                  plain TS, no ctx: shared by the backend, the web app and the CLI
│   ├── status.ts            the only list of statuses
│   ├── categories.ts        the category table
│   ├── providers.ts         the provider table
│   ├── finishes.ts          pure start / finish / count rules
│   ├── details.ts           pure details merge
│   ├── episodes.ts          pure episode marks: ranges, and what each mark command does to them
│   └── sources.ts, genres.ts, titles.ts, year.ts, timeZone.ts, validators.ts
├── model/                   runs inside the caller's transaction; not callable from the client
│   ├── items.ts           ★ item lifecycle: create (dedupes on sourceKey), personal fields, edit, remove
│   ├── details.ts         ★ details from a provider: link and fill apply the shared/details.ts diff
│   ├── finishes.ts        ★ start, finish, count: applies the shared/finishes.ts plan
│   ├── events.ts          ★ record(ctx, item, change): the only writer of `events`, refreshes `days`
│   ├── covers.ts          ★ setCover: URL, upload or none; deletes a replaced upload
│   ├── days.ts              the Activity rollup: recounts one title's day from its events
│   ├── progress.ts          page, playtime and episode commands; the only writer of `viewings`
│   ├── episodes.ts          reads of a viewing: the newest one, its undoable events, the shelf's position
│   ├── dates.ts             past dates: 'YYYY-MM-DD' | 'YYYY-MM' | 'YYYY' → time + precision
│   ├── shelf.ts, palette.ts, activity.ts      reads for the shelf, the palette and Activity
│   └── demo.ts              demo mode: the flag, the upload refusal, the nightly reset
├── items.ts, library.ts, progress.ts,
│   activity.ts, settings.ts, genreBackfill.ts,
│   demo.ts                                        the public functions
├── crons.ts                 the demo's nightly reset (does nothing elsewhere)
├── demoSeed.ts              the demo's library, generated by `bun run demo:seed`
└── providers/
    ├── types.ts           ★ Provider: search(query) → hits, lookup(id) → details
    ├── cinemeta.ts, tvmaze.ts, kitsu.ts,
    │   openLibrary.ts, wikidata.ts, steam.ts      one provider each: fetch and parse
    ├── games.ts             Wikidata with Steam, behind the same seam
    ├── animeGuide.ts        anime episode names: TVmaze, Kitsu filling gaps
    ├── util.ts              fetch and text guards shared by the parsers
    └── index.ts             the actions: search, lookup, fill from source, episode guide
```

The ★ files are the deep modules. Three rules keep them that way:

- Only `model/` touches `ctx.db` for items, viewings and events.
- A provider imports `types.ts`, `util.ts` and `shared/`, and never another provider or `ctx.db`. Only `index.ts` puts them together.
- The scheduler runs two things, filling details from the provider after an item is added and deleting a removed item's History in pages. The one cron is the demo's reset, below.

## The seams

### Item lifecycle

Creating, updating and removing an item goes through `model/items.ts`. Anything that moves an item along (a status change, a start, a finish, a corrected count) goes through `model/finishes.ts`. That module applies a plan worked out by the pure rules in `shared/finishes.ts`. The first progress on a queued item starts it, a finish marks it Completed, and finishes are numbered by date. The CLI's dry run folds the same plan, so what it previews is what an apply writes.

Episode marks work the same way. `shared/episodes.ts` says what a mark command does, `model/progress.ts` applies it, and the tracker applies it first as a Convex optimistic update, so quick clicks each count and a click on a season's last episode is followed by the next season's first.

### Providers

Each catalogue implements `Provider` in `providers/` as fetch-and-parse code with no database access, tested against recorded JSON in `providers/__fixtures__/` ([ADR 0005](docs/adr/0005-providers-behind-one-seam.md)). `shared/providers.ts` is the one table of providers, with their names, labels, the categories each one serves and which have an episode guide. The web app and the CLI read the same table.

Four promises sit on this seam. The source you pick is the one that's kept, and Saga never swaps in the first search hit. Filling from a provider only replaces empty details, using the diff in `shared/details.ts` that the "Find on a provider" drawer and the CLI preview also show. Provider text never lands in your personal layer. Manual entry works with no provider at all, so a provider going down costs you details, never the ability to track something.

### Activity and events

`record(ctx, item, change)` in `model/events.ts` is the only way into `events`, and it updates the `days` rollup in the same mutation. History reads `events` for one item. Activity reads `days` for a bounded period. On the web side, `lib/events.ts` turns events into words with one exhaustive switch over the schema's `change` union, so a new kind of event doesn't compile until it has a sentence.

### Finishes

A finish is an event, not a counter. The count is derived from finishes and numbered by date, and you can still correct it without inventing a finish that didn't happen. A past date like "finished in 2019" is recorded at local noon with the precision you actually know.

### Demo mode

The public demo is its own deployment ([ADR 0006](docs/adr/0006-single-user-per-deployment.md)) with the Convex environment variable `SAGA_DEMO=1`; everywhere else it is unset and nothing below happens. `model/demo.ts` holds all of it. The shell shows a banner (`demo.mode`), cover uploads are refused on the server and hidden in the UI, and a daily cron (`crons.ts`, 04:17 UTC) calls `demo.reset`. The reset is one mutation: it deletes every row and stored file, loads `demoSeed.ts`, moves every date by the same whole number of local days (wall-clock times kept across daylight saving) so the newest activity lands on the day of the reset, and rebuilds `days` through `model/days.ts` in the library's time zone. It is the one writer of every table besides the modules above. It has two locks: `SAGA_DEMO=1`, and a library it seeded itself (`settings.demo`, written only by the reset) or an empty one. So `SAGA_DEMO` set on a real library by mistake makes the reset refuse with an error, not wipe it. If visitors left more than one pass can delete, it schedules itself again. The seed is a made-up library built on scratch; `scripts/demo-seed.ts` regenerates it, and `bun run demo:reset` loads it onto an empty scratch (with `SAGA_DEMO=1` set there). The hosted client (built with `VITE_CONVEX_URL`) also renders Vercel Web Analytics and has link preview tags in its HTML (`vite.config.ts`, `public/link-preview.jpg`); a local build has neither.

## Frontend (`src/`)

```
src/
├── app/                     main.tsx (providers, error boundary), routes.tsx, Shell, Sidebar, styleguide/
├── features/
│   ├── library/             the shelf: ShelfPage, ShelfGrid, ShelfCard, useShelf
│   ├── item/              ★ ItemDetail → ItemPageDesktop / ItemPagePhone, Notes, History, drawers
│   │   └── progress/      ★ EpisodeTracker (series and anime)
│   ├── palette/             search and add, manual entry, usePaletteData
│   ├── activity/            ActivityPage, heatmaps, genres, period picker
│   └── settings/            SettingsPage
├── components/
│   ├── ui/                  shadcn primitives (vendored)
│   └── saga/                shared Saga components: Drawer (bottom sheet on phones), Picker, Chip, …
├── lib/                     categories.ts (presentation per category), events.ts, status.ts, themes.ts, …
└── styles/                  index.css (token contract, derived tokens), themes/*.css
```

- A feature imports `components/`, `lib/`, `@convex/_generated` and `@convex/shared`, and never another feature. `app/` is what composes features. ESLint enforces these boundaries.
- Data goes through `useQuery`, `useMutation` and `usePaginatedQuery` with generated refs. The one `fetch` is the cover upload POST to a Convex storage URL.
- The client reaches Convex through its own origin (Vite proxies `/api`), unless the build sets `VITE_CONVEX_URL` (the hosted demo, `vercel.json`). Vite reads no `.env` files, so the URL the Convex CLI writes to `.env.local` never leaks into a local build.
- A difference between categories goes in the category table (`convex/shared/categories.ts`, or `lib/categories.ts` for presentation). It doesn't go in a copied component or a `category ===` branch.
- The notes editor (Tiptap) and `/styleguide` are separate files, so the first page doesn't wait for them (`features/item/Notes.tsx`, `app/routes.tsx`).
- The URL is the state. The selected item is `/:category/:id` and filters live in the query string.
- The item page owns tracking, rating, progress and notes. "Edit details" covers details and nothing else.

A cover upload never passes through a function. The client scales the image down on a canvas (`features/item/resizeCover.ts`), asks `items.generateCoverUploadUrl` for a storage URL, POSTs the file there and calls `items.setCover` with the storage id. There is no server-side re-encoding.

`/styleguide` shows the tokens, the type roles and the real components on scratch data. Check a visual change there and on the real pages, at desktop and phone widths.

## Theme tokens

Colors come only from the theme contract ([ADR 0007](docs/adr/0007-theme-tokens-are-the-only-colors.md)). Every theme sets exactly these tokens in `src/styles/themes/<id>.css`, under `[data-theme="<id>"]`:

- surfaces `--background --surface --surface-raised --sidebar`, text `--foreground --muted-foreground`
- lines `--border` (dividers and cards), `--input` (the edge of every control) and `--ring`, accents `--primary --primary-foreground --destructive --destructive-foreground`
- `--status-<queued|active|paused|completed|dropped>` and each one's `-foreground`, data `--rating --chart-1..5`, plus `--radius` and `color-scheme`

A theme file has two blocks. The first copies the official upstream palette under its own names (`--kanagawa-sumiInk3`, `--ctp-mauve`, `--tn-blue`) and links to where it came from. The second maps those names onto the contract. Adding a theme means one such file and one line in `src/lib/themes.ts`. Derived tokens, such as shadcn's names, hover and selected states and shadows, are defined once in `src/styles/index.css`. A light theme can raise `--tint`, which strengthens the hover and track fills together.

Tailwind v4's `@theme` turns the tokens into utilities (`bg-surface`, `text-muted-foreground`, `bg-status-completed`, `fill-rating`), and components use those instead of writing `var(--x)`. Colors are mixed in `oklab`. `src/styles/themes.contrast.test.ts` reads every theme file and fails if status or muted text drops below 4.5:1 on the background or surface, or if muted text gets too close to the foreground. `bun run lint` rejects raw colors anywhere outside `src/styles/`.

The type roles live in `src/styles/index.css`, and components use them instead of ad-hoc sizes. IBM Plex Serif is for titles and your own words, Sans for controls and labels, and Mono for every value. Text of one kind never switches face.

| Role        | Face      | Size / line (px)     | Use                                                 |
| ----------- | --------- | -------------------- | --------------------------------------------------- |
| `t-display` | serif 500 | 32/37 (26 on phones) | the item title                                      |
| `t-title`   | serif 500 | 22/27                | page and shelf titles                               |
| `t-section` | serif 500 | 18/23                | section headings (History, Genres)                  |
| `t-note`    | serif 400 | 15/25                | your note                                           |
| `t-caption` | serif 400 | 14/18                | titles in lists and Activity rows                   |
| `t-body`    | sans 400  | 14/20                | controls, sentences, menus                          |
| `t-label`   | sans 500  | 12/16, muted         | labels and eyebrows                                 |
| `t-micro`   | sans 500  | 11/14                | tags, key hints, chart axes; the smallest text size |
| `t-value`   | mono 400  | 13/18, tabular       | dates, counts, ratings, progress, playtime          |

The rest of the scale is small and also lives in `index.css`:

- Spacing uses Tailwind's 4 px steps, with no parallel names. The smallest target on a phone is 44 px (`h-touch`, `size-touch`, `min-h-touch`).
- Each theme sets `--radius` (6 px in Kanagawa) and the other radii derive from it; covers get 2 px (`rounded-cover`). Nested shapes are concentric: the outer radius is the inner radius plus the inset.
- Motion has four durations: `exit` 100 ms for closing, `fast` 150 ms (the default) for hover, press and opening, `base` 200 ms for slides inside a control, `slow` 250 ms for page-level changes. Opening is a little slower than closing, and under reduced motion movement becomes a fade or nothing.
- Borders separate things. Shadows are only for what floats (the palette, popovers, sheets) and a hovered card.
- The one texture is paper grain (the `grain` utility) on the canvas, never behind notes, controls or overlays.

## Tests

The logic lives in the backend, so most of the tests do too. They describe behaviour and never reach into internals.

- Backend behaviour tests use `convex-test` and call public functions only, with one file per deep module. They are the bulk.
- Provider parser tests run on recorded JSON fixtures, with no network.
- There are a few component tests, only where the UI holds logic (the episode tracker, the palette, notes).
- One Playwright smoke (`bun run test:e2e`) runs against a throwaway `bun dev` stack and calls the live providers.

## Guardrails

Rules a tool can check live in the tool. `bun run check` runs before every commit and in CI:

- ESLint with `typescript-eslint` (including `no-floating-promises`), `@convex-dev/eslint-plugin` (no `filter` or `collect` in queries, argument validators, explicit table names) and import boundaries: features never import each other, providers never import each other, and the web app never imports `convex/model`.
- The raw-color check and the contrast test from Theme tokens above.
- knip for unused files, exports and dependencies; strict TypeScript, one config per side; Prettier.
- The unit and component tests. The Playwright smoke runs on demand, since it calls live providers.

## Golden examples

Copy these first.

| Pattern          | File                                           | Why                                                                             |
| ---------------- | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| Provider         | `convex/providers/tvmaze.ts`                   | search, lookup and episode guide, with a fixture-tested parser                  |
| Mutation         | `convex/items.ts` → `update`                   | validated args, one `model/items` call that records one event                   |
| Deep module      | `convex/model/events.ts`                       | the one writer of `events` and the `days` rollup                                |
| Feature folder   | `src/features/item/`                           | one detail frame, desktop and phone pages driven by the category table          |
| Shared component | `src/components/saga/Drawer.tsx`               | one component for the desktop drawer and the phone sheet, tokens only           |
| State control    | `src/features/item/values.tsx` → `RatingValue` | one control family, keyboard as a radio group                                   |
| Theme            | `src/styles/themes/kanagawa.css`               | upstream palette, then the token mapping                                        |
| Test             | `convex/progress.test.ts`                      | behaviour: "undo reverses the latest change, and the automatic start it caused" |
