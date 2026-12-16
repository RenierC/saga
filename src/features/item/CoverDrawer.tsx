import { useRef, useState } from 'react'
import { ImageUp } from 'lucide-react'
import { useMutation } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Drawer } from '@/components/saga/Drawer'
import { useDemo } from '@/components/saga/DemoBanner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resizeCover } from './resizeCover'
import { errorText } from '@/lib/utils'

type Choice = FunctionArgs<typeof api.items.setCover>['choice']

/** Change an item's cover: a pasted HTTPS URL, an uploaded image, the provider's artwork, or none. */
export function CoverDrawer({
  id,
  coverUrl,
  hasProviderCover,
  onClose,
}: {
  id: Id<'items'>
  coverUrl: string | null
  hasProviderCover: boolean
  onClose: () => void
}) {
  const demo = useDemo()
  const setCover = useMutation(api.items.setCover)
  const uploadUrl = useMutation(api.items.generateCoverUploadUrl)
  const [url, setUrl] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (choose: () => Promise<Choice>) => {
    setBusy(true)
    setError('')
    try {
      await setCover({ id, choice: await choose() })
      onClose()
    } catch (cause) {
      setError(errorText(cause, 'Couldn’t save the cover. Check the image or link and try again.'))
    } finally {
      setBusy(false)
    }
  }
  const upload = async (picked: File): Promise<Choice> => {
    const image = await resizeCover(picked)
    const response = await fetch(await uploadUrl(), {
      method: 'POST',
      headers: { 'Content-Type': image.type },
      body: image,
    })
    if (!response.ok) throw new Error('Couldn’t upload the image.')
    const { storageId } = (await response.json()) as { storageId: Id<'_storage'> }
    return { kind: 'upload', storageId }
  }
  const validUrl = (() => {
    try {
      return new URL(url).protocol === 'https:'
    } catch {
      return false
    }
  })()
  return (
    <Drawer
      title="Change cover"
      onClose={onClose}
      busy={busy}
      footer={
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {coverUrl && <img src={coverUrl} alt="Current cover" className="mx-auto max-h-48 max-w-full object-contain" />}
      {!demo && (
        <div className="flex flex-col gap-1.5">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
            <ImageUp aria-hidden="true" /> {busy ? 'Saving' : 'Upload an image'}
          </Button>
          <small className="t-label">PNG, JPEG or WebP. It’s resized here before it uploads.</small>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(event) => {
              const picked = event.target.files?.[0]
              event.target.value = ''
              if (picked) void save(() => upload(picked))
            }}
          />
        </div>
      )}
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (validUrl && !busy) void save(async () => ({ kind: 'url', url }))
        }}
      >
        <label htmlFor="cover-url" className="t-label">
          {demo ? 'Paste an HTTPS image link' : 'Or paste an HTTPS image link'}
        </label>
        <div className="flex gap-2">
          <Input
            id="cover-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com/cover.jpg"
          />
          <Button type="submit" variant="secondary" disabled={busy || !validUrl}>
            Use link
          </Button>
        </div>
      </form>
      {hasProviderCover && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void save(async () => ({ kind: 'provider' }))}
        >
          Use provider cover
        </Button>
      )}
      {coverUrl &&
        (confirmRemove ? (
          <p className="t-body flex flex-wrap items-center gap-2">
            <span>Remove this cover?</span>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmRemove(false)}>
              Keep it
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              className="border-destructive text-destructive"
              onClick={() => void save(async () => ({ kind: 'none' }))}
            >
              Remove
            </Button>
          </p>
        ) : (
          <Button
            type="button"
            variant="quiet"
            size="sm"
            className="self-start"
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
          >
            Remove cover
          </Button>
        ))}
      {error && (
        <p role="alert" className="t-body text-destructive">
          {error}
        </p>
      )}
    </Drawer>
  )
}
