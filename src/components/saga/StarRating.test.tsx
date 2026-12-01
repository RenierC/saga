import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { StarRating } from './StarRating'

// jsdom getBoundingClientRect returns all zeros — stub it so coordinate math works
function stubStarRects(container: HTMLElement) {
  const starDivs = container.querySelectorAll<HTMLElement>('div[style*="width: 21px"]')
  starDivs.forEach((div, i) => {
    vi.spyOn(div, 'getBoundingClientRect').mockReturnValue({
      left: 100 + i * 23, // each star ~21px + 2px gap
      top: 50,
      width: 21,
      height: 14,
      right: 100 + i * 23 + 21,
      bottom: 64,
      x: 100 + i * 23,
      y: 50,
      toJSON: () => ({}),
    } as DOMRect)
  })
}

describe('StarRating', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders with a value', () => {
    render(<StarRating value={4} />)
    expect(document.querySelector('.inline-flex')).toBeInTheDocument()
  })

  it('shows numeric value when showValue is true', () => {
    render(<StarRating value={6} showValue />)
    expect(screen.getByText('6')).toBeInTheDocument()
    expect(screen.getByText('/ 10')).toBeInTheDocument()
  })

  it('shows placeholder when value is null and showValue is true', () => {
    render(<StarRating value={null} showValue placeholder="—" />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('does not call onChange when readOnly', () => {
    const handleChange = vi.fn()
    render(<StarRating value={4} onChange={handleChange} readOnly />)
    const starDiv = document.querySelector<HTMLElement>('div[style*="width: 21px"]')
    starDiv?.click()
    expect(handleChange).not.toHaveBeenCalled()
  })

  it('commits value 6 when star 3 right half is clicked', async () => {
    const handleChange = vi.fn()
    const { container } = render(<StarRating value={null} onChange={handleChange} />)
    stubStarRects(container)

    const starDivs = container.querySelectorAll<HTMLElement>('div[style*="width: 21px"]')
    const star3 = starDivs[2]! // 0-indexed: star 3
    const rect = star3.getBoundingClientRect()
    // Right half of star 3 → 6 pts (3 * 2)
    const clickX = rect.left + rect.width * 0.8

    await act(async () => {
      fireEvent.click(star3, { clientX: clickX, clientY: rect.top + rect.height / 2 })
    })
    vi.runAllTimers()

    expect(handleChange).toHaveBeenCalledWith(6)
  })

  it('resets to 0 when clicking the same star again', async () => {
    const handleChange = vi.fn()
    const { container } = render(<StarRating value={6} onChange={handleChange} />)
    stubStarRects(container)

    const starDivs = container.querySelectorAll<HTMLElement>('div[style*="width: 21px"]')
    const star3 = starDivs[2]!
    const rect = star3.getBoundingClientRect()
    const clickX = rect.left + rect.width * 0.8

    await act(async () => {
      fireEvent.click(star3, { clientX: clickX, clientY: rect.top + rect.height / 2 })
    })
    vi.runAllTimers()

    // value=6 = full star 3; clicking same star resets to 0
    expect(handleChange).toHaveBeenCalledWith(0)
  })
})
