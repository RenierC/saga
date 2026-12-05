import type { ItemDoc } from '../facts'
import { EpisodeTracker } from './EpisodeTracker'
import { PageProgress } from './PageProgress'
import { PlayLog } from './PlayLog'

/** The progress control the item's category needs: pages, a play log or the episode tracker. */
export function ItemProgress({ item }: { item: ItemDoc }) {
  const stored = item.details as Record<string, unknown>
  const totalOf = (key: string) => (typeof stored[key] === 'number' ? stored[key] : undefined)
  if (item.category === 'books' && item.progress.kind === 'page')
    return <PageProgress id={item._id} page={item.progress.page} totalPages={totalOf('totalPages')} />
  if (item.category === 'games' && item.progress.kind === 'play')
    return (
      <PlayLog
        key={item._id}
        id={item._id}
        playtimeMinutes={item.progress.playtimeMinutes}
        playedOn={item.progress.playedOn}
      />
    )
  if (item.category === 'series' || item.category === 'anime')
    return (
      <EpisodeTracker
        id={item._id}
        category={item.category}
        source={item.source}
        totalEpisodes={totalOf('totalEpisodes')}
        totalSeasons={totalOf('totalSeasons')}
      />
    )
  return null
}
