import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { useBooksPort } from './BooksContext'

type Mode = 'manual' | 'provider'
type Props = { open: boolean; mode: Mode; onClose: () => void; onCreated: (id: string) => void; onManualEntry: () => void }

export function BookEntryDialog({ open, mode, onClose, onCreated, onManualEntry }: Props) {
  const port = useBooksPort()
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [pages, setPages] = useState('')
  const [searchText, setSearchText] = useState('')
  const [results, setResults] = useState<Awaited<ReturnType<typeof port.searchProvider>>>([])
  const matches = useQuery(api.books.providerMatches, results.length ? { records: results.map(row => ({ provider: row.provider, id: row.id })) } : 'skip')
  const matchingItemId = (provider: string, id: string) => matches?.find(row => row.provider === provider && row.id === id)?.itemId
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [createPending, setCreatePending] = useState(false)
  const [manualPending, setManualPending] = useState(false)
  const [error, setError] = useState('')
  const retryKey = useRef<string | null>(null)
  const providerIntentIds = useRef(new Map<string, string>())
  const searchSequence = useRef(0)
  const searchQueue = useRef(Promise.resolve())
  const lastSearchStart = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; searchSequence.current++ }
  }, [])

  const close = () => {
    if (createPending || manualPending) return
    onClose()
  }

  const addManual = async () => {
    if (!title.trim()) { setError('Title is required.'); return }
    if (pages && (!/^\d+$/.test(pages) || Number(pages) <= 0)) { setError('Total pages must be a positive whole number.'); return }
    retryKey.current ??= crypto.randomUUID()
    setManualPending(true); setError('')
    try {
      const result = await port.create({ title: title.trim(), author: author.trim(), ...(pages ? { totalPages: Number(pages) } : {}), retryKey: retryKey.current, source: { provider: 'manual', id: '', summary: '' } })
      if (!mounted.current) return
      retryKey.current = null
      onCreated(result.id)
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Could not add this book. Retry to try again.')
    } finally { if (mounted.current) setManualPending(false) }
  }

  const search = async () => {
    const sequence = ++searchSequence.current
    if (createPending || manualPending) return
    setSearchStatus('loading'); setError(''); setResults([])
    const pending = searchQueue.current.then(async () => {
      const delay = Math.max(0, 1_000 - (Date.now() - lastSearchStart.current))
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (sequence !== searchSequence.current) return null
      lastSearchStart.current = Date.now()
      return await port.searchProvider({ query: searchText.trim() })
    })
    searchQueue.current = pending.then(() => undefined, () => undefined)
    try {
      const nextResults = await pending
      if (sequence === searchSequence.current && nextResults !== null) {
        setResults(nextResults)
        setSearchStatus('success')
      }
    } catch (cause) {
      if (sequence === searchSequence.current) {
        setError(cause instanceof Error ? cause.message : 'Open Library search failed. Retry.')
        setSearchStatus('error')
      }
    } finally { /* Search state is query-scoped; creation has its own lock. */ }
  }

  const addSelected = async (result: (typeof results)[number]) => {
    if (createPending || manualPending) return
    const providerRecord = `${result.provider}:${result.id}`
    const existing = matchingItemId(result.provider, result.id)
    if (existing) { onCreated(existing); return }
    const intentId = providerIntentIds.current.get(providerRecord) ?? crypto.randomUUID()
    providerIntentIds.current.set(providerRecord, intentId)
    searchSequence.current++
    setCreatePending(true); setError('')
    try {
      const created = await port.create({
        title: result.title,
        author: result.author,
        ...(result.publishedYear === undefined ? {} : { publishedYear: result.publishedYear }),
        retryKey: intentId,
        source: { provider: result.provider, id: result.id, summary: result.summary, canonicalUrl: result.canonicalUrl, ...(result.coverId ? { coverId: result.coverId } : {}) },
      })
      if (!mounted.current) return
      providerIntentIds.current.delete(providerRecord)
      onCreated(created.id)
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Could not add this result. Try again.')
    } finally { if (mounted.current) setCreatePending(false) }
  }

  return <Dialog open={open} onOpenChange={next => !next && close()}>
    <DialogContent variant="drawer" aria-describedby={undefined} className="saga-metadata-drawer overflow-hidden bg-sidebar p-0 text-foreground">
      <header className="saga-drawer-head"><DialogTitle>{mode === 'manual' ? 'Add book manually' : 'Search Open Library'}</DialogTitle></header>
      {mode === 'manual' ? <div className="saga-drawer-body">
        <div className="saga-drawer-field"><label htmlFor="convex-book-title">Title</label><Input id="convex-book-title" value={title} onChange={event => { retryKey.current = null; setTitle(event.target.value) }} autoFocus /></div>
        <div className="saga-drawer-field"><label htmlFor="convex-book-author">Author</label><Input id="convex-book-author" value={author} onChange={event => { retryKey.current = null; setAuthor(event.target.value) }} /></div>
        <div className="saga-drawer-field"><label htmlFor="convex-book-pages">Total pages</label><Input id="convex-book-pages" type="number" inputMode="numeric" min="1" step="1" value={pages} onChange={event => { retryKey.current = null; setPages(event.target.value) }} placeholder="Unknown" /></div>
        <p className="text-xs text-muted-foreground">Status starts in Watchlist. Rating, reading position, count and personal note remain unknown until you set them.</p>
      </div> : <div className="saga-drawer-body">
        <p className="text-xs text-muted-foreground">Searches Open Library when you ask. Page count and edition details stay unknown until you enter them.</p>
        <div className="saga-drawer-field"><label htmlFor="convex-provider-query">Search title or author</label><div className="flex gap-2"><Input id="convex-provider-query" value={searchText} disabled={createPending} onChange={event => { if (createPending) return; searchSequence.current++; setSearchText(event.target.value); setResults([]); setError(''); setSearchStatus('idle') }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!createPending) void search() } }} /><Button type="button" variant="outline" disabled={searchStatus === 'loading' || createPending || manualPending || !searchText.trim()} onClick={() => void search()}>{searchStatus === 'loading' ? 'Searching…' : 'Search'}</Button></div></div>
        {results.map(result => { const existing = matchingItemId(result.provider, result.id); return <button key={`${result.provider}:${result.id}`} type="button" className="w-full rounded-md border border-border p-3 text-left hover:bg-secondary/40" disabled={createPending || manualPending || searchStatus === 'loading'} onClick={() => existing ? onCreated(existing) : void addSelected(result)}><strong className="block">{result.title}</strong><span className="block text-xs text-muted-foreground">{result.author || 'Author unavailable'}{result.publishedYear ? ` · ${result.publishedYear}` : ''}</span>{result.summary && <span className="mt-2 block text-sm">{result.summary}</span>}<span className="mt-2 block text-xs text-muted-foreground">Open Library work {result.id}</span>{existing && <span className="mt-2 block text-xs text-muted-foreground">In your library · Open item</span>}</button> })}
        {searchStatus === 'success' && !error && results.length === 0 && searchText.trim() && <p role="status" className="text-sm text-muted-foreground">No results found. You can try another search or enter the book manually.</p>}
      </div>}
      <footer className="saga-drawer-footer">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="saga-drawer-actions"><Button type="button" variant="outline" disabled={createPending || manualPending} onClick={close}>Cancel</Button>{mode === 'manual' ? <Button type="button" disabled={manualPending} onClick={() => void addManual()}>{manualPending ? 'Adding…' : error ? 'Retry add' : 'Add book'}</Button> : <Button type="button" variant="outline" disabled={createPending || manualPending} onClick={onManualEntry}>Enter manually</Button>}</div>
      </footer>
    </DialogContent>
  </Dialog>
}
