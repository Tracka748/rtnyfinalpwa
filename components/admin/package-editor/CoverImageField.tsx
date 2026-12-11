'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { safeExternalUrl } from '@/lib/safe-url'
import { PACKAGE_IMAGE_ACCEPT, PACKAGE_IMAGE_HINT, precheckPackageImage, readUploadResponse } from '@/lib/package-image'
import { BODY } from '@/components/admin/requests/ui'
import { BTN_OUTLINE, FILE_INPUT, FILE_PICK, LABEL } from './fields'

export const COVER_UPLOADING_TEXT = 'Uploading… Save and Submit for review wait until the image has uploaded.'

const NOTE = `${BODY} break-words text-[#7DD8E8]`
const PROBLEM = `${BODY} break-words text-red-300`

interface Props {
  /** The draft's cover_image_url field. */
  value: string
  disabled: boolean
  /** The upload route for this version. */
  uploadPath: string
  /** True when the saved value cannot be saved again (an old link that is not https). */
  problem: boolean
  /** Puts the new value in the draft's cover field through the normal draft change path. */
  onChange: (value: string) => void
  onUploadingChange: (uploading: boolean) => void
}

/** The package cover: a preview, Choose or Replace image, and Remove image. Uploading never saves the draft. */
export function CoverImageField({ value, disabled, uploadPath, problem, onChange, onUploadingChange }: Props) {
  const id = useId()
  const inputId = `${id}-file`
  const hintId = `${id}-hint`
  const statusId = `${id}-status`
  const [uploading, setUploading] = useState(false)
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled
  const uploadingChangeRef = useRef(onUploadingChange)
  uploadingChangeRef.current = onUploadingChange

  const preview = safeExternalUrl(value)
  const off = disabled || uploading

  useEffect(() => setPreviewFailed(false), [value])
  // Leaving the page mid-upload must not leave Save blocked.
  useEffect(() => () => uploadingChangeRef.current(false), [])

  const setBusy = (next: boolean) => {
    setUploading(next)
    onUploadingChange(next)
  }

  async function upload(file: File) {
    const first = precheckPackageImage(file)
    if (first) {
      setStatus({ text: first, error: true })
      return
    }
    setBusy(true)
    setStatus(null) // COVER_UPLOADING_TEXT shows while the upload runs
    let result: ReturnType<typeof readUploadResponse>
    try {
      const body = new FormData()
      body.append('file', file)
      const res = await fetch(uploadPath, { method: 'POST', body })
      const json: unknown = await res.json().catch(() => null)
      result = readUploadResponse(res.status, json)
    } catch {
      result = readUploadResponse(null, null)
    }
    setBusy(false)
    if (!result.ok) {
      setStatus({ text: result.error, error: true })
      return
    }
    if (disabledRef.current) {
      setStatus({ text: 'The editor is locked right now, so the new image was not added. Try again when you can edit.', error: true })
      return
    }
    onChange(result.url)
    setStatus({ text: 'Image uploaded. It will be saved with your other changes.', error: false })
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // choosing the same file again still fires a change
    if (file && !off) void upload(file)
  }

  function remove() {
    if (off) return
    onChange('')
    setStatus({ text: 'Image removed. This will be saved with your other changes.', error: false })
  }

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className={LABEL}>Cover image (optional)</legend>

      {preview && !previewFailed ? (
        // Old covers can be on any https host, so a plain <img> (next/image only allows configured hosts).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview} alt="The current cover image" onError={() => setPreviewFailed(true)}
          className="aspect-[3/2] w-full max-w-md rounded-lg border border-white/20 object-cover"
        />
      ) : (
        <p className={NOTE}>{value ? 'The current image cannot be shown here.' : 'No cover image yet.'}</p>
      )}

      {problem && <p className={PROBLEM}>The current image cannot be saved. Choose a new image or remove it.</p>}

      <div className="flex flex-wrap gap-3">
        {/* The file input stays in the tab order; Enter or Space opens the picker. Its label is the visible button. */}
        <input
          id={inputId} type="file" accept={PACKAGE_IMAGE_ACCEPT} disabled={off} onChange={onPick}
          aria-describedby={`${hintId} ${statusId}`} className={FILE_INPUT}
        />
        <label htmlFor={inputId} className={FILE_PICK}>
          {value ? 'Replace image' : 'Choose image'}
        </label>
        {value && (
          <button type="button" className={BTN_OUTLINE} disabled={off} onClick={remove}>
            Remove image
          </button>
        )}
      </div>

      <p id={hintId} className={NOTE}>{PACKAGE_IMAGE_HINT}</p>

      <div id={statusId} aria-live="polite">
        {status && <p className={status.error ? PROBLEM : NOTE}>{status.text}</p>}
        {uploading && <p className={NOTE}>{COVER_UPLOADING_TEXT}</p>}
      </div>
    </fieldset>
  )
}
