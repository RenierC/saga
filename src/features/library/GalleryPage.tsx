import { Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { usePaginatedQuery, useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { Button } from '@/components/ui/button'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useGalleryParams } from '@/lib/galleryParams'
import { useCommandPalette } from '@/lib/palette'
import { GalleryGrid } from './GalleryGrid'

/** `/:category`: the category's gallery. With an item open (`/:category/:id`) it renders the item instead,
 * keeping the gallery's subscription warm so going back is instant. */
export function GalleryPage({ category }: { category: CategoryKey }) {
  const { id } = useParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const { status, sort } = useGalleryParams()
  const page = usePaginatedQuery(api.items.gallery, { category, status, sort }, { initialNumItems: 50 })
  const hasItems = useQuery(api.runtime.categoryHasItems, status ? { category } : 'skip')
  const { openCmdK } = useCommandPalette()
  if (id) return <Outlet />

  const clearFilter = () => {
    const next = new URLSearchParams(search)
    next.delete('status')
    void navigate({ pathname: `/${category}`, search: next.size ? `?${next}` : '' }, { replace: true })
  }
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <GalleryGrid
        category={category}
        filtered={status !== undefined && hasItems === true}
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
        loading={page.status === 'LoadingFirstPage' || (status !== undefined && hasItems === undefined)}
        fetchingMore={page.status === 'LoadingMore'}
        onOpen={(item) => navigate(`/${category}/${item.id}${search}`)}
        onAdd={() => openCmdK({ mode: 'add', addCategory: category })}
        onClearFilter={clearFilter}
      />
      {page.status === 'CanLoadMore' && (
        <Button variant="secondary" size="sm" className="mx-auto my-3" onClick={() => page.loadMore(50)}>
          Load more {getCategoryLabel(category).toLowerCase()}
        </Button>
      )}
    </div>
  )
}
