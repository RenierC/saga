import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { GalleryGrid } from './GalleryGrid'
import { GalleryContinuityProvider } from './galleryContinuity'

function Page() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <GalleryContinuityProvider>
      {id ? (
        <button onClick={() => navigate(-1)}>Back</button>
      ) : (
        <GalleryGrid
          items={[
            {
              id: 'one',
              category: 'anime',
              title: 'One',
              year: null,
              status: 'queued',
              rating: null,
              coverUrl: null,
              position: null,
            },
          ]}
          shelf="anime"
          search="?sort=title"
          loading={false}
          canLoadMore={false}
          loadingMore={false}
          onLoadMore={() => {}}
          hideStatus={false}
          filtered={false}
          count={1}
          onAdd={() => {}}
          onClearFilter={() => {}}
        />
      )}
    </GalleryContinuityProvider>
  )
}

describe('fixed category gallery continuity', () => {
  it('captures the card inside the provider and restores focus and scroll after back', async () => {
    render(
      <MemoryRouter initialEntries={['/anime?sort=title']}>
        <Routes>
          <Route path="/anime" element={<Page />} />
          <Route path="/anime/:id" element={<Page />} />
        </Routes>
      </MemoryRouter>,
    )
    const region = screen.getByRole('region', { name: 'Gallery results' })
    region.scrollTop = 120
    fireEvent.click(screen.getByRole('link', { name: /One/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(screen.getByRole('link', { name: /One/ })).toHaveFocus())
    expect(screen.getByRole('region', { name: 'Gallery results' }).scrollTop).toBe(120)
  })
})
