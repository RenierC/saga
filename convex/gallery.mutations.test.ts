import { convexTest } from 'convex-test'
import { expect, test } from 'vitest'
import schema from './schema'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

const modules = Object.fromEntries(Object.entries(import.meta.glob('./**/*.{ts,js}')).filter(([path]) => !path.includes('.test.') && !path.endsWith('/vitest.config.ts'))) as Record<string, () => Promise<any>>

test('category status and ordering apply before bounded pagination', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  await t.run(async ctx => {
    for (const category of ['books', 'anime', 'movies', 'games', 'series'] as const) {
      for (let i = 0; i < 55; i++) {
        const common = { title: `Title ${String(i).padStart(2, '0')}`, status: i % 2 ? 'completed' as const : 'watchlist' as const, rating: i % 2 ? 8 : null, consumptionCount: null, revisit: null, note: '', source: null }
        if (category === 'books') await ctx.db.insert('items', { ...common, category })
        else if (category === 'movies') await ctx.db.insert('items', { ...common, category, details: { year: 2020 } })
        else if (category === 'anime') await ctx.db.insert('items', { ...common, category, year: null, totalEpisodes: null })
        else await ctx.db.insert('items', { ...common, category, year: null })
      }
    }
  })
  while (await t.mutation(api.runtime.reconcileTitleSort, {}) > 0) {}
  for (const ref of [api.books.list, api.anime.list, api.movies.list, api.games.list, api.series.list]) {
    const first = await t.query(ref, { status: 'completed', sort: 'title', paginationOpts: { cursor: null, numItems: 10 } })
    expect(first.page.map(row => row.title)).toEqual(['Title 01','Title 03','Title 05','Title 07','Title 09','Title 11','Title 13','Title 15','Title 17','Title 19'])
    expect(first.isDone).toBe(false)
    const next = await t.query(ref, { status: 'completed', sort: 'title', paginationOpts: { cursor: first.continueCursor, numItems: 10 } })
    expect(next.page[0]?.title).toBe('Title 21')
    const rated = await t.query(ref, { sort: 'rating', paginationOpts: { cursor: null, numItems: 10 } })
    expect(rated.page.every(row => row.rating === 8)).toBe(true)
  }
})


test('search and selection are scoped, and episodic progress comes from active marks', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  const ids = await t.run(async ctx => {
    const common = { status: 'in_progress' as const, rating: null, consumptionCount: null, revisit: null, note: '', source: null }
    const book = await ctx.db.insert('items', { ...common, category: 'books', title: 'Distinctive Book', searchText: 'Distinctive Book Sample Author', author: 'Sample Author' })
    const anime = await ctx.db.insert('items', { ...common, category: 'anime', title: 'Anime', year: null, totalEpisodes: 12 })
    const series = await ctx.db.insert('items', { ...common, category: 'series', title: 'Series', year: null })
    await ctx.db.insert('animeTracking', { itemId: anime, revision: 1, runSequence: 1, runId: 'anime-run', startedAt: '', endedAt: null, activeSeasonKey: 'anime:main', marks: [{ from: 1, to: 3 }], completionCount: 0 })
    await ctx.db.insert('seriesTracking', { itemId: series, revision: 1, runSequence: 1, runId: 'series-run', activeSeasonKey: 's:2', completionBaseline: null, explicitCompletionCount: 0, latestCompletionActionId: null, latestCountCorrectionActionId: null })
    await ctx.db.insert('seriesSeasonMarks', { itemId: series, runId: 'series-run', seasonKey: 's:2', marks: [{ from: 1, to: 4 }] })
    return { book, anime, series }
  })
  expect((await t.query(api.books.find, { text: 'Sample Author' }))[0]?.id).toBe(ids.book)
  expect(await t.query(api.runtime.resolveSelection, { id: 'invalid', category: 'anime' })).toBeNull()
  expect(await t.query(api.runtime.resolveSelection, { id: ids.book, category: 'anime' })).toBeNull()
  const anime = await t.query(api.anime.list, { paginationOpts: { cursor: null, numItems: 10 } })
  expect(anime.page[0]?.galleryProgress).toEqual({ category: 'anime', currentEpisode: 3, totalEpisodes: 12 })
  const series = await t.query(api.series.list, { paginationOpts: { cursor: null, numItems: 10 } })
  expect(series.page[0]?.galleryProgress).toEqual({ category: 'series', currentSeason: 2, currentEpisode: 4 })
})

test('title keys reconcile old records in bounded batches and survive title edits', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  const titles = ['alpha', 'Alpha', 'éclair', 'eclair', 'Zoo', '2', '10']
  const ids = await t.run(async ctx => {
    const ids = []
    for (const title of titles) ids.push(await ctx.db.insert('items', { category:'books', title, status:'watchlist', rating:null, consumptionCount:null, revisit:null, note:'', source:null }))
    for (let i = 0; i < 100; i++) await ctx.db.insert('items', {category:'games', title:`extra ${i}`, year:null, status:'watchlist', rating:null, consumptionCount:null, revisit:null, note:'', source:null})
    return ids
  })
  expect(await t.query(api.runtime.titleSortReady, {})).toBe(false)
  await expect(t.query(api.books.list, {sort:'title', paginationOpts:{cursor:null,numItems:3}})).rejects.toThrow('being prepared')
  expect(await t.mutation(api.runtime.reconcileTitleSort, {})).toBe(100)
  expect(await t.query(api.runtime.titleSortReady, {})).toBe(false)
  expect(await t.mutation(api.runtime.reconcileTitleSort, {})).toBe(7)
  expect(await t.mutation(api.runtime.reconcileTitleSort, {})).toBe(0)
  expect(await t.query(api.runtime.titleSortReady, {})).toBe(true)
  const first = await t.query(api.books.list, {sort:'title', paginationOpts:{cursor:null,numItems:3}})
  const second = await t.query(api.books.list, {sort:'title', paginationOpts:{cursor:first.continueCursor,numItems:4}})
  expect([...first.page,...second.page].map(row=>row.title)).toEqual(['10','2','alpha','Alpha','éclair','eclair','Zoo'])
  await t.mutation(api.books.saveDetails, {id:ids[4]!, expectedRevision:0, title:'Àardvark'})
  const edited = await t.query(api.books.list, {sort:'title', paginationOpts:{cursor:null,numItems:10}})
  expect(edited.page.map(row=>row.title)).toEqual(['10','2','Àardvark','alpha','Alpha','éclair','eclair'])
})

test('movie year filter and year sort use bounded pages', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  await t.run(async ctx => {
    for (let i=0; i<130; i++) await ctx.db.insert('items', {category:'movies', title:`movie ${i}`, titleSortV1:`movie ${i}`, status: i%2 ? 'completed':'watchlist', rating:null, consumptionCount:null, revisit:null, note:'', source:null, details:{year:i%3 ? 2020:2021}})
  })
  const first = await t.query(api.movies.list, {year:2021, status:'completed', sort:'title', paginationOpts:{cursor:null,numItems:7}})
  expect(first.page).toHaveLength(7)
  expect(first.page.every(row=>row.details.year===2021 && row.status==='completed')).toBe(true)
  const next = await t.query(api.movies.list, {year:2021, status:'completed', sort:'title', paginationOpts:{cursor:first.continueCursor,numItems:7}})
  expect(next.page).toHaveLength(7)
  expect(new Set([...first.page,...next.page].map(row=>row._id)).size).toBe(14)
  const sorted = await t.query(api.movies.list, {sort:'year', paginationOpts:{cursor:null,numItems:10}})
  expect(sorted.page.every(row=>row.details.year===2021)).toBe(true)
})

test('episodic cards show contiguous frontier including zero, not sparse watched count', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  await t.run(async ctx => {
    const common = {status:'in_progress' as const, rating:null, consumptionCount:null, revisit:null, note:'', source:null}
    const anime = await ctx.db.insert('items', {...common, category:'anime', title:'Sparse', year:null, totalEpisodes:null})
    const series = await ctx.db.insert('items', {...common, category:'series', title:'Sparse', year:null})
    await ctx.db.insert('animeTracking', {itemId:anime, revision:1, runSequence:1, runId:'a', startedAt:'', endedAt:null, activeSeasonKey:'anime:main', marks:[{from:3,to:4}], completionCount:0})
    await ctx.db.insert('seriesTracking', {itemId:series, revision:1, runSequence:1, runId:'s', activeSeasonKey:'s:2', completionBaseline:null, explicitCompletionCount:0, latestCompletionActionId:null, latestCountCorrectionActionId:null})
    await ctx.db.insert('seriesSeasonMarks', {itemId:series, runId:'s', seasonKey:'s:2', marks:[{from:1,to:2},{from:5,to:8}]})
  })
  const anime = await t.query(api.anime.list, {paginationOpts:{cursor:null,numItems:10}})
  expect(anime.page[0]?.galleryProgress).toEqual({category:'anime', currentEpisode:0, totalEpisodes:null})
  const series = await t.query(api.series.list, {paginationOpts:{cursor:null,numItems:10}})
  expect(series.page[0]?.galleryProgress).toEqual({category:'series', currentSeason:2, currentEpisode:2})
})

test('rating order treats zero and null equally and breaks ties by item update time across pages', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  const ids = await t.run(async ctx => {
    const ids=[]
    for (let i=0; i<7; i++) ids.push(await ctx.db.insert('items', {category:'books', title:`Book ${i}`, titleSortV1:`book ${i}`, rating: i===0 ? 8 : i%2 ? null:0, ratingSortV1:i===0?8:0, galleryUpdatedAtV1:100+i, status:'watchlist', consumptionCount:null, revisit:null, note:'', source:null}))
    return ids
  })
  await t.mutation(api.books.saveNote, {id:ids[1]!, note:'updated', expectedNote:''})
  const first = await t.query(api.books.list, {sort:'rating', paginationOpts:{cursor:null,numItems:3}})
  const second = await t.query(api.books.list, {sort:'rating', paginationOpts:{cursor:first.continueCursor,numItems:4}})
  expect([...first.page,...second.page].map(row=>row._id)).toEqual([ids[0],ids[1],ids[6],ids[5],ids[4],ids[3],ids[2]])
  await t.mutation(api.books.saveRating, {id:ids[6]!, rating:8})
  const rated = await t.query(api.books.list, {sort:'rating', status:'watchlist', paginationOpts:{cursor:null,numItems:2}})
  expect(rated.page.map(row=>row._id)).toEqual([ids[6],ids[0]])
})

test('reconciliation preserves existing update time and uses creation fallback only when absent', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  const ids=await t.run(async ctx => {
    const common={category:'books' as const,title:'Old',status:'watchlist' as const,rating:null,consumptionCount:null,revisit:null,note:'',source:null}
    return [await ctx.db.insert('items', {...common, galleryUpdatedAtV1:42}),await ctx.db.insert('items', common)]
  })
  expect(await t.mutation(api.runtime.reconcileTitleSort, {})).toBe(2)
  const rows=await t.run(async ctx=>Promise.all(ids.map(id=>ctx.db.get(id))))
  expect(rows[0]?.galleryUpdatedAtV1).toBe(42)
  expect(rows[1]?.galleryUpdatedAtV1).toBe(rows[1]?._creationTime)
  expect(rows.map(row=>row?.ratingSortV1)).toEqual([0,0])
})

test('real create and title edits maintain deterministic keys for every category', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  const book = await t.mutation(api.books.create, {title:'Éclair', author:'Author', retryKey:'book-create', source:{provider:'manual', id:'', summary:''}})
  const anime = await t.mutation(api.anime.create, {title:'Éclair', year:null, totalEpisodes:null, intentId:'anime-create'})
  const movie = await t.mutation(api.movies.create, {title:'Éclair', intentId:'movie-create'})
  const game = await t.mutation(api.games.create, {title:'Éclair', intentId:'game-create'})
  const series = await t.mutation(api.series.create, {title:'Éclair', intentId:'series-create'})
  const ids = [book.id, anime.id, movie.id, game.id, series.id]
  expect((await t.run(ctx => Promise.all(ids.map(id => ctx.db.get(id))))).map(row => row?.titleSortV1)).toEqual(Array(5).fill('eclair'))
  await t.mutation(api.books.saveDetails, {id:book.id, expectedRevision:0, title:'Àlpha'})
  await t.mutation(api.anime.editDetails, {id:anime.id, intentId:'anime-edit', expectedRevision:0, title:'Àlpha', details:{}})
  await t.mutation(api.movies.editDetails, {id:movie.id, intentId:'movie-edit', expectedRevision:0, title:'Àlpha', details:{}})
  await t.mutation(api.games.editDetails, {id:game.id, intentId:'game-edit', expectedRevision:0, title:'Àlpha', details:{}})
  await t.mutation(api.series.editDetails, {id:series.id, intentId:'series-edit', expectedRevision:0, title:'Àlpha', details:{}})
  expect((await t.run(ctx => Promise.all(ids.map(id => ctx.db.get(id))))).map(row => row?.titleSortV1)).toEqual(Array(5).fill('alpha'))
})

test('item cover and count changes update rating ties, while retries retain their order', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  const movie = await t.mutation(api.movies.create, {title:'Movie', intentId:'m-create'})
  const game = await t.mutation(api.games.create, {title:'Game', intentId:'g-create'})
  const series = await t.mutation(api.series.create, {title:'Series', intentId:'s-create'})
  const anime = await t.mutation(api.anime.create, {title:'Anime', year:null, totalEpisodes:null, intentId:'a-create'})
  const book = await t.mutation(api.books.create, {title:'Book', author:'A', retryKey:'b-create', source:{provider:'manual', id:'', summary:''}})
  const ids=[movie.id,game.id,series.id,anime.id,book.id]
  await t.run(async ctx => {for (const id of ids) await ctx.db.patch(id,{galleryUpdatedAtV1:1})})
  await t.mutation(api.movies.updateCount, {id:movie.id, intentId:'m-count', change:{kind:'increment'}})
  await t.mutation(api.games.correctCount, {id:game.id, intentId:'g-count', value:2, expected:0})
  await t.mutation(api.series.setArtwork, {id:series.id, intentId:'s-cover', expectedRevision:0, choice:{kind:'removed'}})
  await t.mutation(api.animeArtwork.setArtwork, {id:anime.id, intentId:'a-cover', expectedRevision:0, choice:{kind:'removed'}})
  await t.mutation(api.books.removeCover, {id:book.id})
  const after=await t.run(ctx => Promise.all(ids.map(id => ctx.db.get(id))))
  expect(after.every(row => (row?.galleryUpdatedAtV1 ?? 0)>1)).toBe(true)
  await t.mutation(api.movies.updateCount, {id:movie.id, intentId:'m-count', change:{kind:'increment'}})
  expect((await t.run(ctx => ctx.db.get(movie.id)))?.galleryUpdatedAtV1).toBe(after[0]?.galleryUpdatedAtV1)
})

test('successful asynchronous custom cover finishes move equal ratings across page boundaries for every category', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, {mode:'personal'})
  const refs = [
    {category:'books', create:api.books.create, list:api.books.list, internal:internal.books, args:(title:string, key:string)=>({title, author:'A', retryKey:key, source:{provider:'manual', id:'', summary:''}})},
    {category:'anime', create:api.anime.create, list:api.anime.list, internal:internal.animeArtwork, args:(title:string, key:string)=>({title, intentId:key, year:null, totalEpisodes:null})},
    ...(['movies','games','series'] as const).map(category=>({category, create:api[category].create, list:api[category].list, internal:internal[category], args:(title:string, key:string)=>({title, intentId:key})})),
  ]
  for (const row of refs) {
    const old = await t.mutation(row.create as any, row.args('Old',`${row.category}-old`) as any) as {id:Id<"items">}
    const newer = await t.mutation(row.create as any, row.args('New',`${row.category}-new`) as any) as {id:Id<"items">}
    await t.run(async ctx=>{await ctx.db.patch(old.id,{galleryUpdatedAtV1:1}); await ctx.db.patch(newer.id,{galleryUpdatedAtV1:2})})
    const assets=await t.run(async ctx=>({detailId:await ctx.storage.store(new Blob(['detail'],{type:'image/jpeg'})), galleryId:await ctx.storage.store(new Blob(['gallery'],{type:'image/jpeg'}))}))
    const job = row.category==='books'
      ? await t.mutation(internal.books.beginCustomCover,{id:old.id})
      : await t.mutation(row.internal.beginCustomCover as any,{id:old.id,intentId:`${row.category}-cover`,expectedRevision:0,fingerprint:'cover-fp'} as any)
    expect((await t.run(ctx=>ctx.db.get(old.id)))?.galleryUpdatedAtV1).toBe(1)
    const revision = typeof job === 'number' ? job : job!.revision
    const args = row.category==='books' ? {id:old.id,revision,...assets} : {id:old.id,revision,intentId:`${row.category}-cover`,...assets,...(row.category==='anime'?{fingerprint:'cover-fp'}:{})}
    expect(await t.mutation(row.internal.finishCustomCover as any,args as any)).toBe(true)
    const first = await t.query(row.list as any,{sort:'rating',paginationOpts:{cursor:null,numItems:1}}) as any
    const second = await t.query(row.list as any,{sort:'rating',paginationOpts:{cursor:first.continueCursor,numItems:1}}) as any
    expect([first.page[0]._id,second.page[0]._id]).toEqual([old.id,newer.id])
  }
})

test('direct count and item edits reorder rating ties across pages without affecting rating grouping', async () => {
  const t=convexTest(schema,modules); await t.mutation(internal.runtime.setLibraryMode,{mode:'personal'})
  const movies: Id<"items">[]=[]; for(let i=0;i<3;i++) movies.push((await t.mutation(api.movies.create,{title:`Movie ${i}`,year:2020,intentId:`count-${i}`})).id)
  await t.run(async ctx=>{for(let i=0;i<3;i++) await ctx.db.patch(movies[i]!,{galleryUpdatedAtV1:i+1})})
  await t.mutation(api.movies.updateCount,{id:movies[0]!,intentId:'increment',change:{kind:'increment'}})
  let first=await t.query(api.movies.list,{year:2020,status:'watchlist',sort:'rating',paginationOpts:{cursor:null,numItems:1}})
  let next=await t.query(api.movies.list,{year:2020,status:'watchlist',sort:'rating',paginationOpts:{cursor:first.continueCursor,numItems:2}})
  expect([first.page[0]?._id,...next.page.map(x=>x._id)]).toEqual([movies[0],movies[2],movies[1]])
  await t.mutation(api.movies.editDetails,{id:movies[1]!,intentId:'edit',expectedRevision:0,title:'Edited',details:{}})
  first=await t.query(api.movies.list,{year:2020,status:'watchlist',sort:'rating',paginationOpts:{cursor:null,numItems:1}})
  next=await t.query(api.movies.list,{year:2020,status:'watchlist',sort:'rating',paginationOpts:{cursor:first.continueCursor,numItems:2}})
  expect(first.page[0]?._id).toBe(movies[1]); expect(new Set([first.page[0]?._id,...next.page.map(x=>x._id)])).toEqual(new Set(movies))
})

test('Books provider restore advances ordering only on success, unlike automatic provider loading', async () => {
  const t=convexTest(schema,modules); await t.mutation(internal.runtime.setLibraryMode,{mode:'personal'})
  const id=await t.run(ctx=>ctx.db.insert('items',{category:'books',title:'Provider',titleSortV1:'provider',rating:null,ratingSortV1:0,galleryUpdatedAtV1:1,status:'watchlist',consumptionCount:null,revisit:null,note:'',source:{provider:'openlibrary',id:'/works/OL1W',summary:'',coverId:'123'},coverMode:'provider',coverState:'none'}))
  const assets=()=>t.run(async ctx=>({detailId:await ctx.storage.store(new Blob(['detail'],{type:'image/jpeg'})),galleryId:await ctx.storage.store(new Blob(['gallery'],{type:'image/jpeg'}))}))
  const automatic=await t.mutation(internal.books.beginProviderCover,{id,retry:false}); expect(automatic).not.toBeNull()
  expect(await t.mutation(internal.books.finishProviderCover,{id,revision:automatic!.revision,coverId:'123',...await assets()})).toBe(true)
  expect((await t.run(ctx=>ctx.db.get(id)))?.galleryUpdatedAtV1).toBe(1)
  await t.mutation(api.books.removeCover,{id}); await t.run(ctx=>ctx.db.patch(id,{galleryUpdatedAtV1:2}))
  const restore=await t.mutation(internal.books.beginProviderRestore,{id}); expect(restore).not.toBeNull()
  expect((await t.run(ctx=>ctx.db.get(id)))?.galleryUpdatedAtV1).toBe(2)
  expect(await t.mutation(internal.books.finishProviderCover,{id,revision:restore!.revision,coverId:'123',...await assets()})).toBe(true)
  expect((await t.run(ctx=>ctx.db.get(id)))!.galleryUpdatedAtV1!).toBeGreaterThan(2)
})

test('public detail and search projections omit internal gallery keys while retaining identity', async () => {
  const t=convexTest(schema,modules); await t.mutation(internal.runtime.setLibraryMode,{mode:'personal'})
  const anime=await t.mutation(api.anime.create,{title:'Projection Anime',year:null,totalEpisodes:null,intentId:'project-anime'})
  const movie=await t.mutation(api.movies.create,{title:'Projection Movie',intentId:'project-movie'})
  const game=await t.mutation(api.games.create,{title:'Projection Game',intentId:'project-game'})
  const series=await t.mutation(api.series.create,{title:'Projection Series',intentId:'project-series'})
  const rows=[
    {id:anime.id,title:'Projection Anime',detail:await t.query(api.anime.get,{id:anime.id}),matches:await t.query(api.anime.search,{text:'Projection Anime'})},
    {id:movie.id,title:'Projection Movie',detail:await t.query(api.movies.get,{id:movie.id}),matches:await t.query(api.movies.search,{text:'Projection Movie'})},
    {id:game.id,title:'Projection Game',detail:await t.query(api.games.get,{id:game.id}),matches:await t.query(api.games.search,{text:'Projection Game'})},
    {id:series.id,title:'Projection Series',detail:await t.query(api.series.get,{id:series.id}),matches:await t.query(api.series.search,{text:'Projection Series'})},
  ]
  for(const row of rows){
    expect(row.matches).toHaveLength(1)
    for(const result of [row.detail,row.matches[0]]){
      expect(result).toMatchObject({_id:row.id,title:row.title})
      for(const key of ['titleSortV1','ratingSortV1','galleryUpdatedAtV1']) expect(result).not.toHaveProperty(key)
    }
    expect(row.detail).toMatchObject({source:{provider:'manual'},detailsRevision:0,coverRevision:0})
  }
})

test('palette scopes indexed search before merging and projects only display fields', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  await t.run(async ctx => {
    const common = { status: 'watchlist' as const, rating: null, consumptionCount: null, revisit: null, note: 'private note', source: null }
    for (let i = 0; i < 55; i++) await ctx.db.insert('items', { ...common, category: 'movies', title: `Shared movie ${i}` })
    await ctx.db.insert('items', { ...common, category: 'books', title: 'Shared book', author: 'Author' })
    await ctx.db.insert('items', { ...common, category: 'games', title: 'Shared game', year: 2020, coverMode: 'removed', providerPosterUrl: 'https://example.test/removed.jpg' })
  })
  const result = await t.query(api.runtime.paletteLibrary, { text: 'Shared', categories: ['books', 'games'] })
  expect(result.map(row => row.category).sort()).toEqual(['books', 'games'])
  expect(result.every(row => !('note' in row) && !('source' in row))).toBe(true)
  expect(result.find(row => row.category === 'games')?.coverImage).toBeNull()
  expect((await t.query(api.runtime.paletteLibrary, { text: '', categories: [] })).length).toBe(10)
  await expect(t.query(api.runtime.paletteLibrary, { text: 'x'.repeat(121), categories: [] })).rejects.toThrow('Invalid palette search')
})

test('palette provider contracts preserve exact source and deduplicate repeated intents', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  const book = { title:'Fiction Book', author:'Author', retryKey:'palette-book', source:{provider:'openlibrary',id:'/works/OL1W',summary:'Provider book text',canonicalUrl:'https://openlibrary.org/works/OL1W'} }
  const anime = {title:'Fiction Anime',year:2020,totalEpisodes:12,intentId:'palette-anime',provider:{id:'12',canonicalUrl:'https://kitsu.io/anime/12',details:{description:'Provider anime text',totalEpisodes:12,animeType:null,airingStatus:null}}}
  const movie = {title:'Fiction Movie',year:2020,intentId:'palette-movie',provider:{id:'tt1234567'}}
  const series = {title:'Fiction Series',year:2020,intentId:'palette-series',provider:{id:'123',canonicalUrl:'https://www.tvmaze.com/shows/123/fiction',details:{totalSeasons:null,totalEpisodes:null,network:null,showStatus:null,officialSite:null,tvmazeRating:null,description:'Provider series text',genres:[]}}}
  const game = {title:'Fiction Game',year:2020,intentId:'palette-game',provider:{id:'456',canonicalUrl:'https://store.steampowered.com/app/456/',platform:null,description:'Provider game text',genres:[]}}
  const a = await t.mutation(api.books.create, book); const ar = await t.mutation(api.books.create, book)
  const b = await t.mutation(api.anime.create, anime); const br = await t.mutation(api.anime.create, anime)
  const c = await t.mutation(api.movies.create, movie); const cr = await t.mutation(api.movies.create, movie)
  const d = await t.mutation(api.series.create, series); const dr = await t.mutation(api.series.create, series)
  const e = await t.mutation(api.games.create, game); const er = await t.mutation(api.games.create, game)
  for (const [first, retry] of [[a,ar],[b,br],[c,cr],[d,dr],[e,er]]) { expect(retry.id).toBe(first.id); expect(retry.created).toBe(false) }
  await t.run(async ctx => {
    const rows = await Promise.all([a,b,c,d,e].map(row => ctx.db.get(row.id)))
    expect(rows.map(row => row?.source?.id)).toEqual(['/works/OL1W','12','tt1234567','123','456'])
    expect(rows.map(row => row?.note)).toEqual(['','','','',''])
    expect(rows.map(row => row?.source?.summary)).toEqual(['Provider book text','Provider anime text','','Provider series text','Provider game text'])
  })
})

test('manual books and anime atomically retain personal fields and replay the same intent', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  const bookArgs = { title: 'Manual book', author: '', publishedYear: 2021, status: 'completed' as const, note: 'Book note', retryKey: 'manual-book-personal', source: { provider: 'manual', id: '', summary: '' } }
  const animeArgs = { title: 'Manual anime', year: 2022, totalEpisodes: null, status: 'paused' as const, note: 'Anime note', intentId: 'manual-anime-personal' }
  const book = await t.mutation(api.books.create, bookArgs)
  const anime = await t.mutation(api.anime.create, animeArgs)
  expect((await t.mutation(api.books.create, bookArgs)).id).toBe(book.id)
  expect((await t.mutation(api.anime.create, animeArgs)).id).toBe(anime.id)
  expect(await t.query(api.books.get, { id: book.id })).toMatchObject({ publishedYear: 2021, status: 'completed', note: 'Book note' })
  expect(await t.query(api.anime.get, { id: anime.id })).toMatchObject({ year: 2022, status: 'paused', note: 'Anime note' })
  await expect(t.mutation(api.books.create, { ...bookArgs, note: 'Changed' })).rejects.toThrow('different submission')
  await expect(t.mutation(api.anime.create, { ...animeArgs, note: 'Changed' })).rejects.toThrow('different submission')
})
