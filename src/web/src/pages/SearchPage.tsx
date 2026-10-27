import { useSearchParams, useLocation, Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { formatStatusLabel, formatTenPointRating } from '@/lib/itemPresentation'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { CATEGORIES, getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useSagaApi } from '@/lib/libraryRuntime'
import type { SearchResult } from '@saga/shared/types'
import { detailPath } from '@/lib/utils'

export function SearchPage() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const api = useSagaApi()
  const q = searchParams.get('q') || ''
  const [items, setItems] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!q.trim()) { setItems([]); setLoading(false); return }
    setLoading(true)
    setError(null)
    api.searchItems({ q })
      .then(data => { setItems(data.items); setLoading(false) })
      .catch(() => { setLoading(false); setError('Search failed'); toast.error('Search failed') })
  }, [q, api])

  const grouped = items.reduce<Record<string, SearchResult[]>>((acc, item) => {
    if (!acc[item.category]) acc[item.category] = []
    acc[item.category].push(item)
    return acc
  }, {})

  const categoryOrder = CATEGORIES.map(category => category.key)
  const sortedCategories = Object.keys(grouped).sort(
    (a, b) => categoryOrder.indexOf(a as CategoryKey) - categoryOrder.indexOf(b as CategoryKey)
  )

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <h1 className="mb-5 text-xl font-semibold">
        {q ? <>Search: <span className="text-muted-foreground">"{q}"</span></> : 'Search'}
      </h1>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="w-10 h-14 rounded" />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-12 text-muted-foreground">
          <p>{error}</p>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <p>{q ? `No results for "${q}"` : 'Enter a search term above.'}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {sortedCategories.map(cat => (
            <div key={cat}>
              <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-3 border-b border-border pb-2">
                {getCategoryLabel(cat)} ({grouped[cat].length})
              </h2>
              <div className="flex flex-col gap-2">
                {grouped[cat].map(item => (
                  <Link
                    key={item.id}
                    to={detailPath(item.category, item.id, location.search)}
                    className="flex gap-3 rounded-lg border border-border bg-card p-3 text-inherit no-underline transition-colors hover:border-accent"
                  >
                    <div className="w-10 h-14 rounded bg-secondary flex-shrink-0 overflow-hidden">
                      {item.coverImage ? (
                        <img src={item.coverImage} alt="" className="w-full h-full object-cover" style={{ objectFit: item.category === 'games' ? 'contain' : 'cover' }} />
                      ) : null}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate m-0 mb-0.5">{item.title}</p>
                      {item.snippet && (
                        <p className="text-xs text-muted-foreground truncate m-0">{item.snippet.replace(/<[^>]*>/g, '')}</p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" status={item.status} className="text-[11px] capitalize">
                          {formatStatusLabel(item.status)}
                        </Badge>
                        {item.rating ? (
                          <span className="text-[11px] font-medium text-amber-300">{formatTenPointRating(item.rating)}</span>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
