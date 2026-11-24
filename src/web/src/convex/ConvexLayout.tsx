import { usePaginatedQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { Layout, type ConvexBooksShellData } from '@/components/Layout'
import { useLocation } from 'react-router-dom'
import { useEffect, type ReactNode } from 'react'

type Category = 'anime' | 'movies' | 'series' | 'books' | 'games'
function useCategoryCount(category: Category) {
  const page = usePaginatedQuery(api.runtime.categoryCountPage, { category }, { initialNumItems: 200 })
  useEffect(() => { if (page.status === 'CanLoadMore') page.loadMore(200) }, [page.status, page.loadMore])
  return page.status === 'Exhausted' ? page.results.reduce((sum, count) => sum + count, 0) : undefined
}
export function ConvexLayout({ convexBooks, overrideContent, detailContent }: {
  convexBooks: ConvexBooksShellData; overrideContent?: ReactNode; detailContent?: ReactNode
}) {
  const anime = useCategoryCount('anime')
  const movies = useCategoryCount('movies')
  const series = useCategoryCount('series')
  const books = useCategoryCount('books')
  const games = useCategoryCount('games')
  const counts: Record<string, number | undefined> = { anime, movies, series, books, games }
  const category = useLocation().pathname.split('/')[1]
  return <Layout convexBooks={{ ...convexBooks, categoryCounts: counts, itemCount: counts[category] ?? null }} overrideContent={overrideContent} detailContent={detailContent} />
}
