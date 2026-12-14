# Saga

Saga is a private media journal for anime, movies, series, books and games. Each item keeps your notes, your rating and a history of when you started, finished or rewatched it. The cover and synopsis are there so you can find your own words faster.

![An item page in Saga: Arrival, with a 10/10 rating, two paragraphs of notes in a serif face, and a history of when it was watched](.github/readme/item.webp)

It runs on your own machine, and nothing in it is public. There are no accounts, no followers and no public scores.

## Why I built it

Letterboxd, MyAnimeList, Goodreads and Backloggd each cover one medium. Seen as systems, they share one model: a title, a cover, a synopsis, some details and your rating. One set of those pieces covers every medium I care about, so I wanted one place, searched all at once, instead of five apps to log into.

Those sites put the media in front, with public scores, and your ratings and notes are often public by default. Saga is the other way round. What I think about something, my notes and my rating, is the main thing, and the media is the anchor. It's a notebook, not a social network.

I also wanted what those sites don't have: personal notes next to my own rating, a log of what I did and when, themes, a heatmap of my year, and a command palette. I come from launchers like Raycast, and fuzzy-finding across everything is a pattern I love, so the palette is how you move around Saga.

It started self-indulgent: what if I had a tracker that did everything I wanted? I took the good pieces of the others and turned them around so it's about me, not the media. If you'd like your own library like that, Saga might suit you too.

All-in-one trackers already exist. [Ryot](https://github.com/IgnisDa/ryot) and [Yamtrack](https://github.com/FuzzyGrim/Yamtrack) are self-hosted and cover more media types than Saga does, and apps like Sequel and Sofa do it on a phone. Saga's take is narrower: a private, personal-first journal for one person, driven from the keyboard.

<!-- OWNER: one or two sentences in your words on how Saga differs from Ryot or Yamtrack in use, if you want more than "private, personal-first, keyboard". -->

## A short tour

### The palette

Press `/` anywhere to search your whole library, or narrow it to one category. Press `+` to add something: it searches the current category's provider, and "Add manually" always works when a provider has nothing. This is how I use Saga day to day.

![Typing "s" after / finds an anime, movies and books in the library; then + switches to Add and searching "sicario" lists results from IMDb](.github/readme/palette.gif)

### The shelf

Each category is a shelf of covers with your status and rating on them. Filter by status, sort by rating, title, year or when you added it, and narrow by genre or to what you'd watch again. The labels use the word you'd say for each category: Watchlist for movies, Reading list for books, Backlog for games.

![The movies shelf, completed and sorted by rating: a grid of posters with a rating badge on each](.github/readme/shelf.webp)

### The item page

The item page holds your layer on top of the details: status, rating, whether you'd watch it again, progress (episodes by season, pages, or playtime and platform for games), your notes and the history. You can log a start or finish on a past date at day, month or year precision when that's all you remember. "Edit details" fixes the details when a provider got them wrong and never touches your notes.

<img src=".github/readme/phone.webp" alt="The same item page on a phone: cover and title, the status picker, the notes, then rating, rewatch and dates, with a bottom bar for Shelf, Search, Add, Activity and Settings" width="300">

It works on a phone too, and over HTTPS it installs as a web app.

### Activity

Activity is your history zoomed out across categories: a heatmap of the week, month, year or all time, the titles you made progress in, and how your genres rate. Other apps collect this data to target ads; Saga gives it back to you.

![Activity for a year: counts of titles, episodes, finishes and additions above a heatmap with a square per day](.github/readme/activity.webp)

### Themes

Saga ships with Kanagawa, Catppuccin Mocha, Catppuccin Latte and Tokyo Night.

![The Arrival item page switching from Kanagawa to Catppuccin Mocha, Tokyo Night and Catppuccin Latte](.github/readme/themes.gif)

## Run your own

The easiest way is Docker Compose. From a clone of this repository:

```sh
docker compose up -d
```

Open <http://127.0.0.1:34390>. The first start downloads the Convex backend and takes about a minute. Every start needs network access, because the Convex CLI checks for the latest backend version. Your library lives in the `saga-data` volume, so `docker compose down` and `up` keep it. Set `SAGA_PORT` to use another port.

The port is published on `127.0.0.1` only. If you want to reach Saga from other devices, that's your call: `tailscale serve` in front of it works as is. A reverse proxy on another hostname also needs that hostname in `allowedHosts` in `vite.config.ts`.

To back up, write an export into the volume and copy it out:

```sh
docker compose exec saga bun run library:export
docker compose cp saga:/data/exports ./saga-exports
```

Without Docker, you need [Bun](https://bun.sh) 1.4.5. Linux x86_64 is the tested setup. Run `bun install --frozen-lockfile`, then `bun run library:serve`. It keeps the library in `~/.local/share/saga-convex` (see [Where the always-on library lives](#where-the-always-on-library-lives)), and `bun run library:export` backs it up there. To keep it running, `scripts/saga-library.service` is a systemd user unit for it; point its `WorkingDirectory` at your clone.

No account or keys are needed. The providers (Cinemeta, TVmaze, Kitsu, Open Library, Wikidata and Steam) are free, and how well each one answers varies. What you type into a provider search goes to that provider, and covers load from their image hosts. Saga doesn't encrypt your local data.

## The agent CLI

`bun run saga` runs the same queries and mutations as the app from a terminal, so an agent can work on your library. I use it for the heavy lifting. When I started, my history was spread over Obsidian notes, spreadsheets of what I'd watched and folders of covers, and an agent turned that into one import. It also handles jobs that are easy to say and tedious to do. "Add all the mainline Alien movies" is trivial for an agent; by hand it's data entry, checking IMDb for each right entry and then adding all seven.

The agent looks up each id with `saga lookup movies alien` and writes one line per movie to a JSONL batch:

```jsonl
{"category":"movies","title":"Alien","source":"cinemeta:tt0078748","status":"queued"}
{"category":"movies","title":"Aliens","source":"cinemeta:tt0090605","status":"queued"}
```

Every write is a dry run until you add `--apply`:

```console
$ bun run saga apply alien.jsonl
Target: scratch (http://127.0.0.1:3220)
line  outcome  category  title                would
1     new      movies    Alien                add as queued
2     new      movies    Aliens               add as queued
3     new      movies    Alien³               add as queued
4     new      movies    Alien: Resurrection  add as queued
5     new      movies    Prometheus           add as queued
6     new      movies    Alien: Covenant      add as queued
7     new      movies    Alien: Romulus       add as queued

7 new.

Dry run: nothing changed. Add --apply to make these changes.
```

The dry run came first because I was importing my own library while I built Saga, and it caught problems before they landed. It's also a better loop: dry run, confirm, add, instead of bad entry, delete, retry. Running a batch twice adds nothing twice. The CLI targets the scratch library that `bun dev` serves unless you pass `--library`, and it exports a backup before it applies anything there. `bun run saga help` lists the commands.

## Design and type

<!-- DRAFT: design stance, for the owner to review or rewrite. -->

Saga is plain where you work and personal where you reflect. The palette, forms, pickers and dialogs behave the way you expect, with keyboard access and no surprises. The character goes into the places you read: the item page, your notes, Activity and the shelf. Calm means few loud things, not low contrast: every control looks like a control before you hover it, and a chosen state is obvious. There's no gamification, no streaks and no nagging.

<!-- END DRAFT -->

The themes are ones I've used for years in Neovim and VS Code. Kanagawa matched Saga's mood best, so it's the default. Each theme copies its official palette and maps it onto one small set of color tokens, and no color is allowed anywhere else in the code, so adding a theme means one CSS file and one line in `src/lib/themes.ts`.

The type is IBM Plex. I shortlisted typefaces for qualities like calm, rugged, neo-grotesque and vintage, compared them in a blind test, and Plex came out on top. It also lets each job have its own face while staying one family: Plex Serif for titles and your own words, Plex Sans for the interface, Plex Mono for dates, counts and ratings. Notes are in serif because books look best in serif on e-readers, and I wanted my notes to read like one.

## Stack

Saga is a React client over a local [Convex](https://www.convex.dev) backend, run with Bun.

Convex came out on top when I weighed what I wanted: realtime data, a simpler backend, TypeScript all the way through, a good developer experience, and a path to putting it online. Pragmatically, it ticked the most boxes at the time. The design doesn't depend on it much. The item lifecycle, the providers and the activity log are deep modules behind small interfaces, so swapping the backend and database is realistic. Saga has done it once already: it started as Hono and SQLite and moved to Convex. Running it locally keeps that choice open, makes self-hosting easy, and would make a hosted version easy too.

[ARCHITECTURE.md](ARCHITECTURE.md) maps the modules and names the files to copy when you add something, and [GLOSSARY.md](GLOSSARY.md) defines the words.

<!-- OWNER: one line on why Bun, if you want it here. readme-notes.md doesn't say. -->

## What I'd do differently

The rewrites broke one of my own rules: extract something once it repeats more than twice. The schema once had separate tables per category, and I changed frameworks partly to get easy online access. A lot of that looks obvious in hindsight. But I couldn't have designed it all up front in architecture docs and specs. I build something, try it, see how it feels, and iterate. Apps rarely end up as first planned; they grow through use. Holding to those principles sooner would have meant less drift.

## Development

```sh
bun install --frozen-lockfile   # also applies the patch in patches/
bun dev                         # backend and web app with hot reload, http://127.0.0.1:34391
bun run check                   # lint, dead code (knip), typecheck, tests and format check, as the pre-commit hook runs them
bun run test:e2e                # Playwright smoke against a throwaway bun dev stack (calls the live providers)
```

`bun dev` runs one local Convex backend (`127.0.0.1:3220`) and the web app, both with hot reload, and Ctrl-C stops both. It's a disposable scratch library: state lives in `.convex/` and the Convex CLI cache in `.saga-data/` (or `SAGA_DATA_ROOT`), both gitignored. Delete `.convex/`, `.env.local` and `.saga-data/` to start fresh. `SAGA_WEB_PORT` changes the web port. It refuses to start if a Convex deployment or deploy key is set in your environment, or if a port is taken. The e2e smoke needs Playwright's Chromium (`bunx playwright install chromium`).

`bun run build` builds the web client against the local loopback Convex backend. It's a client build, not a packaged server or a release.

### The Convex loopback patch

The pinned Convex CLI starts its local backend listening on every network interface, which would put your library on the local network. `patches/convex@1.50.0.patch` adds `--interface 127.0.0.1` so it listens on loopback only. `bun dev` looks for that change in the installed CLI and refuses to start without it. After upgrading `convex`, regenerate the patch for the new version: run `bun patch convex`, add the same two lines to `runLocalBackend` in `node_modules/convex/dist/cli.bundle.cjs`, then run `bun patch --commit node_modules/convex`.

### The styleguide

<http://127.0.0.1:34391/styleguide> shows the theme tokens, the type roles and the real components on scratch data. Check a visual change there in every theme, at desktop and phone widths.

### Where the always-on library lives

Besides the scratch library that `bun dev` serves, the `library:*` scripts run a long-lived one. It keeps its own worktree of `main`, its data and its backups in `$XDG_DATA_HOME/saga-convex` (`~/.local/share/saga-convex` by default), and `scratch:seed` and the CLI's `--library` look for it there too. Set `SAGA_LIBRARY_HOME` to an absolute path to move it. If you do, put the same path in `WorkingDirectory` in `scripts/saga-library.service`.

## Limitations and license

Saga is a personal project, not a supported release. Provider coverage and terms, permissions for third-party details and artwork, accessibility and packaging are still incomplete. Local Convex is development infrastructure in beta, with no authentication: anyone who can reach the port can read and change the library.

The [MIT License](LICENSE) applies to Saga's original code. Dependencies keep their own licenses. Details and artwork from providers are not covered by it; their terms and attribution are separate. The screenshots show a demo library with posters and covers from those providers.
