import { useEffect, useId, useRef, useState } from 'react'
import { normalizeCoverFile, type LocalCoverInput as LocalCoverPayload } from '@/lib/localCover'

export function isLocalCoverReference(value: string | null | undefined): boolean {
  if (!value) return false
  try { return /\/api\/(?:libraries\/(?:demo|personal)\/)?items\/[^/]+\/cover$/.test(new URL(value, window.location.origin).pathname) }
  catch { return false }
}

export function LocalCoverInput({ value, onChange, onProcessing, disabled = false, presentation = 'compact' }: {
  value: string | null
  onChange: (remoteUrl: string | null, localCover: LocalCoverPayload | null | undefined) => void
  onProcessing?: (processing: boolean) => void
  disabled?: boolean
  presentation?: 'compact' | 'prominent'
}) {
  const urlInputId = useId()
  const [localCover, setLocalCover] = useState<LocalCoverPayload | null>(null)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState(value)
  const generation = useRef(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const localPreview = localCover ? `data:${localCover.mimeType};base64,${localCover.dataBase64}` : null

  useEffect(() => { setPreview(localPreview ?? value) }, [value, localPreview])
  useEffect(() => () => { generation.current += 1 }, [])

  async function selectFile(file?: File) {
    if (!file || disabled || processing) return
    const id = ++generation.current
    setProcessing(true); onProcessing?.(true); setError(null)
    try {
      const normalized = await normalizeCoverFile(file)
      if (generation.current !== id) return
      setLocalCover(normalized); setPreview(`data:${normalized.mimeType};base64,${normalized.dataBase64}`)
      onChange(null, normalized)
    } catch (cause) {
      if (generation.current !== id) return
      setError(cause instanceof Error ? cause.message : 'Could not process this image.')
    } finally {
      if (generation.current === id) { setProcessing(false); onProcessing?.(false) }
    }
  }

  function changeUrl(url: string) {
    generation.current += 1; setLocalCover(null); setError(null); setPreview(url.trim() || null)
    onChange(url.trim() || null, undefined)
  }
  function remove() {
    generation.current += 1; setLocalCover(null); setError(null); setPreview(null)
    onChange(null, isLocalCoverReference(value) ? null : undefined)
  }

  return (
    <div className={`local-cover-field${presentation === 'prominent' ? ' local-cover-field-prominent' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); void selectFile(event.dataTransfer.files[0]) }}>
      <label className="local-cover-label">Cover <span>(optional)</span></label>
      <div className={`local-cover-picker${dragging ? ' is-dragging' : ''}${presentation === 'prominent' ? ' local-cover-picker-prominent' : ''}`}>
        {presentation === 'prominent' ? <>
          {preview ? <button type="button" className="local-cover-preview-button" aria-label="Replace cover image" onClick={() => fileRef.current?.click()} disabled={disabled || processing}><img className="local-cover-preview" src={preview} alt="Cover preview" /></button> : <button type="button" className="local-cover-prominent-empty" onClick={() => fileRef.current?.click()} disabled={disabled || processing}><span aria-hidden="true">▧</span><strong>{processing ? 'Preparing…' : 'Choose an image'}</strong><small>or drag it here</small></button>}
          <div className="local-cover-actions">
            {preview && <button type="button" className="local-cover-browse" onClick={() => fileRef.current?.click()} disabled={disabled || processing} aria-label="Replace image">{processing ? 'Preparing…' : 'Replace image'}</button>}
            {preview && <button type="button" className="local-cover-remove" onClick={remove} disabled={disabled || processing}>Remove cover</button>}
          </div>
        </> : <>
          {preview ? <img className="local-cover-preview" src={preview} alt="Cover preview" /> : <div className="local-cover-preview local-cover-empty" aria-label="No cover preview">No cover</div>}
          <div className="local-cover-actions">
            <button type="button" className="local-cover-browse" onClick={() => fileRef.current?.click()} disabled={disabled || processing}>{processing ? 'Preparing…' : 'Browse image'}</button>
            <span className="local-cover-help">or drop PNG, JPEG, WebP</span>
            {preview && <button type="button" className="local-cover-remove" onClick={remove} disabled={disabled || processing}>Remove cover</button>}
          </div>
        </>}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={disabled || processing} onChange={event => { void selectFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      </div>
      {!isLocalCoverReference(value) && <><label className="local-cover-url-label" htmlFor={urlInputId}>{presentation === 'prominent' ? '' : 'Or use a cover URL'}</label><input id={urlInputId} aria-label="Cover image URL" type="url" value={localCover ? '' : (value ?? '')} placeholder={presentation === 'prominent' ? 'Or paste a cover URL' : 'https://…'} disabled={disabled || processing} onChange={event => changeUrl(event.target.value)} /></>}
      {processing && <span role="status">Optimizing cover…</span>}
      {error && <p className="add-form-error" role="alert">{error}</p>}
    </div>
  )
}
