# Saga

Saga is a local media library for anime, movies, series, books, and games. This source tree is a work in progress, not a supported packaged release.

## Run locally

Linux x86_64 with Bun 1.4.3, Node.js and npm on `PATH` is the exercised setup. The first start downloads the anonymous local Convex backend, so it needs network access.

```sh
bun install --frozen-lockfile
bun dev
```

Open <http://127.0.0.1:34391>. `bun dev` runs one local Convex backend (`127.0.0.1:3220`) and the web app in place, both with hot reload; Ctrl-C stops both. It refuses to start if a Convex deployment or deploy key is set in your environment, or if a port is taken. Backend state lives in `.convex/` and the Convex CLI cache in `.saga-data/` (or `SAGA_DATA_ROOT`); both are gitignored. Delete `.convex/`, `.env.local` and `.saga-data/` for a fresh library. `SAGA_WEB_PORT` changes the web port.

No account or credentials are needed. The default metadata providers are keyless and availability varies; manual entry always works. Provider search text goes to the chosen provider, and remote artwork contacts its image host. Local data is not encrypted by Saga.

## Legacy commands and build

`bun run dev:legacy` starts the inherited Hono/SQLite stack. `dev:api`, `dev:web`, and `build:legacy` are also legacy commands; they are not the normal Convex application path. `bun run test:e2e` uses the legacy gateway/Vite fixture and is not Convex browser acceptance. The normal `bun run build` builds the local Convex client with explicit loopback demo/personal targets; it is a client build, not a packaged server or distribution. `build:client` is the raw Vite leaf command. `bun run typecheck` and `bun run test` remain mixed-backend checks.

## Limitations and license

Provider coverage/terms, third-party metadata and artwork permissions, privacy and license review, accessibility/responsive polish, packaging, and publication clearance remain incomplete. Local Convex is beta development infrastructure, not hosted authorization. Passing local checks is not publication approval.

The [MIT License](LICENSE) applies to Saga's original code and fictional demo content/artwork. Dependencies retain their own licenses. Provider metadata and remote artwork are separate; their terms, attribution, and reuse permissions require independent review.
