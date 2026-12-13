# Saga architecture

The module map, the seams and the patterns to copy. Words in **bold** are defined in [GLOSSARY.md](GLOSSARY.md); the decisions behind the shape are in [docs/adr/](docs/adr/).

Saga is a single-user tracker ([ADR 0006](docs/adr/0006-single-user-per-deployment.md)): a React client over a local Convex backend ([ADR 0001](docs/adr/0001-convex-for-data-and-server-logic.md)). Five **categories** share one `items` table ([ADR 0002](docs/adr/0002-one-items-table-across-categories.md)); a category differs only in its **details** fields, its **provider** and its kind of **progress**. Everything else is one code path.

| Category | Provider                                 | Progress                       |
| -------- | ---------------------------------------- | ------------------------------ |
| movies   | Cinemeta                                 | finishes only                  |
| series   | TVmaze                                   | episodes, by season            |
| anime    | Kitsu (episode names also from TVmaze)   | episodes, one season           |
| books    | Open Library                             | page                           |
| games    | Wikidata (any platform), Steam the floor | play log (playtime, played on) |

## How Convex is used

- **Queries** only read. The UI subscribes with `useQuery`, and Convex pushes a new result when anything it read changes.
- **Mutations** are one transaction each. Every user change is exactly one mutation.
- **Actions** are the only place `fetch` runs (providers). An action fetches, then calls one internal mutation to write.
- **Public functions are thin:** they validate their args (anything public is callable without the UI) and call plain helpers in `convex/model/`, which run inside the caller's transaction. Those helpers are the deep modules.
- Only `internal.*` functions are scheduled or run from other functions. `Date.now()` stays out of queries: the client passes periods.
- `ctx.db.get/patch/replace/delete` always name the table. Reads are indexed and bounded (`withIndex`, `take`, pagination).

## Tables (`convex/schema.ts`)

- `items`: one row per **item**: its details (a union with one variant per category), its personal layer (status, rating, revisit, note, progress, **count**), its source (`sourceKey` is `category:provider:id`, unique per library) and its cover (a URL, an upload in Convex storage, or none).
- `viewings`: one row per **viewing** of a series or anime, with its episode marks as ranges per season.
- `events`: the History log. Append-only, except that undo removes the event it reverses and a note's writing session keeps replacing its one event. Past dates carry a precision (day, month or year) ([ADR 0004](docs/adr/0004-past-dates-with-precision.md)).
- `days`: the Activity rollup, one row per local day (or month or year, for less precise dates), so a year of heatmaps reads at most 366 rows ([ADR 0003](docs/adr/0003-history-is-an-event-log-activity-reads-a-day-rollup.md)).
- `settings`: one row; its time zone decides which day an event belongs to.

## Backend (`convex/`)

```
convex/
  schema.ts
  shared/        plain TS with no ctx, imported by the backend, the web app and the CLI:
                   status.ts (the only list of statuses), categories.ts (the category table), providers.ts (the
                   provider table), finishes.ts (the pure start/finish/count rules), details.ts (the pure details
                   merge), sources.ts, genres.ts, titles.ts, year.ts, timeZone.ts, validators.ts
  model/         helpers that run inside a caller's transaction; not callable from the client
    items.ts       ★ item lifecycle: create (dedupes on sourceKey), personal fields, edit details, remove (cascades)
    details.ts     ★ details from a provider: link and fill apply the diff from shared/details.ts
    finishes.ts    ★ start, finish and count: applies the plan from shared/finishes.ts
    events.ts      ★ record(ctx, item, change): the only writer of `events`; it refreshes `days` too
    days.ts          the Activity rollup: recounts one title's day from its events
    covers.ts      ★ setCover: URL, upload or none; deletes a replaced upload in the same mutation
    progress.ts      page, playtime and episode commands; the only writer of `viewings`
    episodes.ts      range math for episode marks
    dates.ts         past dates: 'YYYY-MM-DD' | 'YYYY-MM' | 'YYYY' to a time and a precision
    shelf.ts palette.ts activity.ts   reads for the shelf, the palette and Activity
  items.ts library.ts progress.ts activity.ts settings.ts genreBackfill.ts   public functions
  providers/
    types.ts       ★ Provider: search(query) → hits, lookup(id) → details
    cinemeta.ts tvmaze.ts kitsu.ts openLibrary.ts wikidata.ts steam.ts   one provider each: fetch and parse
    games.ts animeGuide.ts   mixes behind the same seam (games: Wikidata with Steam; anime episode names)
    util.ts        fetch and text guards shared by the parsers
    index.ts       the actions: search, lookup, fill from source, episode guide
```

Rules:

- Only `model/` touches `ctx.db` for items, viewings and events.
- Providers import `types.ts`, `util.ts` and `shared/`: never each other, never `ctx.db`. Only `index.ts` combines them.
- No crons. The scheduler runs only two things: filling details from the provider after an item is added, and removing a deleted item's History in pages.

## The seams

**Item lifecycle** (`model/items.ts`, `model/finishes.ts`). Creating, updating and removing an **item** goes through `model/items.ts`. A status change, a **start**, a **finish** or a **count** correction goes through `model/finishes.ts`, which applies the pure plan in `shared/finishes.ts` (first progress starts a queued item, a finish marks it Completed and numbers it by date). The CLI's dry run folds the same plan, so a preview and the real write can't disagree.

**Providers** (`providers/`, `shared/providers.ts`, [ADR 0005](docs/adr/0005-providers-behind-one-seam.md)). Each catalogue implements `Provider` as pure fetch-and-parse code, tested on recorded fixtures in `providers/__fixtures__/`. `shared/providers.ts` is the one table of providers: names, labels, which categories each serves and which have an episode guide; the web app and the CLI read it too. The source you pick is the one kept, filling only replaces empty details (`shared/details.ts`, the same diff the "Find on a provider" drawer and the CLI preview show), and provider text never lands in your personal layer. Manual entry works with no provider at all.

**Activity and events** (`model/events.ts`, `model/days.ts`). `record(ctx, item, change)` is the only way into `events`, and it updates the `days` rollup in the same mutation. History reads `events` for one item; Activity reads `days` for a bounded period. On the web, `lib/events.ts` holds the wording: one exhaustive switch over the schema's `change` union.

**Finishes**. A **finish** is an event, not a counter: the count is derived and numbered by date, and can be corrected without inventing a finish. Past dates ("finished in 2019") record at local noon with the precision you knew.

## Frontend (`src/`)

```
app/          main.tsx (providers, error boundary), routes.tsx, Shell, Sidebar, styleguide/
features/
  library/      the shelf: ShelfPage, ShelfGrid, ShelfCard, useShelf, scroll and focus restore
  item/         ★ ItemDetail → ItemPageDesktop / ItemPagePhone, state controls (values.tsx), Notes, History, drawers
    progress/   ★ EpisodeTracker (series and anime)
  palette/      the search and add palette, manual entry, usePaletteData
  activity/     ActivityPage, heatmaps, genres, period picker
  settings/     SettingsPage
components/
  ui/           shadcn primitives (vendored)
  saga/         shared Saga components: Drawer (side drawer on desktop, bottom sheet on phones), Picker, Chip, …
lib/            categories.ts (presentation per category), events.ts, status.ts, themes.ts, providerSearch.ts, …
styles/         index.css (the token contract and derived tokens), themes/*.css
```

Rules:

- A feature imports `components/`, `lib/`, `@convex/_generated` and `@convex/shared`, never another feature. `app/` composes features. ESLint enforces these boundaries.
- Data goes through `useQuery`, `useMutation` and `usePaginatedQuery` with generated refs. No `fetch` except the cover upload POST to a Convex storage URL.
- A category difference goes in the category table (`convex/shared/categories.ts`, or `lib/categories.ts` for presentation), not a copied component or a `category ===` branch.
- The URL is the state: the selection is `/:category/:id`, filters are the query string.
- The item page owns tracking, rating, progress and notes; "Edit details" covers details only.

`/styleguide` is a live specimen of the tokens, type roles and the real components on scratch data. Check visual changes there and on the real pages, at desktop and phone widths.

## Theme tokens

Colors come only from the theme contract ([ADR 0007](docs/adr/0007-theme-tokens-are-the-only-colors.md)). Every theme sets exactly these, in `src/styles/themes/<id>.css` under `[data-theme="<id>"]`:

- surfaces `--background --surface --surface-raised --sidebar`; text `--foreground --muted-foreground`
- lines `--border --input --ring`; accents `--primary --primary-foreground --destructive --destructive-foreground`
- `--status-<queued|active|paused|completed|dropped>` and their `-foreground`; data `--rating --chart-1..5`; `--radius`; `color-scheme`

A theme file has two blocks: the official upstream palette under its own names (`--kanagawa-sumiInk3`, `--ctp-mauve`, `--tn-blue`) with a link to its source, then the mapping onto the contract. A new theme is one such file plus one line in `src/lib/themes.ts`. Derived tokens (shadcn's names, hover and selected states, shadows) are defined once in `src/styles/index.css`.

Tailwind v4's `@theme` exposes the tokens as utilities (`bg-surface`, `text-muted-foreground`, `bg-status-completed`, `fill-rating`); components use those rather than `var(--x)`. Mix colors in `oklab`. `src/styles/themes.contrast.test.ts` checks every theme: status and muted text reach 4.5:1 on the background and surface, and muted text stays distinct from the foreground. `bun run lint` rejects raw colors outside `src/styles/`.

Type carries the personality: IBM Plex Serif for titles and your own words, Sans for controls and labels, Mono for every value. The role classes (`t-display`, `t-title`, `t-note`, `t-body`, `t-label`, `t-value`, …) live in `src/styles/index.css`.

## Tests

Logic lives in the backend, so tests do too. They describe behaviour, never internals.

1. **Backend behaviour tests** with `convex-test`, calling public functions only: one file per deep module.
2. **Provider parser tests** on recorded JSON fixtures, with no network.
3. **A few component tests** where the UI holds logic (the episode tracker, the palette, notes).
4. **One Playwright smoke** (`bun run test:e2e`) against a throwaway `bun dev` stack; it calls live providers.

## Golden examples (copy these first)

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
