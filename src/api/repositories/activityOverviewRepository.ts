import { and, eq, inArray } from 'drizzle-orm'
import type { Category } from '@saga/shared/types'
import { db } from '../../db/index'
import { activityLog, animeDetails, bookDetails, gameDetails, items, movieDetails, seriesDetails, trackingActions } from '../../db/schema'

export class ActivityOverviewRepository {
  read(category?: Category, itemId?: string) {
    return db.transaction(tx => {
      const scope = and(inArray(items.category, ['anime', 'books', 'games', 'movies', 'series']), category ? eq(items.category, category) : undefined, itemId ? eq(items.id, itemId) : undefined)
      return {
        titles: tx.select().from(items).where(scope).all(),
        activity: tx.select({ row: activityLog }).from(activityLog).innerJoin(items, eq(activityLog.itemId, items.id)).where(scope).all().map(x => x.row),
        actions: tx.select({ row: trackingActions }).from(trackingActions).innerJoin(items, eq(trackingActions.itemId, items.id)).where(scope).all().map(x => x.row),
        details: [
          ...tx.select({ itemId: movieDetails.itemId, genres: movieDetails.genres }).from(movieDetails).innerJoin(items, eq(movieDetails.itemId, items.id)).where(scope).all(),
          ...tx.select({ itemId: bookDetails.itemId, genres: bookDetails.genres }).from(bookDetails).innerJoin(items, eq(bookDetails.itemId, items.id)).where(scope).all(),
          ...tx.select({ itemId: seriesDetails.itemId, genres: seriesDetails.genres }).from(seriesDetails).innerJoin(items, eq(seriesDetails.itemId, items.id)).where(scope).all(),
          ...tx.select({ itemId: animeDetails.itemId, genres: animeDetails.genres }).from(animeDetails).innerJoin(items, eq(animeDetails.itemId, items.id)).where(scope).all(),
          ...tx.select({ itemId: gameDetails.itemId, genres: gameDetails.genres }).from(gameDetails).innerJoin(items, eq(gameDetails.itemId, items.id)).where(scope).all(),
        ],
      }
    })
  }
}
export const activityOverviewRepository = new ActivityOverviewRepository()
