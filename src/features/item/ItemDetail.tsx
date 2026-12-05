import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import { EmptyState } from '@/components/saga/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import { useIsPhone } from '@/lib/useMediaQuery'
import { CoverDrawer } from './CoverDrawer'
import { EditDetailsDrawer } from './EditDetailsDrawer'
import { ConfirmRemove } from './ItemParts'
import { ItemPageDesktop } from './ItemPageDesktop'
import { ItemPagePhone } from './ItemPagePhone'

/** The page for any category (`/:category/:id`): the desktop reading column with its rail, or the phone's layered
 * rows. The ⋯ menu's actions open their overlays here. */
export function ItemDetail() {
  const { category, id = '' } = useParams()
  const item = useQuery(api.items.get, { id })
  const update = useMutation(api.items.update)
  const remove = useMutation(api.items.remove)
  const navigate = useNavigate()
  const phone = useIsPhone()
  const [overlay, setOverlay] = useState<'cover' | 'details' | 'remove' | null>(null)
  const [removing, setRemoving] = useState(false)

  if (item === undefined)
    return (
      <div className="space-y-4 p-5">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-32" />
      </div>
    )
  if (!item || item.category !== category) return <EmptyState title="Item not found" />

  const actions = {
    edit: () => setOverlay('details'),
    changeCover: () => setOverlay('cover'),
    remove: () => setOverlay('remove'),
  }
  const saveNote = async (text: string) => {
    await update({ id: item._id, change: { field: 'note', value: text } })
  }
  const Page = phone ? ItemPagePhone : ItemPageDesktop
  return (
    <>
      <Page item={item} actions={actions} saveNote={saveNote} />
      {overlay === 'cover' && (
        <CoverDrawer
          id={item._id}
          coverUrl={item.coverUrl}
          hasProviderCover={item.hasProviderCover}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay === 'details' && <EditDetailsDrawer item={item} onClose={() => setOverlay(null)} />}
      {overlay === 'remove' && (
        <ConfirmRemove
          title={item.title}
          busy={removing}
          onClose={() => setOverlay(null)}
          onConfirm={() => {
            setRemoving(true)
            remove({ id: item._id }).then(
              () => void navigate(`/${item.category}`),
              () => {
                setRemoving(false)
                toast.error('Could not delete this item')
              },
            )
          }}
        />
      )}
    </>
  )
}
