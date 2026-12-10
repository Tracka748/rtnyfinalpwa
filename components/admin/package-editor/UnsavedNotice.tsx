'use client'

import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'

interface Props {
  /** A field key, or the page's key for the unsaved list. */
  items: { key: string; label: string; text: string }[]
}

// Shown when a draft stopped being editable while there was unsaved text or an unsaved list. The text stays here,
// selectable, so it can be copied.
export function UnsavedNotice({ items }: Props) {
  if (items.length === 0) return null
  return (
    <section className="space-y-3 rounded-xl border border-yellow-300/60 bg-[#1a1a1a] p-4 sm:p-6" aria-label="Unsaved text">
      <h2 className="text-xl font-semibold text-yellow-300">Your unsaved text</h2>
      <p className={`${BODY} max-w-prose text-white`}>
        This draft can no longer be edited, so these changes were not saved. Copy anything you want to keep.
      </p>
      <ul className="space-y-3">
        {items.map(i => (
          <li key={i.key} className={`rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
            <p className={`${SECONDARY} text-[#7DD8E8]`}>{i.label}</p>
            <p className={`select-text whitespace-pre-wrap break-words ${BODY} text-white`}>{i.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
