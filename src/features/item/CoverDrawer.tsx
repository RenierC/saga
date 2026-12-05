import { useState } from 'react'
import { useMutation } from 'convex/react'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Drawer, DrawerField } from '@/components/saga/Drawer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resizeCover } from './resizeCover'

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
  const setCover = useMutation(api.items.setCover)
  const uploadUrl = useMutation(api.items.generateCoverUploadUrl)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (choose: () => Promise<Choice>) => {
    setBusy(true)
    setError('')
    try {
      await setCover({ id, choice: await choose() })
      onClose()
    } catch (cause) {
      setError(
        cause instanceof Error && !cause.message.includes('[CONVEX')
          ? cause.message
          : 'Couldn’t save the cover. Check the image or link and try again.',
      )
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
      title="Change artwork"
      onClose={onClose}
      busy={busy}
      footer={
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {coverUrl && <img src={coverUrl} alt="Current artwork" className="mx-auto max-h-48 max-w-full object-contain" />}
      <DrawerField id="cover-url" label="HTTPS image URL">
        <Input
          id="cover-url"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://…"
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !validUrl}
          onClick={() => void save(async () => ({ kind: 'url', url }))}
        >
          Use image URL
        </Button>
      </DrawerField>
      <DrawerField
        id="cover-file"
        label="Upload image"
        hint="PNG, JPEG, or WebP · resized in your browser before upload"
      >
        <input
          id="cover-file"
          className="block w-full text-sm"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !file}
          onClick={() => file && void save(() => upload(file))}
        >
          Save uploaded artwork
        </Button>
      </DrawerField>
      {hasProviderCover && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void save(async () => ({ kind: 'provider' }))}
        >
          Use provider artwork
        </Button>
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() => void save(async () => ({ kind: 'none' }))}
      >
        Remove artwork
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </Drawer>
  )
}
