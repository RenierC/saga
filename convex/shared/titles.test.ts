import { expect, test } from 'vitest'
import { sameTitle, titleSort } from './titles'

test('the same title ignores case, accents and punctuation', () => {
  expect(sameTitle('Pokémon: Red', 'pokemon red')).toBe(true)
  expect(sameTitle('ELDEN RING', 'Elden Ring')).toBe(true)
  expect(sameTitle('Doom', 'Doom II')).toBe(false)
})

test('titles in other scripts are compared by their letters, not all taken as equal', () => {
  expect(sameTitle('千と千尋の神隠し', '千と千尋の神隠し')).toBe(true)
  expect(sameTitle('千と千尋の神隠し', 'となりのトトロ')).toBe(false)
  expect(sameTitle('Мастер и Маргарита', 'мастер и маргарита!')).toBe(true)
  expect(sameTitle('Мастер и Маргарита', 'Война и мир')).toBe(false)
})

test('titles sort without case or accents', () => {
  expect(titleSort('Éclair')).toBe('eclair')
})
