import { useLocation } from 'react-router-dom'

const statuses = ['watchlist', 'in_progress', 'completed', 'dropped', 'paused'] as const
export function useGalleryParams() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const status = statuses.find(value => value === params.get('status'))
  const rawSort = params.get('sort')
  const sort = rawSort === 'title' || rawSort === 'rating' ? rawSort : 'createdAt'
  return { status, sort } as const
}
