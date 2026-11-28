# Saga

Saga is a local media library for anime, movies, series, books, and games. It offers an isolated interactive example library and a separate personal library. This source tree is a work in progress, not a supported packaged release.

## Run locally

The normal launcher is the guarded local Convex pair. The exercised platform is Linux x86_64 with Bun 1.4.3, Node.js 22.23.2, and npm available on `PATH`. First setup and the anonymous local backend download need network access. Node/npm are prerequisites for the current toolchain; a Node-free setup is not claimed. Do not use a runtime directory from another Saga installation.

From the repository root:

```sh
bun install --frozen-lockfile
mkdir -p "$HOME/.local/share"
data_root=$(mktemp -d "$HOME/.local/share/saga-XXXXXX")
chmod 700 "$data_root"
data_root=$(realpath "$data_root")
printf 'Keep this data root for restart: %s\n' "$data_root"
SAGA_DATA_ROOT="$data_root" bun run dev
```

Open <http://127.0.0.1:34391>. Save the printed absolute path; it is deliberately not discovered automatically. On a later start, use that same path: `SAGA_DATA_ROOT="/your/saved/saga-…" bun run dev`. Ctrl-C stops the launcher. The launcher binds its services to loopback and refuses occupied required ports rather than taking over another process.

The pair uses web `127.0.0.1:34391`, demo Convex `127.0.0.1:3210` (HTTP) / `3211` (site), and personal Convex `127.0.0.1:3220` / `3221`. `SAGA_WEB_PORT` changes only the web port. All five ports must be free. On first initialization the demo seeds one fictional Book; this is not the older ten-item curated demo. The app has five-category browsing/search/manual entry, Activity, Settings and demo/personal switching. The first-use choice is remembered; open tabs can retain their current choice, while a fresh load reads the latest shared preference.

No account, required credentials, `.env`, or secret-management service is needed. The default metadata providers are keyless; availability varies and manual entry is available. Provider search text goes to the chosen provider; remote artwork may contact its image host. Requests use your device's network connection, not a Saga proxy. This is not an offline mode. Personal notes and tracking are separate from provider text. Runtime state and caches live outside the source in separately owned per-library directories under the private data root. Local data is not encrypted by Saga.

Settings does not provide a general reset, import, or backup. A confirmed operator-only demo restore requires a captured baseline and does not affect personal data; it is not a personal-library backup. If initial setup is interrupted, preserve the directory: the launcher may refuse partial/unknown state and will not automatically delete or repair it. For a genuinely new setup with no existing library to retain, retry only with a different new empty private root, leaving the old one untouched. Resume an initialized library with its same root; no automatic migration is promised.

## Legacy commands and build

`bun run dev:legacy` starts the inherited Hono/SQLite stack. `dev:api`, `dev:web`, and `build:legacy` are also legacy commands; they are not the normal Convex application path. `bun run test:e2e` uses the legacy gateway/Vite fixture and is not Convex browser acceptance. The normal `bun run build` builds the local Convex client with explicit loopback demo/personal targets; it is a client build, not a packaged server or distribution. `build:client` is the raw Vite leaf command. `bun run typecheck` and `bun run test` remain mixed-backend checks.

## Limitations and license

Provider coverage/terms, third-party metadata and artwork permissions, privacy and license review, accessibility/responsive polish, packaging, and publication clearance remain incomplete. Local Convex is beta development infrastructure, not hosted authorization. Passing local checks is not publication approval.

The [MIT License](LICENSE) applies to Saga's original code and fictional demo content/artwork. Dependencies retain their own licenses. Provider metadata and remote artwork are separate; their terms, attribution, and reuse permissions require independent review.
