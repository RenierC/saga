import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useCategoryPreferences, CategoryPreferencesProvider } from './categoryPreferences'

function Probe() {
  const prefs = useCategoryPreferences()
  return (
    <div>
      <output data-testid="order">{prefs.categoryOrder.join(',')}</output>
      <output data-testid="visible">{prefs.visibleCategories.join(',')}</output>
      <button onClick={() => prefs.setVisible('anime', false)}>hide anime</button>
      <button onClick={() => prefs.setVisible('movies', true)}>show movies</button>
      <button onClick={() => prefs.moveCategory('games', 0)}>move games first</button>
      <button onClick={prefs.restoreDefaults}>restore</button>
    </div>
  )
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('CategoryPreferences', () => {
  it('uses a valid all-visible default outside a provider without reading global storage', () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({ categoryOrder: ['games'], visibleCategories: ['games'] }),
    )
    render(<Probe />)
    expect(screen.getByTestId('order')).toHaveTextContent('anime,movies,books,series,games')
    expect(screen.getByTestId('visible')).toHaveTextContent('anime,movies,books,series,games')
  })

  it('normalizes malformed lists, duplicate/unknown keys and repairs all-hidden state', () => {
    localStorage.setItem(
      'saga-category-preferences',
      JSON.stringify({ version: 1, categoryOrder: ['games', 'games', 'unknown'], visibleCategories: ['unknown'] }),
    )
    render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    expect(screen.getByTestId('order')).toHaveTextContent('games,anime,movies,books,series')
    expect(screen.getByTestId('visible')).toHaveTextContent('games')
  })

  it('guards the last visible category, applies order/visibility immediately, restores defaults and persists', () => {
    render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    fireEvent.click(screen.getByText('hide anime'))
    expect(screen.getByTestId('visible')).not.toHaveTextContent('anime')
    fireEvent.click(screen.getByText('move games first'))
    expect(screen.getByTestId('order')).toHaveTextContent('games,anime,movies,books,series')
    fireEvent.click(screen.getByText('restore'))
    expect(screen.getByTestId('order')).toHaveTextContent('anime,movies,books,series,games')
    expect(screen.getByTestId('visible')).toHaveTextContent('anime,movies,books,series,games')
    expect(JSON.parse(localStorage.getItem('saga-category-preferences')!).categoryOrder).toEqual([
      'anime',
      'movies',
      'books',
      'series',
      'games',
    ])
  })

  it('keeps current-tab changes usable when storage writes fail and follows cross-tab events', () => {
    render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    fireEvent.click(screen.getByText('hide anime'))
    expect(screen.getByTestId('visible')).not.toHaveTextContent('anime')
    fireEvent(
      window,
      new StorageEvent('storage', {
        key: 'saga-category-preferences',
        newValue: JSON.stringify({ categoryOrder: ['books'], visibleCategories: ['books'] }),
      }),
    )
    expect(screen.getByTestId('order')).toHaveTextContent('books,anime,movies,series,games')
    expect(screen.getByTestId('visible')).toHaveTextContent('books')
  })

  it('refuses to hide the last visible category at the store boundary', () => {
    localStorage.setItem('saga-category-preferences', JSON.stringify({ visibleCategories: ['anime'] }))
    render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    fireEvent.click(screen.getByText('hide anime'))
    expect(screen.getByTestId('visible').textContent).toBe('anime')
    fireEvent.click(screen.getByText('show movies'))
    fireEvent.click(screen.getByText('hide anime'))
    expect(screen.getByTestId('visible').textContent).toBe('movies')
  })

  it('restores the same category preferences after a provider remount without changing the theme', () => {
    localStorage.setItem('saga-theme', 'catppuccin')
    const first = render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    fireEvent.click(screen.getByText('hide anime'))
    fireEvent.click(screen.getByText('move games first'))
    first.unmount()
    render(
      <CategoryPreferencesProvider>
        <Probe />
      </CategoryPreferencesProvider>,
    )
    expect(screen.getByTestId('order').textContent).toBe('games,anime,movies,books,series')
    expect(screen.getByTestId('visible').textContent).toBe('games,movies,books,series')
    fireEvent.click(screen.getByText('restore'))
    expect(localStorage.getItem('saga-theme')).toBe('catppuccin')
  })
})
