import { expect, test } from 'vitest'
import { htmlText } from './util'

test('provider markup becomes plain paragraphs', () => {
  expect(htmlText('Line one.<br><br>Two &amp; three<br />four <i>five</i>')).toBe('Line one.\n\nTwo & three\nfour five')
  expect(htmlText('<p>First</p><p>Second</p>')).toBe('First\n\nSecond')
  expect(htmlText('<br>')).toBeNull()
  expect(htmlText('the country&rsquo;s best &ndash; the end&hellip;')).toBe('the country’s best – the end…')
})
