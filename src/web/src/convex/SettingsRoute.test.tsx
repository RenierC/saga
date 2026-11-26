import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { CategoryPreferencesProvider } from '@/lib/CategoryPreferences'
import { ThemeProvider } from '@/lib/ThemeContext'
import { SettingsRoute } from './SettingsRoute'

vi.mock('@/components/Layout', () => ({ Layout: ({ overrideContent }: { overrideContent: ReactNode }) => overrideContent }))

afterEach(() => { cleanup(); localStorage.clear() })
function page() { return render(<MemoryRouter initialEntries={['/settings']}><ThemeProvider><CategoryPreferencesProvider><SettingsRoute /></CategoryPreferencesProvider></ThemeProvider></MemoryRouter>) }

describe('Convex Settings route', () => {
  it('shows only the agreed sections, changes appearance immediately and supports visibility, reorder and restore', async () => {
    page()
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Visible categories' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Kanagawa' }).querySelector('.saga-settings-theme-swatch')).toHaveAttribute('data-theme', 'command')
    expect(screen.getByRole('radio', { name: 'Tokyo Night' }).querySelector('.saga-settings-theme-swatch')).toHaveAttribute('data-theme', 'tokyo-night')
    expect(screen.getByRole('radio', { name: 'Catppuccin' }).querySelector('.saga-settings-theme-swatch')).toHaveAttribute('data-theme', 'catppuccin')
    expect(screen.queryByText('Media sources')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Tokyo Night/ }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'tokyo-night')
    fireEvent.click(screen.getByRole('switch', { name: 'Show Anime' }))
    expect(screen.getByRole('switch', { name: 'Show Anime' })).not.toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: 'Show Anime' }))
    expect(screen.getByRole('switch', { name: 'Show Anime' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Move Movies up' }))
    expect(screen.getByRole('list', { name: 'Category visibility and order' }).firstElementChild).toHaveTextContent('Movies')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move Movies down' })).toHaveFocus())
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }))
    expect(screen.getByRole('switch', { name: 'Show Anime' })).toBeChecked()
    expect(document.documentElement).toHaveAttribute('data-theme', 'tokyo-night')
  })

  it('uses one theme tab stop and supports radio-group arrow, Home and End navigation', () => {
    page()
    const kanagawa = screen.getByRole('radio', { name: 'Kanagawa' })
    const tokyo = screen.getByRole('radio', { name: 'Tokyo Night' })
    const catppuccin = screen.getByRole('radio', { name: 'Catppuccin' })
    expect(kanagawa).toHaveAttribute('tabindex', '0')
    expect(tokyo).toHaveAttribute('tabindex', '-1')
    kanagawa.focus()
    fireEvent.keyDown(kanagawa, { key: 'ArrowRight' })
    expect(tokyo).toHaveFocus()
    expect(tokyo).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(tokyo, { key: 'End' })
    expect(catppuccin).toHaveFocus()
    expect(document.documentElement).toHaveAttribute('data-theme', 'catppuccin')
    fireEvent.keyDown(catppuccin, { key: 'ArrowRight' })
    expect(kanagawa).toHaveFocus()
    fireEvent.keyDown(kanagawa, { key: 'ArrowLeft' })
    expect(catppuccin).toHaveFocus()
    fireEvent.keyDown(catppuccin, { key: 'Home' })
    expect(kanagawa).toHaveFocus()
  })

  it('keeps at least one category visible', () => {
    page()
    for (const category of ['Movies', 'Books', 'Series', 'Games']) fireEvent.click(screen.getByRole('switch', { name: `Show ${category}` }))
    expect(screen.getByText('Keep at least one category visible. Show another category first to replace it.')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Show Anime' })).toBeDisabled()
  })

  it('drops on the hovered row index, including adjacent and final positions, and ignores unknown drag data', () => {
    page()
    const values = new Map<string, string>()
    const dataTransfer: Pick<DataTransfer, 'setData' | 'getData' | 'effectAllowed' | 'dropEffect'> = { setData: (key, value) => { values.set(key, value) }, getData: key => values.get(key) ?? '', effectAllowed: 'move', dropEffect: 'move' }
    const row = (name: string) => screen.getByText(name, { selector: '.saga-settings-category-name' }).closest('li')!

    fireEvent.dragStart(row('Anime'), { dataTransfer })
    fireEvent.drop(row('Movies'), { dataTransfer })
    expect(screen.getAllByText(/^(Anime|Movies|Books|Series|Games)$/).map(node => node.textContent)).toEqual(['Movies', 'Anime', 'Books', 'Series', 'Games'])

    values.set('text/plain', 'anime')
    fireEvent.dragStart(row('Anime'), { dataTransfer })
    fireEvent.drop(row('Games'), { dataTransfer })
    expect(screen.getAllByText(/^(Anime|Movies|Books|Series|Games)$/).map(node => node.textContent)).toEqual(['Movies', 'Books', 'Series', 'Games', 'Anime'])

    values.set('text/plain', 'bogus')
    fireEvent.drop(row('Movies'), { dataTransfer })
    expect(screen.getAllByText(/^(Anime|Movies|Books|Series|Games)$/).map(node => node.textContent)).toEqual(['Movies', 'Books', 'Series', 'Games', 'Anime'])
    expect(screen.queryByText(/undefined moved/)).not.toBeInTheDocument()
  })
})
