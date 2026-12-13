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
bun dev                         # backend and web app with hot reload, http://127.0.0.1:34391
bun run check                   # lint, dead code (knip), typecheck, tests and format check, as the pre-commit hook runs them
bun run test:e2e                # Playwright smoke against a throwaway bun dev stack (calls the live providers)
```

`bun run build` builds the web client against the local loopback Convex target. It's a client build, not a packaged server or a release. [ARCHITECTURE.md](ARCHITECTURE.md) maps the modules and names the files to copy, and [GLOSSARY.md](GLOSSARY.md) defines the words.

### The Convex loopback patch

The pinned Convex CLI starts its local backend listening on every network interface, which would put your library on the local network. `patches/convex@1.50.0.patch` adds `--interface 127.0.0.1` so it listens on loopback only. `bun dev` looks for that change in the installed CLI and refuses to start without it. After upgrading `convex`, regenerate the patch for the new version. Run `bun patch convex`, add the same two lines to `runLocalBackend` in `node_modules/convex/dist/cli.bundle.cjs`, then run `bun patch --commit node_modules/convex`.

### The styleguide

<http://127.0.0.1:34391/styleguide> shows the theme tokens, the type roles and the real components on scratch data. Check a visual change there in every theme, at desktop and phone widths.

### Where the always-on library lives

Besides the disposable scratch library that `bun dev` serves, the `library:*` scripts run a long-lived one. It keeps its own worktree of `main`, its data and its backups in `$XDG_DATA_HOME/saga-convex` (`~/.local/share/saga-convex` by default), and `scratch:seed` and the CLI's `--library` look for it there too. Set `SAGA_LIBRARY_HOME` to an absolute path to move it. If you do, put the same path in `WorkingDirectory` in `scripts/saga-library.service`.

### The agent CLI

`bun run saga help` lists commands that search, add and update items from the terminal or from a JSONL batch. It targets scratch unless you pass `--library`, and every write is a dry run until you add `--apply`.

## Limitations and license

Provider coverage/terms, permissions for third-party details and artwork, privacy and license review, accessibility/responsive polish, packaging, and publication clearance remain incomplete. Local Convex is beta development infrastructure, not hosted authorization. Passing local checks is not publication approval.

The [MIT License](LICENSE) applies to Saga's original code. Dependencies retain their own licenses. Details from providers and remote artwork are separate; their terms, attribution, and reuse permissions require independent review.
