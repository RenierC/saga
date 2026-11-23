export type EpisodeRange = { from: number; to: number };

export function compactEpisodes(numbers: Iterable<number>): EpisodeRange[] {
  const ranges: EpisodeRange[] = [];
  for (const episode of [...numbers].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && episode <= last.to + 1) last.to = Math.max(last.to, episode);
    else ranges.push({ from: episode, to: episode });
  }
  return ranges;
}

export function* episodesIn(ranges: EpisodeRange[]): Generator<number> {
  for (const { from, to } of ranges) for (let episode = from; episode <= to; episode++) yield episode;
}

export function nextUnmarkedEpisode(ranges: EpisodeRange[], maximum: number): number | null {
  if (!Number.isSafeInteger(maximum) || maximum < 1) return null;
  let next = 1;
  for (const range of ranges) {
    if (range.from > next) break;
    if (range.to >= next) next = range.to + 1;
    if (next > maximum) return null;
  }
  return next <= maximum ? next : null;
}

export function frontier(ranges: EpisodeRange[]): number { return ranges[0]?.from === 1 ? ranges[0].to : 0; }
export function countRanges(ranges: EpisodeRange[]): number { return ranges.reduce((n, range) => n + range.to - range.from + 1, 0); }
