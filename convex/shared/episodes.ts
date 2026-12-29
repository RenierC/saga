// Which episodes are marked, as ranges per season, and what each mark command does to them. The server applies it, and
// the client applies the same rule ahead of the server, so a click shows at once and the next one builds on it.
export type Range = { from: number; to: number }
export type Marks = { season: number; ranges: Range[] }[]

function toSet(ranges: Range[]) {
  const set = new Set<number>()
  for (const { from, to } of ranges) for (let episode = from; episode <= to; episode++) set.add(episode)
  return set
}

function fromSet(set: Set<number>): Range[] {
  const ranges: Range[] = []
  for (const episode of [...set].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1]
    if (last && episode === last.to + 1) last.to = episode
    else ranges.push({ from: episode, to: episode })
  }
  return ranges
}

/** `ranges` with episodes `from..to` marked. */
export function mark(ranges: Range[], from: number, to: number) {
  const set = toSet(ranges)
  for (let episode = from; episode <= to; episode++) set.add(episode)
  return fromSet(set)
}

/** `ranges` with episodes `from..to` unmarked. */
export function unmark(ranges: Range[], from: number, to: number) {
  const set = toSet(ranges)
  for (let episode = from; episode <= to; episode++) set.delete(episode)
  return fromSet(set)
}

/** What changed from `before` to `after`. */
export function diff(before: Range[], after: Range[]) {
  const was = toSet(before)
  const now = toSet(after)
  return {
    added: fromSet(new Set([...now].filter((episode) => !was.has(episode)))),
    removed: fromSet(new Set([...was].filter((episode) => !now.has(episode)))),
  }
}

/** The first episode not yet marked. */
export function nextUnmarked(ranges: Range[]) {
  const set = toSet(ranges)
  let episode = 1
  while (set.has(episode)) episode++
  return episode
}

/** The last episode of the unbroken run that starts at episode 1. */
export function frontier(ranges: Range[]) {
  return ranges[0]?.from === 1 ? ranges[0].to : 0
}

export function rangesOf(marks: Marks, season: number): Range[] {
  return marks.find((entry) => entry.season === season)?.ranges ?? []
}

export function withRanges(marks: Marks, season: number, ranges: Range[]): Marks {
  const others = marks.filter((entry) => entry.season !== season)
  return (ranges.length ? [...others, { season, ranges }] : others).sort((a, b) => a.season - b.season)
}

export type MarkCommand = { type: 'next' } | { type: 'only' | 'through' | 'unmark'; episode: number; season?: number }

/** Where a mark command lands: its season (the one being watched unless it names another) and that season's ranges
 * before and after. */
export function applyMark(viewing: { season: number; marks: Marks }, command: MarkCommand) {
  const season = command.type === 'next' ? viewing.season : (command.season ?? viewing.season)
  const before = rangesOf(viewing.marks, season)
  const episode = command.type === 'next' ? nextUnmarked(before) : command.episode
  const after =
    command.type === 'unmark'
      ? unmark(before, episode, episode)
      : mark(before, command.type === 'through' ? 1 : episode, episode)
  return { season, before, after, marks: withRanges(viewing.marks, season, after) }
}
