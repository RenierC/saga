import { describe, expect, test } from 'bun:test'
import { createKitsuProvider } from '../convex/animeProvider'

const anime = { type: 'anime', id: '42', attributes: { canonicalTitle: 'Fixture anime', startDate: '2001-02-03', synopsis: 'Reference synopsis', episodeCount: 0, showType: 'movie', status: 'finished', posterImage: { original: 'https://img.example/cover.jpg' } } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('Kitsu provider', () => {
  test('averageRating becomes a 0–10 score, and missing or invalid ratings are null', async () => {
    const rated = (averageRating: unknown) => createKitsuProvider(async () => json({ data: [{ ...anime, attributes: { ...anime.attributes, averageRating } }] }))
    expect((await rated('82.5').search('x'))[0]!.details.rating).toBe(8.3)
    expect((await rated(null).search('x'))[0]!.details.rating).toBeNull()
    expect((await rated('250').search('x'))[0]!.details.rating).toBeNull()
  })
  test('search maps identity and preserves known zero', async () => {
    let url = ''
    const provider = createKitsuProvider(async input => { url = String(input); return json({ data: [anime] }) })
    expect(await provider.search(' Fixture ')).toEqual([{ id: '42', title: 'Fixture anime', year: 2001, canonicalUrl: 'https://kitsu.io/anime/42', posterUrl: 'https://img.example/cover.jpg', details: { description: 'Reference synopsis', totalEpisodes: 0, animeType: 'movie', airingStatus: 'finished', rating: null } }])
    expect(url).toContain('filter%5Btext%5D=Fixture')
  })
  test('exact lookup rejects a different identity and invalid IDs', async () => {
    const provider = createKitsuProvider(async () => json({ data: anime }))
    expect((await provider.exact('42'))?.id).toBe('42')
    await expect(provider.exact('43')).rejects.toThrow('identity mismatch')
    await expect(provider.exact('../42')).rejects.toThrow('Invalid Kitsu anime ID')
  })
  test('rejects redirects, oversized responses and unsafe cover links', async () => {
    const redirect = createKitsuProvider(async () => new Response(null, { status: 302, headers: { location: 'https://example.com' } }))
    await expect(redirect.search('x')).rejects.toThrow('redirects')
    const big = createKitsuProvider(async () => new Response('x', { headers: { 'content-length': '1000001' } }))
    await expect(big.search('x')).rejects.toThrow('size limit')
    const unsafe = createKitsuProvider(async () => json({ data: [{ ...anime, attributes: { ...anime.attributes, posterImage: { original: 'http://example.com/a' } } }] }))
    expect((await unsafe.search('x'))[0]?.posterUrl).toBeUndefined()
  })
})
