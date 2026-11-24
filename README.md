# Saga

Saga is a local media-library app for anime, movies, series, books, and games. It includes an isolated example library and a separate empty personal library. This source tree is a work in progress, not a supported distribution or publication-ready release.

## Run locally

Install Bun (the project uses Bun 1.4.3), then install the locked dependencies from the repository root:

```sh
bun install --frozen-lockfile
bun run dev
```

Open <http://127.0.0.1:34391>. On first launch, choose **Try demo** for the example library or **Start my library** for an empty personal library. The choice is remembered; Settings lets you switch between them and revisit the demo. The demo contains ten fictional examples (two per category) with bundled original typographic/abstract SVG illustrations. Its records are examples, not reviews or recommendations. Resetting the demo affects only the demo library; personal data is stored separately.

No account, `.env` file, provider credential, or external secret-management service is required to start. Keyless provider defaults are Kitsu (anime), Cinemeta (movies), TVmaze (series), Open Library (books), and Steam Store (games). Coverage and availability vary, and manual entry is available. Optional richer/keyed-provider configuration is not included in this build; account sync and hosted sync are not provided.

## Local processes and data

The combined launcher starts the loopback-only web app, gateway, and separate demo and personal API processes. Default addresses are web `127.0.0.1:34391`, gateway `127.0.0.1:34390`, demo API `127.0.0.1:34392`, and personal API `127.0.0.1:34393`. Browser requests use the gateway; the child API ports are internal. The launcher refuses occupied ports, removes inherited provider variables from child processes, and stops only processes it started.

The default runtime database files are `.saga-data/demo.sqlite` and `.saga-data/personal.sqlite`. The directory is ignored by Git. Library records, notes, tracking, and uploaded cover images are local app data and are not encrypted by Saga. Do not point this source copy at another Saga installation's database. Browser storage also remembers interface preferences and the initial library choice; open tabs retain their active library.

Provider searches send search text to the selected metadata service. Provider-linked items may request missing metadata, and remote covers load from their image hosts. These services receive your network IP address and normal request metadata; search providers also receive the query. Requests use your device's connection, not a Saga-hosted proxy. Manual entry with a local image avoids provider lookup for that entry, but it is not a global offline control: other provider-linked records or remote covers can still make requests. Do not put secrets in search queries or remote image URLs. Saga does not encrypt local database files.

Settings exports are downloaded locally, but import/restore and automatic backups are not implemented; exports are not a verified backup mechanism, especially for local cover images. Demo reset/deletion does not delete the personal library.

For separate development processes, use `bun run dev:api` or `bun run dev:web`. API and web settings include `SAGA_API_PORT`, `SAGA_WEB_PORT`, and `SAGA_WEB_ORIGINS`; the combined launcher also supports `SAGA_GATEWAY_PORT`, `SAGA_DEMO_API_PORT`, `SAGA_PERSONAL_API_PORT`, and `SAGA_DATA_ROOT`. Use a fresh data root for isolated work.

## Convex migration preview

The separate Convex preview is a work in progress; `bun run dev` above still starts the legacy stack. On Linux x86_64, install the locked dependencies with Bun and choose a new, private, absolute data directory outside this source tree. For example:

```sh
install -d -m 700 "$HOME/.local/share/saga-convex-preview"
SAGA_DATA_ROOT="$HOME/.local/share/saga-convex-preview" bun run convex:local
```

Open <http://127.0.0.1:34391>. The preview starts separately owned demo and personal Convex targets on loopback ports 3210/3211 and 3220/3221. It requires those ports and the web port to be free; `SAGA_WEB_PORT` changes only the web port. The first launch downloads the anonymous local Convex backend and initializes a fictional Books example in the demo. Restart with the same data directory to retain each library. Do not point it at another Saga installation or expose these loopback services. Stop the launcher with Ctrl-C and wait for it to exit. Activity, full Settings and demo reset, gallery and palette integration, and personal-library transfer remain future work in this preview. Local Convex is beta development infrastructure, not hosted authorization or a supported release.

If first initialization is interrupted, the next launch may refuse incomplete state rather than repair it automatically. Stop the launcher and preserve that data directory; do not delete marker, configuration, or library files to bypass the refusal. If this was your first setup and you have no existing library to retain, you can try again with a different new, private, empty absolute `SAGA_DATA_ROOT`, leaving the original directory untouched. For an existing library, preserve its original data directory and investigate the refusal instead of replacing or deleting its state.

The paired preview has been exercised with fresh anonymous data and this checkout's installed dependencies. A clean-machine install and operation without Node have not yet been verified for this launcher.

## Checks

```sh
bun run typecheck
bun run test
bun run build
bun run test:e2e
```

The Playwright suite uses disposable isolated loopback services on gateway `33190`, demo API `33191`, personal API `33192`, and web `33004` by default. It fails rather than reusing existing servers, so ensure those ports are free. Install its browser once with `bunx playwright install chromium`. Failure screenshots and traces are saved under `test-results/`; set `SAGA_E2E_CAPTURE_DIR` to choose screenshot output. Tests use disposable storage and must not be aimed at personal data.

## Limitations and license

Saga is unfinished. Provider coverage and terms, third-party metadata and artwork permissions, privacy and license review, accessibility and responsive polish, packaging, and publication clearance remain incomplete. Passing local checks is not publication approval. Do not treat the source license as permission to publish or deploy this preparation copy.

The [MIT License](LICENSE) applies to Saga's original code and bundled fictional demo content/artwork. Third-party dependencies retain their own licenses. Provider metadata and remote artwork are separate and are not relicensed by the MIT grant; their terms, attribution, and reuse permissions require their own review.
