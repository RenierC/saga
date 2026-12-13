# Saga

Saga is a local media library for anime, movies, series, books, and games. This source tree is a work in progress, not a supported packaged release.

## Run locally

Linux x86_64 with Bun 1.4.3, Node.js and npm on `PATH` is the exercised setup. The first start downloads the anonymous local Convex backend, so it needs network access.

```sh
bun install --frozen-lockfile
bun dev
```

Open <http://127.0.0.1:34391>. `bun dev` runs one local Convex backend (`127.0.0.1:3220`) and the web app in place, both with hot reload; Ctrl-C stops both. It refuses to start if a Convex deployment or deploy key is set in your environment, or if a port is taken. Backend state lives in `.convex/` and the Convex CLI cache in `.saga-data/` (or `SAGA_DATA_ROOT`); both are gitignored. Delete `.convex/`, `.env.local` and `.saga-data/` for a fresh library. `SAGA_WEB_PORT` changes the web port.

No account or credentials are needed. The providers (Cinemeta, TVmaze, Kitsu, Open Library, Wikidata and Steam) need no keys, and their availability varies; manual entry always works. Provider search text goes to the chosen provider, and remote artwork contacts its image host. Local data is not encrypted by Saga.

## Development

```sh
bun install --frozen-lockfile   # also applies the patch in patches/
bun dev                         # backend + web app with hot reload, http://127.0.0.1:34391
bun run check                   # lint, dead code (knip), typecheck, tests, format check: the pre-commit hook
bun run test:e2e                # Playwright smoke against a throwaway bun dev stack (calls live providers)
```

`bun run build` builds the web client against the local loopback Convex target; it is a client build, not a packaged server or distribution. [ARCHITECTURE.md](ARCHITECTURE.md) maps the modules and the patterns to copy; [GLOSSARY.md](GLOSSARY.md) defines the words.

**The Convex loopback patch.** The pinned Convex CLI starts its local backend listening on every interface. `patches/convex@1.50.0.patch` adds `--interface 127.0.0.1` so it only listens on loopback, and `bun dev` checks the installed CLI for it: without the patch it refuses to start. After upgrading `convex`, regenerate the patch for the new version (`bun patch convex`, add the two lines to `runLocalBackend` in `node_modules/convex/dist/cli.bundle.cjs`, then `bun patch --commit node_modules/convex`).

**`/styleguide`** (<http://127.0.0.1:34391/styleguide>) is a live specimen of the theme tokens, type roles and the real components on scratch data. Check visual changes there, in every theme, at desktop and phone widths.

**Where the always-on library lives.** The `library:*` scripts, `scratch:seed` and the CLI's `--library` keep a long-lived library (its own worktree of `main`, its data and its backups) in `$XDG_DATA_HOME/saga-convex` (by default `~/.local/share/saga-convex`). Set `SAGA_LIBRARY_HOME` to an absolute path to put it elsewhere; `scripts/saga-library.service` then needs the same path in `WorkingDirectory`.

**The agent CLI:** `bun run saga help` searches, adds and updates items from the terminal or a JSONL batch; it targets the scratch library, and every write is a dry run unless `--apply`.

## Limitations and license

Provider coverage/terms, permissions for third-party details and artwork, privacy and license review, accessibility/responsive polish, packaging, and publication clearance remain incomplete. Local Convex is beta development infrastructure, not hosted authorization. Passing local checks is not publication approval.

The [MIT License](LICENSE) applies to Saga's original code. Dependencies retain their own licenses. Details from providers and remote artwork are separate; their terms, attribution, and reuse permissions require independent review.
