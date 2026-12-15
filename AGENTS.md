# Saga

A single-user media tracker (anime, movies, series, books, games): a React client over a local Convex backend, run with Bun. This file is for anyone working on the code, people and coding agents alike. Put your own machine's setup and private rules in `AGENTS.local.md` (gitignored); `CLAUDE.md` loads both.

## Read first

- `ARCHITECTURE.md`: the module map, the seams and the golden examples. Copy those patterns first.
- `GLOSSARY.md`: what the words (item, details, finish, viewing, …) mean. Use them in code and copy.
- `docs/adr/`: why the shape is what it is.
- `docs/design-brief.md`: the reference for UI choices.

## How to work

- **A running app beats paperwork.** Boot the app at the start and end of a change. A change is done when it works in the real app in a browser, not when the tests are green.
- One task per branch, cut from `main` (`feat/…`, `fix/…`, `chore/…`). `bun run check` must pass before each commit (the pre-commit hook runs it).
- Evidence is a short note in the commit or PR: what you checked and how.
- Time-box rabbit holes to about an hour, then take the simplest option that works.
- Keep delegation cheap: work inline, and use subagents only for broad searches.
- Development happens on the scratch library that `bun dev` serves. It's disposable. A long-lived library (`library:*` scripts) holds real data: never wipe, reseed or reimport it, and change it only through the app or the CLI, after `bun run library:export`.

## Code principles

- Size matches the problem: a single-user tracker. No retry/intent/job/restore machinery unless a real failure calls for it.
- One way to do each thing. Deep modules at the seams (item lifecycle, providers, Activity): small interface, logic hidden behind it. Elsewhere, plain direct code.
- Rule of three: duplicate once, extract on the third copy. Never fork a component or module to change one detail.
- The schema is a design artifact. Change it when the model is wrong; don't add a table to avoid changing one.
- Leave it cleaner: delete what your change made dead in the same commit.
- Tests describe behavior, not internals. Add them where things broke or are easy to break.

## Conventions

**Convex (`convex/`)**

- `_generated/` is codegen output. Never hand-edit it.
- Use generated `api`/`internal` refs and typed IDs. Validate args on every public function, since anything public is callable without the UI.
- Prefer indexed, bounded reads (`withIndex`, `take`, pagination) over full-table scans.
- Await all DB, storage and scheduler work. One logical change is one mutation. External I/O happens in actions.
- `convex@1.50.0` is patched (`patches/`) to keep the local backend on loopback. Check the installed package's types before relying on newer docs.

**Web (`src/`)**

- Colors come only from the theme tokens: the contract in `src/styles/index.css`, set per theme in `styles/themes/*.css` (upstream palette, then mapping). No raw colors anywhere else; use the token utilities (`bg-surface`, `text-status-queued`, …). If something doesn't change when you switch themes, it's a bug.
- Components own their styles (Tailwind utilities, `cva`). A custom class must earn its keep and lives in a CSS file next to its component (`app/shell.css`, `features/*/*.css`).
- UI is built from shadcn/Radix plus shared Saga components. No second component or styling system.
- Data goes through Convex React hooks with generated refs. No ad-hoc `fetch` writes.
- Detail pages own tracking, rating, progress and notes; "Edit details" covers metadata only.
- Manual entry always works without a provider. Provider text never goes into personal notes. The source the user picks is the one you keep; never swap in the first search hit.

**Visual changes:** check the loaded page at desktop and narrow width in a browser, with overlays open where relevant, and on `/styleguide` in every theme.

## Commands

Bun 1.4.5 and the single root `bun.lock`. After `bun install --frozen-lockfile`:

- `bun dev` starts one local Convex backend and the web app in place, with hot reload, at http://127.0.0.1:34391. Ctrl-C stops both. State is in `.convex/` and `.saga-data/` (gitignored); delete them and `.env.local` for a fresh scratch library.
- `bun run check` is what the pre-commit hook runs: `lint` (ESLint with Convex rules and import boundaries, plus a CSS raw-color check), `knip` (dead code), `typecheck`, `test`, and `prettier --check`. `bun run format` fixes formatting. `bun run build` builds the client.
- `bun run test:e2e` runs the Playwright smoke against `bun dev` (starts it if none is up; hits live providers; needs `bunx playwright install chromium`).
- **The long-lived library:** `bun run library:serve` runs it in the foreground (built client at http://127.0.0.1:34390, Convex on 3240/3241), with its data and backups under `$XDG_DATA_HOME/saga-convex` or `SAGA_LIBRARY_HOME`. `bun run library:export` backs it up into `exports/` there (it must be running). `scripts/saga-library.service` is a systemd user unit for it.
- **Seed scratch with the real library:** with `bun dev` running, `bun run scratch:seed` replaces everything in scratch with the newest export. It only reads the export and only ever targets scratch.
- **Agent CLI:** `bun run saga help` lists the commands and `bun run saga <cmd> --help` explains one. It targets scratch unless `--library`, and every write is a dry run unless `--apply` (which backs up the library first). Batches are JSONL (`saga apply --help`). Use it to change data instead of ad-hoc scripts.
- Maintenance scripts hit scratch unless `SAGA_DATA_ROOT` points at the library's data folder.
- TypeScript is pinned to 6.0.x because typescript-eslint needs the JS compiler API that TS 7 dropped. Revisit when typescript-eslint supports TS 7.
- CI (`.github/workflows/ci.yml`) runs `bun run check` on every push and pull request; the e2e smoke runs only when started by hand, because it calls live providers.

Bind services to loopback, and stop only processes you started: stop `bun dev` with Ctrl-C or by its own PID, never `pkill -f` by script name, since a running library uses the same scripts. Use `bun dev`, not a bare `convex dev`/`deploy`: it runs the patched CLI with an isolated HOME and refuses cloud credentials.
