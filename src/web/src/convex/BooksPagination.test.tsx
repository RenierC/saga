import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { BooksRoute } from './ConvexApp'
import { GalleryContinuityProvider } from '@/lib/galleryContinuity'

const hub = vi.hoisted(() => ({ selectedItemId:null, setSelectedItemId:vi.fn(), setItemCount:vi.fn(), viewMode:'grid' }))
vi.mock('convex/react', () => ({
  useQuery: (_ref: unknown, args: unknown) => args === 'skip' ? undefined : true,
  usePaginatedQuery: () => {
    const [loaded,setLoaded] = useState(false)
    const rows=Array.from({length:loaded?51:50},(_,i)=>({_id:`book-${i}`, title:`Book ${i}`, category:'books',status:'watchlist',rating:null,author:'Author',coverUrl:null,galleryCoverUrl:null}))
    return {results:rows,status:loaded?'Exhausted':'CanLoadMore',loadMore:()=>setLoaded(true)}
  },
  ConvexReactClient: class {},
}))
vi.mock('@/components/CommandPalette/useCommandPalette', () => ({ useCommandPalette: () => ({ openCmdK: vi.fn() }), CommandPaletteProvider: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('./BooksContext', () => ({useBooksPort:()=>({books:[]})}))
vi.mock('@/lib/HubContext',()=>({useHub:()=>hub}))
vi.mock('./ConvexLayout',()=>({ConvexLayout:({overrideContent,detailContent}:{overrideContent:ReactNode;detailContent:ReactNode})=>{
  const {id}=useParams();return <GalleryContinuityProvider>{id?detailContent:overrideContent}</GalleryContinuityProvider>
}}))
vi.mock('./BooksDetailRoute',()=>({BooksDetailRoute:()=> <div>Book detail</div>}))
vi.mock('./SafeSelection',()=>({SafeSelection:({children}:{children:ReactNode})=><>{children}</>}))

function Back() { const navigate=useNavigate(); return <button onClick={()=>navigate(-1)}>Browser Back</button> }

describe('Books paginated return',()=>{
  it('keeps the loaded second page, scroll and focused card after detail Back',async()=>{
    render(<MemoryRouter initialEntries={['/books?status=watchlist&sort=title']}><Back/><Routes><Route path="/books" element={<BooksRoute/>}/><Route path="/books/:id" element={<BooksRoute/>}/></Routes></MemoryRouter>)
    fireEvent.click(screen.getByRole('button',{name:'Load more books'}))
    const card=screen.getByRole('button',{name:/Book 50/}); const scroll=screen.getByRole('region',{name:'Gallery results'}); scroll.scrollTop=500
    fireEvent.click(card); expect(screen.getByText('Book detail')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Browser Back'}))
    await waitFor(()=>expect(screen.getByRole('button',{name:/Book 50/})).toHaveFocus())
    expect(screen.getByRole('region',{name:'Gallery results'}).scrollTop).toBe(500)
  })
})
