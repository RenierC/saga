import { describe, expect, test } from 'bun:test'
import { assertBaselinePersonalState, assertResumeSafe, normalizeTitle, parseBaselineArgs, selectExactCandidate, validateAnimeProviderDetails } from './convex-demo-baseline-logic'

const source = '/source'
const endpoint = 'http://127.0.0.1:3210'
const ownerFlag = '--confirm-task-owned-demo'

describe('demo baseline safeguards', () => {
  test('requires task-owned provenance, fixed demo endpoint, and reviewed Jumanji ID before writes', () => {
    expect(() => parseBaselineArgs(['--plan', '--source', source, '--endpoint', endpoint])).toThrow('task-owned')
    expect(() => parseBaselineArgs(['--plan', ownerFlag, '--source', source, '--endpoint', 'http://127.0.0.1:3220'])).toThrow('refusing other targets')
    expect(() => parseBaselineArgs(['--apply', ownerFlag, '--source', source, '--endpoint', endpoint])).toThrow('review-jumanji-id')
    expect(() => parseBaselineArgs(['--apply', ownerFlag, '--source', source, '--endpoint', endpoint, '--review-jumanji-id', 'tt1234567'])).not.toThrow()
    expect(() => parseBaselineArgs(['--apply', ownerFlag, '--source', source, '--endpoint', endpoint, '--review-jumanji-id', 'tt1234567', '--confirm-baseline-resume'])).not.toThrow()
    expect(() => parseBaselineArgs(['--plan', ownerFlag, '--source', source, '--endpoint', endpoint, '--confirm-baseline-resume'])).toThrow('only valid with --apply')
  })

  test('selects exact title plus explicit source year, never guesses ambiguous identity', () => {
    const candidates = [
      { id: 'provider-remake', title: 'Jumanji', year: 2017 },
      { id: 'provider-original', title: 'Jumanji', year: 1995 },
    ]
    expect(selectExactCandidate(candidates, 'Jumanji', { year: 1995 }).id).toBe('provider-original')
    expect(() => selectExactCandidate(candidates, 'Jumanji')).toThrow('found 2')
    expect(() => selectExactCandidate(candidates, 'Jumanji', { year: 1985 })).toThrow('1985')
    expect(normalizeTitle('Avatar: The Last Airbender')).toBe(normalizeTitle('Avatar the Last Airbender'))
  })

  test('resume identity includes category and only allows exact baseline provider records', () => {
    const expected = [{ category: 'books', title: 'The Hobbit', provider: 'openlibrary', providerId: '/works/OL1W' }]
    expect(() => assertResumeSafe([{ ...expected[0]! }], expected)).not.toThrow()
    expect(() => assertResumeSafe([{ ...expected[0]!, category: 'movies' }], expected)).toThrow('not empty')
    expect(() => assertResumeSafe([{ ...expected[0]!, provider: null }], expected)).toThrow('not empty')
  })

  test('validates Kitsu details against the exact anime create contract', () => {
    const details = { description: 'Summary', totalEpisodes: 26, animeType: 'TV', airingStatus: 'finished' }
    expect(validateAnimeProviderDetails(details)).toEqual(details)
    expect(() => validateAnimeProviderDetails({ ...details, provider: 'unexpected' })).toThrow('create contract')
    expect(() => validateAnimeProviderDetails({ ...details, totalEpisodes: '26' })).toThrow('create contract')
  })

  test('rejects changed baseline notes and personal progress on resume', () => {
    expect(() => assertBaselinePersonalState('books', { note: '', status: 'watchlist', rating: null, page: undefined, consumptionCount: null }, 'exercised', 'The Hobbit')).not.toThrow()
    expect(() => assertBaselinePersonalState('books', { note: 'owner edit', status: 'in_progress', rating: 8, page: 1, consumptionCount: null }, 'exercised', 'The Hobbit')).toThrow('conflicting personal fields')
    expect(() => assertBaselinePersonalState('books', { note: 'Illustrative demo note for The Hobbit; not personal data.', status: 'in_progress', rating: 8, page: 12, consumptionCount: null }, 'exercised', 'The Hobbit')).toThrow('reading progress')
  })
})
