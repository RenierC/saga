import { v } from "convex/values";
import { query } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { isItem } from "./model/items";
import { coverUrl } from "./model/covers";

// Each subscription reads one bounded index page and returns only its size.
export const categoryCountPage = query({
  args: { category: v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games')), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { category, paginationOpts }) => {
    
    if (paginationOpts.numItems < 1 || paginationOpts.numItems > 200) throw new Error('Invalid count page size.');
    const page = await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).paginate(paginationOpts);
    return { ...page, page: [page.page.length] };
  },
});

export const resolveSelection = query({
  args: { id: v.string(), category: v.union(v.literal('anime'), v.literal('books')) },
  handler: async (ctx, { id, category }) => {
    
    const normalized = ctx.db.normalizeId('items', id);
    if (!normalized) return null;
    const item = await ctx.db.get(normalized);
    return item?.category === category ? normalized : null;
  },
});

export const categoryHasItems = query({
  args: { category: v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games')) },
  handler: async (ctx, {category}) => {
    
    return Boolean(await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).first());
  },
});

const paletteCategory = v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games'))

// Each category is searched before the merged result is limited. The bounded
// per-category reads also keep the unfiltered recent view independent of pages.
export const paletteLibrary = query({
  args: { text: v.string(), categories: v.array(paletteCategory) },
  handler: async (ctx, { text, categories }) => {
    
    const term = text.trim()
    if (term.length > 120 || categories.length > 5 || new Set(categories).size !== categories.length) throw new Error('Invalid palette search')
    const selected: Array<'anime' | 'movies' | 'series' | 'books' | 'games'> = categories.length ? categories : ['anime', 'movies', 'series', 'books', 'games']
    const groups = await Promise.all(selected.map(async category => {
      const rows = term
        ? await ctx.db.query('items').withSearchIndex('search_title', q => q.search('title', term).eq('category', category)).take(50)
        : await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).order('desc').take(10)
      return Promise.all(rows.map(async item => isItem(item)
        ? { id: item._id, category: item.category, title: item.title, created: item.addedAt, year: item.year, status: item.status, rating: item.rating, coverImage: await coverUrl(ctx, item.cover) }
        : ({
        id: item._id, category: item.category, title: item.title, created: item.originalCreationTime ?? item._creationTime,
        year: item.category === 'books' ? item.publishedYear ?? null : item.year ?? null,
        status: item.status, rating: item.rating,
        coverImage: item.coverMode === 'removed' ? null : item.category === 'books'
          ? item.coverMode === 'custom' && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId)
            : item.coverMode === 'provider' && item.providerCover ? await ctx.storage.getUrl(item.providerCover.galleryId)
              : item.coverStorageId ? await ctx.storage.getUrl(item.coverStorageId) : null
          : item.coverMode === 'custom' && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId)
            : item.coverMode === 'provider' ? item.remoteCoverUrl ?? item.providerPosterUrl ?? null : null,
      })))
    }))
    const results = groups.flat()
    return term ? results : results.sort ( (a, b) => b.created - a.created || String(a.id).localeCompare(String(b.id))).slice(0, 10)
  },
})
