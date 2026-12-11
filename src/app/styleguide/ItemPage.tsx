import { isEpisodic } from '@convex/shared/categories'
import type { ItemDoc } from '@/features/item/facts'
import { ItemPageDesktop as RealItemPage } from '@/features/item/ItemPageDesktop'
import { getShelfLabel } from '@/lib/categories'
import { SAMPLE_PLATFORMS } from './parts'

export type ItemOptions = {
  trackerData: 'real' | 'none'
  /** Stand-in for a provider's platform list, since the scratch games were imported without one. */
  gamePlatforms: 'stored' | 'sample'
}

/** The sample item with the toggles applied: no episode data (a manual series), or a provider's platform list. */
export function withOptions(item: ItemDoc, options: ItemOptions): ItemDoc {
  if (options.trackerData === 'none' && isEpisodic(item.category))
    return { ...item, source: null, details: { category: item.category } } as ItemDoc
  if (options.gamePlatforms === 'sample' && item.progress.kind === 'play')
    return { ...item, details: { category: 'games', platform: SAMPLE_PLATFORMS } }
  return item
}

/** The real item page on a sample item. Edits to the item go to the scratch library; the ⋯ actions and the note
 * save do nothing here. */
export const noActions = {
  logDate: () => undefined,
  edit: () => undefined,
  changeCover: () => undefined,
  refresh: () => undefined,
  find: () => undefined,
  remove: () => undefined,
}
export const noSave = () => Promise.resolve()
/** Back on a sample item stays on the styleguide. */
export const sampleBack = (item: ItemDoc) => ({ to: '/styleguide', label: getShelfLabel(item.category) })

export function ItemPageDesktop({ item, options }: { item: ItemDoc; options: ItemOptions }) {
  return (
    <RealItemPage item={withOptions(item, options)} back={sampleBack(item)} actions={noActions} saveNote={noSave} />
  )
}
