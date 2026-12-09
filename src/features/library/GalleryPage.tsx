import { Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { usePaginatedQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { getShelfLabel, type Shelf } from '@/lib/categories'
import { useCommandPalette } from '@/lib/palette'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { GalleryGrid } from './GalleryGrid'
import { ShelfHeader, ShelfHeaderPhone } from './ShelfHeader'
import { useFacets, useShelf } from './useShelf'

const PAGE = 48

/** `/:shelf`: one category's gallery, or `/all`. With an item open (`/:shelf/:id`) it renders the item instead,
 * keeping the shelf's subscription warm so Back is instant and lands where you were. */
export function GalleryPage({ shelf }: { shelf: Shelf }) {
  const { id } = useParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const { params, args } = useShelf(shelf)
  const page = usePaginatedQuery(api.items.browse, { ...args, sort: params.sort }, { initialNumItems: PAGE })
  const facets = useFacets(shelf)
  const { openCmdK } = useCommandPalette()
  const { visibleCategories } = useCategoryPreferences()
  const { status, genre, again } = params
  useDocumentTitle(id ? null : getShelfLabel(shelf))
  if (id) return <Outlet />

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <ShelfHeader shelf={shelf} />
      <GalleryGrid
        header={<ShelfHeaderPhone shelf={shelf} />}
        shelf={shelf}
        search={search}
        items={page.results.map((row) => ({
          id: row._id,
          category: row.category,
          title: row.title,
          year: row.year,
          status: row.status,
          rating: row.rating,
          coverUrl: row.coverUrl,
          position: row.position,
        }))}
        loading={page.status === 'LoadingFirstPage'}
        canLoadMore={page.status === 'CanLoadMore'}
        loadingMore={page.status === 'LoadingMore'}
        onLoadMore={() => page.loadMore(PAGE)}
        status={status}
        refined={genre !== undefined || again}
        count={facets?.count}
        onAdd={() => openCmdK({ mode: 'add', addCategory: shelf === 'all' ? visibleCategories[0] : shelf })}
        onClearFilter={() => void navigate({ pathname: `/${shelf}` }, { replace: true })}
      />
    </div>
  )
}
