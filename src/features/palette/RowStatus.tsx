import { useMutation } from 'convex/react'
import { Check } from 'lucide-react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Picker, PickerButton } from '@/components/saga/Picker'
import type { Category } from '@/lib/categories'
import { STATUSES, STATUS_UI, statusWord, type Status } from '@/lib/status'

/** An added row's status: "✓ Watchlist ⌄", a menu on desktop and a sheet on phones, so a title you've already
 * finished goes in as Completed without leaving the palette. */
export function RowStatus({ itemId, status, category }: { itemId: Id<'items'>; status: Status; category: Category }) {
  const update = useMutation(api.items.update)
  return (
    <Picker
      label="Status"
      trigger={
        <PickerButton
          label="Status"
          value={statusWord(status, category)}
          icon={<Check size={13} aria-hidden="true" />}
          className={STATUS_UI[status].text}
        />
      }
      value={status}
      options={STATUSES.map((value) => ({ value, label: statusWord(value, category) }))}
      onChange={(value) => void update({ id: itemId, change: { field: 'status', value } })}
    />
  )
}
