import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import { EmptyState } from '@/components/saga/EmptyState'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { categoryOf, getShelfLabel, isShelf } from '@/lib/categories'
import { saveFailed } from '@/lib/toasts'
import { errorText } from '@/lib/utils'
import { useIsPhone } from '@/lib/useMediaQuery'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { CoverDrawer } from './CoverDrawer'
import { EditDetailsDrawer } from './EditDetailsDrawer'
import { FindOnProviderDrawer } from './FindOnProviderDrawer'
import { ConfirmRemove } from './ItemParts'
import { ItemPageDesktop } from './ItemPageDesktop'
import { ItemPagePhone } from './ItemPagePhone'
import type { ItemDoc } from './facts'

/** The page for any item (`/:shelf/:id`, the shelf being its category or All): a Back link to that shelf with the
 * filters it had, then the desktop reading column with its rail or the phone's layered rows. The ⋯ menu's actions
 * open their overlays here. */
export function ItemDetail() {
  const { category: shelf, id = '' } = useParams()
  const { search } = useLocation()
  const item = useQuery(api.items.get, { id })
  const update = useMutation(api.items.update)
  const remove = useMutation(api.items.remove)
  const navigate = useNavigate()
  const phone = useIsPhone()
  const refresh = useAction(api.providers.index.refresh)
  const [overlay, setOverlay] = useState<'cover' | 'details' | 'find' | 'match' | 'remove' | null>(null)
  const [removing, setRemoving] = useState(false)
  useDocumentTitle(item?.title ?? null)

  if (item === undefined)
    return (
      <div className="@container px-4 py-6 @3xl:px-8 @3xl:py-8" role="status" aria-label="Loading">
        <div className="mx-auto max-w-[60rem] space-y-8">
          <div className="flex items-start gap-4 border-b border-border pb-8 @4xl:gap-8">
            <Skeleton className="aspect-[2/3] w-20 shrink-0 @4xl:w-40" />
            <div className="flex-1 space-y-4">
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-16 w-full" />
            </div>
          </div>
          <Skeleton className="h-40 w-full @4xl:w-[40rem]" />
        </div>
      </div>
    )
  if (!item || !isShelf(shelf) || (shelf !== 'all' && item.category !== shelf))
    return <EmptyState title="This item isn’t in your library." />

  const actions = {
    edit: () => setOverlay('details'),
    changeCover: () => setOverlay('cover'),
    // A linked item refills its blanks from its source at once; one nothing can refresh looks for its source.
    refresh: () => void refreshDetails(item, refresh, () => setOverlay('match')),
    find: item.source ? () => setOverlay('find') : null,
    remove: () => setOverlay('remove'),
  }
  const saveNote = async (text: string) => {
    await update({ id: item._id, change: { field: 'note', value: text } })
  }
  const Page = phone ? ItemPagePhone : ItemPageDesktop
  const back = `/${shelf}${search}`
  return (
    <>
      <div className="@container px-4 pt-4 @3xl:px-8 @3xl:pt-6">
        <div className="mx-auto max-w-[60rem]">
          <Link to={back} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            <ChevronLeft aria-hidden="true" />
            {getShelfLabel(shelf)}
          </Link>
        </div>
      </div>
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
      {(overlay === 'find' || overlay === 'match') && (
        <FindOnProviderDrawer item={item} autoPick={overlay === 'match'} onClose={() => setOverlay(null)} />
      )}
      {overlay === 'remove' && (
        <ConfirmRemove
          title={item.title}
          busy={removing}
          onClose={() => setOverlay(null)}
          onConfirm={() => {
            setRemoving(true)
            remove({ id: item._id }).then(
              () => {
                void navigate(back)
                toast(`Deleted ${item.title}`)
              },
              () => {
                setRemoving(false)
                saveFailed('Couldn’t delete this item.')
              },
            )
          }}
        />
      )}
    </>
  )
}

/** "Refresh details" on a linked item: the server refills its blanks; the toast says which. */
async function refreshDetails(
  item: ItemDoc,
  refresh: (args: { itemId: ItemDoc['_id'] }) => Promise<string[] | null>,
  find: () => void,
) {
  try {
    const filled = await refresh({ itemId: item._id })
    if (!filled) return find()
    // Keys are 'year', 'description', 'genres', 'cover' (as said), 'rating' (the provider score) or a details field.
    const label = (key: string) =>
      key === 'rating'
        ? 'score'
        : (categoryOf(item.category)
            .fields.find((field) => field.key === key)
            ?.label.toLowerCase() ?? key)
    toast(filled.length ? `Filled ${filled.map(label).join(', ')}` : 'Nothing missing')
  } catch (cause) {
    saveFailed(errorText(cause, 'Couldn’t refresh details.'), () => void refreshDetails(item, refresh, find))
  }
}
