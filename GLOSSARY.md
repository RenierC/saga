# Saga

A personal tracker for the media one person watches, reads and plays: what's queued, what's on now, and what was finished, rated and noted. The language below is shared by the UI, the code and the docs.

## Items

**Item**:
One title being tracked (a film, a series, an anime, a book or a game), with its **details** and its **personal** layer.
_Avoid_: entry, media, title (as the record), card

**Category**:
The kind of medium an **item** is: anime, movies, series, books or games. Every item has exactly one, and it never changes.
_Avoid_: type, kind, media type

**Details**:
What describes an **item** whoever tracks it: title, year, description, genres, cover, and the fields of its **category** (director, studio, author, platform…). The **source** fills them; your edits win.
_Avoid_: metadata, info

**Personal**:
Your layer of an **item**: its **status**, **rating**, **revisit**, **note**, **progress** and **History**. Nothing from a **provider** ever lands here.
_Avoid_: user data, tracking data

## Tracking

**Status**:
Where an **item** stands for you: **Queued**, **Active**, Paused, Completed or Dropped. Each category shows Queued and Active in its own words (below); the status is the same.
_Avoid_: state, list

**Queued**:
The **status** of an item you mean to get to. Shown as Watchlist (anime, movies, series), Reading list (books) or Backlog (games).
_Avoid_: watchlist, backlog, planned (as the general name)

**Active**:
The **status** of an item you're on now. Shown as Watching, Reading or Playing.
_Avoid_: in progress, current, ongoing

**Start**:
Beginning a time through an **item**: moving it to **Active**, or a **past date** logged as its start.
_Avoid_: begin

**Finish**:
One time through an **item**, start to end. Finishing marks it Completed; finishing again is another finish.
_Avoid_: completion, playthrough, watch (as a noun)

**Count**:
How many **finishes** an **item** has, shown per category as "Watched", "Read" or "Finished" so many times. It can be corrected without recording a finish.
_Avoid_: completions, times completed

**Viewing**:
One time through a series or anime, with its own episode marks, numbered from the first. Other categories have **finishes** but no viewings.
_Avoid_: run, rewatch (as a noun), playthrough

**Progress**:
How far into an **item** you are: the episodes marked in the current **viewing** (series, anime), the page (books), or playtime and platform (games). Movies have none, only **finishes**.
_Avoid_: tracking

**Rating**:
Your score for an **item**, a whole number out of 10, or none.
_Avoid_: score, stars

**Provider rating**:
The **provider's** own score for an **item**, scaled to 10 and labelled with its name (IMDb, Kitsu…). Never your **rating**.
_Avoid_: rating (alone), community score

**Revisit**:
Whether you'd go through an **item** again: yes, not sure, or no (unanswered reads as not sure). Shown as Rewatch, Reread or Replay.
_Avoid_: again, rewatch (as the concept)

**Note**:
Your own writing about an **item**, one per item. Saves made close together are one **writing session**.
_Avoid_: review, comment, description

**Writing session**:
A stretch of saves to a **note** close together, recorded as one **event**.
_Avoid_: edit (as the event)

## Time

**Event**:
One recorded change to an **item** (added, a status change, a finish, episodes marked, a note written…) at the moment it happened.
_Avoid_: log entry, action, change (as the user-facing word)

**History**:
One **item's** **events**, newest first, on its page.
_Avoid_: log, timeline

**Activity**:
What the library did over a period (a week, a month, a year): the titles you moved on, a heatmap of days, and genres. Read from the **days**.
_Avoid_: overview, stats, dashboard

**Day**:
The rollup behind **Activity**: per local day, what each **item** did (events, episodes, whether it was finished or progressed).
_Avoid_: bucket, aggregate

**Past date**:
A **start** or a **finish** logged after the fact, on a day, a month or a year, as far as you remember it.
_Avoid_: backdate, historical entry

**Precision**:
How exactly a **past date** is known: to the day, the month or the year. An event known only to a month or a year counts in that period's totals but lands on no day.
_Avoid_: accuracy, granularity

## Sources

**Provider**:
An outside catalogue an **item** can be found in: Cinemeta (movies), TVmaze (series), Kitsu (anime), Open Library (books), Wikidata and Steam (games).
_Avoid_: API, integration, service

**Source**:
The one **provider** result an **item** is linked to. It fills empty **details**; a **manual** item has none.
_Avoid_: external id, match, origin

**Link**:
To make a **provider** result an **item's** **source** ("Find on a provider"). It changes **details** only, never the **personal** layer.
_Avoid_: relink, match, sync

**Manual item**:
An **item** added by hand, with no **source**. Everything works without one.
_Avoid_: custom item, offline item

**Episode guide**:
The names (and air dates) of an episodic **item's** episodes, read from its **source** when the Episodes list opens and never stored: seasons and names from TVmaze for a series, names for a Kitsu anime from TVmaze where it lists the same show, else from Kitsu. Lending names doesn't **link**: the source stays the one you picked. Without a guide, episodes are numbers.
_Avoid_: episode list (the tracker's rows), metadata

## Libraries

**Library**:
Your real data: every **item** with its **personal** layer and **events**. One deployment holds exactly one library.
_Avoid_: production, prod, database, instance, collection

**Scratch**:
A disposable stand-in for the **library**, for development and review. It can be filled from a library export and wiped at will.
_Avoid_: dev library, test library, sandbox

## Surfaces

**Shelf**:
The items of one **category**, or of all of them, filtered by **status** and sorted. The everyday way into the library.
_Avoid_: gallery, list, collection

**Palette**:
The one overlay for finding an **item** in the library and adding one, from a **provider** or by hand.
_Avoid_: command palette, search modal, quick add
