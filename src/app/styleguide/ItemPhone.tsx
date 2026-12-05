import { useHideOnScroll } from '@/components/saga/BottomBar'
import type { ItemDoc } from '@/features/item/facts'
import { ItemPagePhone } from '@/features/item/ItemPagePhone'
import { noActions, noSave, withOptions, type ItemOptions } from './ItemPage'
import { BottomBar } from './phone'

/** The real phone item page in a frame with the mock bottom bar (the real one is the shell's). */
export function ItemPhone({ item, itemOptions }: { item: ItemDoc; itemOptions: ItemOptions }) {
  const bar = useHideOnScroll()
  return (
    <div className="relative flex h-[52rem] flex-col">
      <div onScrollCapture={bar.onScrollCapture} className="grain min-h-0 flex-1 overflow-y-auto pb-20">
        <ItemPagePhone item={withOptions(item, itemOptions)} actions={noActions} saveNote={noSave} />
      </div>
      <BottomBar hidden={bar.hidden} current={null} />
    </div>
  )
}
