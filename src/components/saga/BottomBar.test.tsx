import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BottomBar, useHideOnScroll } from './BottomBar'

afterEach(cleanup)

function Harness() {
  const bar = useHideOnScroll()
  return (
    <>
      <div onScrollCapture={bar.onScrollCapture} data-testid="column">
        <div data-testid="page" />
      </div>
      <BottomBar hidden={bar.hidden} current="shelf" shelfHref="/anime" onSearch={() => {}} onAdd={() => {}} />
    </>
  )
}

describe('BottomBar', () => {
  it('has Shelf, Search, Add, Activity and Settings, with the current page marked', () => {
    render(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav.textContent).toBe('ShelfSearchActivitySettings')
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Shelf' })).toHaveAttribute('aria-current', 'page')
  })

  it('hides while scrolling down and returns on the first scroll up', () => {
    render(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    )
    const page = screen.getByTestId('page')
    const scrollTo = (top: number) => {
      page.scrollTop = top
      fireEvent.scroll(page)
    }
    const nav = screen.getByRole('navigation', { name: 'Main' })
    scrollTo(200)
    expect(nav.className).toContain('translate-y-full')
    scrollTo(150)
    expect(nav.className).not.toContain('translate-y-full')
  })
})
