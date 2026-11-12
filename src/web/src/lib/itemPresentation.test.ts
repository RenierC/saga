import { describe, expect, it } from 'vitest'
import { isAnimeMovieFormat } from './itemPresentation'

describe('anime format presentation', () => {
  it('treats only an exact Movie format as movie-like', () => {
    expect(isAnimeMovieFormat('Movie')).toBe(true)
    expect(isAnimeMovieFormat(' movie ')).toBe(true)
    expect(isAnimeMovieFormat('TV')).toBe(false)
    expect(isAnimeMovieFormat('OVA')).toBe(false)
    expect(isAnimeMovieFormat('ONA')).toBe(false)
    expect(isAnimeMovieFormat('')).toBe(false)
    expect(isAnimeMovieFormat(undefined)).toBe(false)
  })
})
