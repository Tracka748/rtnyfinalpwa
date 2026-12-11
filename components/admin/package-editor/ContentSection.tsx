'use client'

import type { FormState, HeldField } from '@/lib/admin-package-editor'
import { CoverImageField } from './CoverImageField'
import { TextField } from './Field'
import { CARD, H2, heldMessage } from './fields'

interface Props {
  form: FormState
  held: readonly HeldField[]
  disabled: boolean
  onChange: (patch: Partial<FormState>) => void
  /** The cover image upload route for this version. */
  coverUploadPath: string
  onCoverUploadingChange: (uploading: boolean) => void
}

export function ContentSection({ form, held, disabled, onChange, coverUploadPath, onCoverUploadingChange }: Props) {
  return (
    <section className={`${CARD} space-y-4`} aria-label="Content">
      <h2 className={H2}>Content</h2>
      <TextField
        label="Title" value={form.title} onChange={v => onChange({ title: v })} maxLength={120}
        disabled={disabled} error={heldMessage(held, 'title')}
      />
      <TextField
        label="Subtitle (optional)" value={form.subtitle} onChange={v => onChange({ subtitle: v })} maxLength={160}
        disabled={disabled} error={heldMessage(held, 'subtitle')}
      />
      <TextField
        label="Description (optional)" value={form.description} onChange={v => onChange({ description: v })} maxLength={4000}
        disabled={disabled} multiline rows={6} error={heldMessage(held, 'description')}
      />
      <TextField
        label="Price note (optional)" value={form.price_note} onChange={v => onChange({ price_note: v })} maxLength={200}
        disabled={disabled} error={heldMessage(held, 'price_note')}
        hint="A short line shown next to the price, for example “Starting at”."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Minimum guests (optional)" value={form.min_guests} onChange={v => onChange({ min_guests: v })} inputMode="numeric"
          disabled={disabled} error={heldMessage(held, 'min_guests')}
        />
        <TextField
          label="Maximum guests (optional)" value={form.max_guests} onChange={v => onChange({ max_guests: v })} inputMode="numeric"
          disabled={disabled} error={heldMessage(held, 'max_guests')}
        />
      </div>
      <CoverImageField
        value={form.cover_image_url} disabled={disabled} uploadPath={coverUploadPath}
        problem={heldMessage(held, 'cover_image_url') !== undefined}
        onChange={v => onChange({ cover_image_url: v })} onUploadingChange={onCoverUploadingChange}
      />
      <TextField
        label="Magazine link (optional)" value={form.magazine_url} onChange={v => onChange({ magazine_url: v })} inputMode="url"
        disabled={disabled} error={heldMessage(held, 'magazine_url')} placeholder="https://"
        hint="A link that starts with https://."
      />
    </section>
  )
}
