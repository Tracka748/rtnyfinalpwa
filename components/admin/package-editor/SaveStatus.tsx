'use client'

import { BODY } from '@/components/admin/requests/ui'
import { BTN_PRIMARY, ERR } from './fields'

interface Props {
  text: string
  failed: boolean
  canSaveNow: boolean
  showSave: boolean
  onSaveNow: () => void
}

// The save indicator is a polite live region, so a screen reader hears "Saving…" and "All changes saved".
export function SaveStatus({ text, failed, canSaveNow, showSave, onSaveNow }: Props) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div aria-live="polite" className="min-w-0">
        {text && <p className={failed ? ERR : `${BODY} break-words text-[#7DD8E8]`}>{text}</p>}
      </div>
      {showSave && (
        <button type="button" className={BTN_PRIMARY} disabled={!canSaveNow} onClick={onSaveNow}>
          Save now
        </button>
      )}
    </div>
  )
}
