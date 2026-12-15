# Saga design brief

This is the taste behind Saga's interface, written down so UI choices have something to answer to. It started as an interview before the design work and was updated with what that work decided. Where a choice isn't covered here, don't fall back on a generic look; work out what fits this page.

## What Saga is, as a design problem

Saga is the inverse of a media tracker. A tracker is about the media; Saga is about your relationship with the media. The media is only an anchor. The shelf of covers is a bookshelf you browse at a distance. The item page is where the relationship lives: the facts that help you decide, and your own words, written while the opinion was fresh.

The test case is real. On a call, a friend asks for your full take on a series. You open its page and walk through it, reading what you wrote. The item page should read well out loud. Your words come first, and the facts support them.

The people Saga suits are the kind who would otherwise build this in Obsidian. They care about their notes and like keyboard-driven tools, and they want more personality than a SaaS dashboard without the clerk work of a hand-built vault.

## A notebook with frontmatter

An item page is like an Obsidian note. At the top there's frontmatter: cover, status, rating, progress, dates. Below it is free writing, two lines or six paragraphs. My two tastes map onto that structure:

|       | Tech side                                                                      | Notebook side                                                     |
| ----- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Taste | terminals, TUIs, synthwave, pixels, Apple's crispness                          | dark academia, warm ink, paper grain, minimalism, art deco        |
| Owns  | frontmatter, metadata, numbers and dates, the palette, keyboard flow, controls | your notes, titles, Activity and the monthly look-back, the shelf |
| Feels | precise, tabular, crisp                                                        | warm, typeset, unhurried                                          |

Plain where you work, personal where you reflect. The working surfaces (navigation, palette, forms, dialogs, status pickers, focus, loading and errors) follow established practice: shadcn/Radix behavior, keyboard access and accessibility, no surprises. Character goes into the reflective surfaces: the item page, your notes, Activity, empty states, microcopy and the shelf. Keep shadcn's bones and replace its skin.

## Principles

1. **Quiet, with a few signature moments.** The interface recedes so your content speaks. The signature moments are the item page header, how notes are typeset, the shelf, and the monthly look-back.
2. **App and journal, divided by surface.** Working surfaces behave like an app: quick entry, keyboard, palette. Reading surfaces are typeset like a journal, with a good line length, real hierarchy and room to breathe.
3. **Dense where it means something.** The frontmatter is dense and always visible, and the shelf shows status and rating at a glance. Your notes are the main content. Only what's really secondary folds away: the full history, the provider's synopsis, credits. Don't hide everything behind accordions, and don't put everything on screen at once.
4. **Character survives every theme.** Themes change color (Kanagawa is the default and the reference), so personality has to come from type, spacing, texture, layout, motion and copy.
5. **Calm never costs legibility.** Quiet means few loud things, not low contrast. Everything you can act on looks actionable at rest, with a border, a fill or a chevron, not only on hover. A chosen state is obvious at a glance, filled and outlined, in its color where it has one. Unchosen options stay readable. Text meets 4.5:1, and phone targets are 44 px. A screen that reads like an editorial page where you can't tell what's clickable has failed, however calm it looks.
6. **Non-prescriptive.** Saga serves your habits. It never nags, gamifies or pushes.
7. **One way to do each thing.** One placeholder for a missing cover, one chip, one status picker, one palette for search and add.

## What you do on each surface

These are activities, not layouts. What you need to do on each surface is fixed; where things sit and what shape they take can change.

**How it's used.** About 90% on a laptop, the rest on a phone. The shelf and the item page daily or every other day, Activity weekly or monthly, Settings rarely. Usually one person at the controls, sometimes with someone alongside.

**Navigation and category.** Know where I am. Switch between categories (anime, movies, series, books, games, all). The current category is the default for adding: when I open the palette to add, it's already set.

**Narrowing the shelf.** Show only one status (only my watchlist, only what I'm in the middle of). Sort by rating, recently added, and so on. Narrow by genre or to what I'd watch again. I do these often and quickly.

**The shelf.** Read it at a glance, like book spines: my own state (status, rating) and enough about the media to recognize it. Covers ground me and help me find things. Seeing my own rating on a cover is often what reminds me which one it is. I use the shelf to find a specific item and to browse when choosing what's next.

**Item page.** See what the media is (synopsis, year, genre and so on), then add my own layer on top: status, rating, where I am (episode, page, playtime), notes, the timeline of what I did, and whether I'd watch it again. Correct the details when the source got them wrong ("Edit details" covers details only). It should read well out loud. What I come here for, most common first:

1. Change status: active when I start, completed when I finish.
2. Jot a quick note, two lines about something that just happened (mostly games so far; books would be the same).
3. Recall: my rating, my notes, whether I'd watch it again, and sometimes when things happened.

**Activity.** My history zoomed out, across categories: what I engaged with, when, and how much. This is my own analytics. Other apps collect this data to target ads and never show it to you; Saga gives it back so I can see my habits and look things up quickly.

**Settings.** Choose a theme, look up the shortcuts, choose which categories show and in what order. Hiding a category hides it everywhere, the palette included.

**Command palette.** The main way to find and add things, summoned from anywhere.

- `/` searches the whole library by default, and I can narrow it to a category.
- `+` adds: quick entry from a provider search in the current category, plus a way into manual entry, which always works without a provider.
- I use the keys; other people need a visible way to click it open.

### Journeys

**Pick something to watch together.** Someone asks "what do we watch?". I ask the mood: horror, funny, serious, or a genre. Then I browse, either the watchlist for something new or Completed for a rewatch (that's where "would watch again" pays off). Sometimes they're next to me looking at it.

**Queue it while I remember.** "I should add that game to my backlog." I add it from the palette and, while I'm there, often set its status or start tracking it straight away.

**Recall for a conversation.** A friend asks "what did you think of that game?" or "did you watch Arrival?". I search for it and check the title and cover to be sure it's the one I'm thinking of (not the Prometheus one; the slow, calm one with the squid-like aliens). Then I read my rating, my notes and sometimes the timeline. The page has to ground me fast and then read well out loud. The rating and "would watch again" are messages from my past self.

## Type

Type carries most of the personality. Each face has one job: serif for your words and titles, mono for frontmatter values (dates, counts, ratings, progress), sans for controls and labels. Text of one kind never switches face. Shelf card titles are the one exception and stay sans, for legibility at card size.

The family is IBM Plex: Serif, Sans and Mono, one superfamily, so it holds together by design. I picked it over a more literary pairing (Newsreader with JetBrains Mono) and a single sans. Source, Fraunces with DM, and Crimson Pro with Space were also in the running. Notes get a reading measure of about 60–70 characters per line and a generous line height.

The sizes and roles are in [ARCHITECTURE.md](../ARCHITECTURE.md#theme-tokens).

## Color and material

- Warm ink on dark paper. My long-time themes are Kanagawa (my OS theme), Tokyo Night Storm, Atom One and Gruvbox. Themes come from their official palettes through the token layer, so no color lives outside a theme.
- Status is a quiet signal: a dot and a word, or the word in its color. It's never a saturated fill on art.
- Covers and your words are the loudest things on a page.
- Paper grain, subtly, on the page canvas only: static, low opacity, tuned per theme. Cards, popovers, inputs, the palette and the space behind notes stay flat.
- Material is hinted at, never imitated. No leather, torn edges, page curls or drop shadows faking paper. Borders separate things, and shadows are only for what floats.

## Motion

- Soft and purposeful: 100–250 ms, ease-out, with opening a little slower than closing. States transition rather than snap: hover, the sidebar collapsing, drawers, the palette. Past 250 ms it reads as slow. Everything respects reduced motion.
- Shelf covers lift and zoom on hover.
- A signature moment worth trying: opening an item from the shelf, with the cover moving into the item page header, like taking a book off the shelf.
- No card flips, bounces or attention-seeking motion.

## Patterns

- **Buttons.** Primary is the filled accent, at most one per view. Secondary is outlined. Quiet is text only. Labels never end in "…".
- **Chips.** The selected one is filled and bordered; the rest stay quiet until hovered.
- **Pickers.** A menu on desktop, styled like the status picker, never a native `<select>`. On a phone every picker is a bottom sheet.
- **Counts** are in mono. On the shelf only the selected status shows its count.
- **Desktop shell.** A quiet sidebar with a row per category and an All row, Search with a filled Add beside it, and a toggle that collapses it to a rail.
- **Phones.** One top bar per screen with the page title; on the shelf the category is the title, and tapping it opens the category sheet. A bottom bar for Shelf, Search, Add, Activity and Settings, which hides while you scroll down. No menu button and no floating button.
- **One page width** for the item page, Activity and Settings.

## Voice and words

- Calm, serious and plain. Saga states things; it doesn't cheer, ask questions or sell. The only expressive voice in Saga is yours, in your notes.
- Specific to Saga rather than generic: "Nothing on your watchlist.", "No notes yet.". Not "No items", not "Your list is empty! Start adding…".
- Use the word you'd actually say for each category. The schema keeps `queued`; the UI shows Watchlist (movies, series, anime), Reading list (books) and Backlog (games), the same word on the shelf, the item page, the palette and Activity. Where categories mix (the All shelf, Activity filters), it's Queued. The words live in one place, the category table in `convex/shared/categories.ts`.
- Plain errors under their field, with Retry where it helps.
- Sentence case, no ampersands, no "successfully", "simply" or "just".

## Never

- Marketing, SEO or corporate wording and looks
- Emoji in the UI
- Exclamation marks
- Gradients, without a very good reason
- RGB gamer aesthetics, neon or glow
- Mascots, gamification, streak pressure
- The default SaaS look (stock shadcn left unstyled)
- Dated skeuomorphism
- Header art or illustrations
