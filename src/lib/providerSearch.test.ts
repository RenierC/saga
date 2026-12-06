import { describe, expect, test } from 'vitest'
import { exactMatch, type ProviderHit } from './providerSearch'

const hit = (title: string, year: number | null, id = title): ProviderHit => ({
  category: 'games',
  provider: 'steam',
  id: `${id}${year}`,
  title,
  year,
  coverUrl: null,
  url: null,
})

describe('exactMatch', () => {
  test('one hit with the same title and year', () => {
    const hits = [hit('Elden Ring: Nightreign', 2025), hit('Elden Ring', 2022)]
    expect(exactMatch(hits, { title: 'Elden Ring', year: 2022 })).toBe(hits[1])
  })

  test('case, punctuation, accents and a leading "The" do not count', () => {
    const hits = [hit('The Exit 8', 2023)]
    expect(exactMatch(hits, { title: 'exit 8!', year: 2023 })).toBe(hits[0])
    expect(exactMatch([hit('Pokémon Red', null)], { title: 'POKEMON, RED', year: null })).not.toBeNull()
  })

  test('a different year is not a match, and a hit without a year cannot confirm one', () => {
    expect(exactMatch([hit('Doom', 2016)], { title: 'Doom', year: 1993 })).toBeNull()
    expect(exactMatch([hit('Doom', null)], { title: 'Doom', year: 1993 })).toBeNull()
  })

  test('an item without a year matches on the title alone', () => {
    const hits = [hit('Doom', 1993)]
    expect(exactMatch(hits, { title: 'Doom', year: null })).toBe(hits[0])
  })

  test('two exact hits are ambiguous, unless the year tells them apart', () => {
    const hits = [hit('Call of Duty', 2003), hit('Call of Duty', 2020), hit('Call of Duty: Black Ops', 2010)]
    expect(exactMatch(hits, { title: 'Call of Duty', year: null })).toBeNull()
    expect(exactMatch(hits, { title: 'Call of Duty', year: 2003 })).toBe(hits[0])
    expect(
      exactMatch([hit('Call of Duty', 2020), hit('Call of Duty', 2020, 'b')], { title: 'Call of Duty', year: 2020 }),
    ).toBeNull()
  })

  test('a subtitle or sequel is not exact', () => {
    expect(exactMatch([hit('Dune: Part Two', 2024)], { title: 'Dune', year: null })).toBeNull()
  })
})
