/**
 * Resolve Service
 *
 * Handles external search across all category-specific providers.
 * The service delegates to individual provider services and assembles
 * results. Category-specific resolvers are called directly when a category
 * is provided; when absent, all resolvers are fanned out via Promise.allSettled.
 */

import { kitsuService } from './kitsuService'
import { openLibraryService } from './openLibraryService'
import { tvMazeService } from './tvMazeService'
import { cinemetaService } from './cinemetaService'
import { steamStoreService } from './steamStoreService'
import type { ResolveProviderOutcome as ResolveProviderOutcomeContract, ResolveResponse as ResolveResponseContract, ResolverResult } from '@saga/shared/types'
import type { Category } from '@saga/shared/types/domain'

export type { ResolverResult }
type ResolvedResult = ResolverResult & { category: Category }

export type ResolveProviderOutcome = ResolveProviderOutcomeContract
export type ResolveResults = Omit<ResolveResponseContract, 'results'> & { results: ResolvedResult[] }

function withCategory<T extends Category>(results: ResolverResult[], category: T): ResolvedResult[] {
  return results.map(result => ({ ...result, category }))
}

export interface ResolveServiceOptions {
  /** Stub individual services for testing. */
  kitsuService?: Pick<typeof kitsuService, 'searchByTitle'>
  openLibraryService?: Pick<typeof openLibraryService, 'searchByTitle'>
  tvMazeService?: Pick<typeof tvMazeService, 'searchByTitle'>
  steamStoreService?: Pick<typeof steamStoreService, 'searchByTitle'>
  cinemetaService?: Pick<typeof cinemetaService, 'searchByTitle'>
}

export class ResolveService {
  constructor(private opts: ResolveServiceOptions = {}) {}

  private get kitsu() { return this.opts.kitsuService ?? kitsuService }
  private get openLibrary() { return this.opts.openLibraryService ?? openLibraryService }
  private get tvMaze() { return this.opts.tvMazeService ?? tvMazeService }
  private get steam() { return this.opts.steamStoreService ?? steamStoreService }
  private get cinemeta() { return this.opts.cinemetaService ?? cinemetaService }

  /**
   * Resolve by category — calls the appropriate service.
   */
  async resolveByCategory(q: string, category: Category): Promise<ResolverResult[]> {
    switch (category) {
      case 'movies':
        return this.cinemeta.searchByTitle(q)
      case 'books':
        return this.openLibrary.searchByTitle(q)
      case 'series':
        return this.tvMaze.searchByTitle(q)
      case 'anime':
        return this.kitsu.searchByTitle(q)
      case 'games':
        return this.steam.searchByTitle(q)
    }
  }

  private async providerOutcome(q: string, category: Category): Promise<{ results: ResolvedResult[]; outcome: ResolveProviderOutcome }> {
    try {
      const results = await this.resolveByCategory(q, category)
      return { results: withCategory(results, category), outcome: { category, status: 'success' } }
    } catch {
      const label = { movies: 'Movie', books: 'Book', series: 'Series', anime: 'Anime', games: 'Game' }[category]
      return {
        results: [],
        outcome: { category, status: 'unavailable', message: `${label} search is unavailable. Retry or add the item manually.` },
      }
    }
  }

  async resolveByCategoryWithOutcome(q: string, category: Category): Promise<{ results: ResolvedResult[]; outcome: ResolveProviderOutcome }> {
    return this.providerOutcome(q, category)
  }

  /** Search all configured providers independently, retaining partial successes. */
  async resolveAllWithOutcomes(q: string): Promise<ResolveResults> {
    const categories: Category[] = ['movies', 'books', 'series', 'anime', 'games']
    const settled = await Promise.all(categories.map(category => this.providerOutcome(q, category)))
    return {
      results: settled.flatMap(result => result.results),
      outcomes: settled.map(result => result.outcome),
    }
  }

  /**
   * Universal resolve — fans out to all resolvers simultaneously and returns
   * merged results. Kept for callers that only need the legacy results array.
   */
  async resolveAll(q: string): Promise<ResolvedResult[]> {
    return (await this.resolveAllWithOutcomes(q)).results
  }
}

export const resolveService = new ResolveService()
