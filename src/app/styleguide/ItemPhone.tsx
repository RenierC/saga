import type { ItemDoc } from '@/features/item/facts'
import { ItemPagePhone } from '@/features/item/ItemPagePhone'
import { noActions, noSave, sampleBack, withOptions, type ItemOptions } from './ItemPage'

/** The real phone item page in a frame (the bottom bar is the shell's, so it isn't drawn here). */
export function ItemPhone({ item, itemOptions }: { item: ItemDoc; itemOptions: ItemOptions }) {
  return (
    <div className="relative flex h-[52rem] flex-col">
      <div className="grain min-h-0 flex-1 overflow-y-auto pb-6">
        <ItemPagePhone
          item={withOptions(item, itemOptions)}
          back={sampleBack(item)}
          actions={noActions}
          saveNote={noSave}
        />
      </div>
    </div>
  )
}
