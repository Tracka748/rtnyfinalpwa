'use client'

import { useId, useState } from 'react'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SheetDialogContent } from '@/components/custom/packages/SheetDialogContent'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import {
  REVIEW_NOTE_MAX, canSubmitReview, checkReviewNote, reviewCopy,
  type LiveVersionInfo, type ReviewKind,
} from '@/lib/admin-package-review'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { AREA, BTN_OUTLINE, BTN_PRIMARY, ERR, LABEL } from './fields'

export type ReviewResult = { ok: true } | { ok: false; message: string; close: boolean }

interface Props {
  /** The action being confirmed; null closes the sheet. */
  kind: ReviewKind | null
  live: LiveVersionInfo
  busy: boolean
  onClose: () => void
  /** Sends the review. The sheet stays open on a failure that is not a stale version. */
  onSubmit: (kind: ReviewKind, note: string) => Promise<ReviewResult>
}

export function ReviewSheet(props: Props) {
  // Remount per action so the note resets between Approve and Request changes but survives a failed submit.
  return (
    <Dialog open={props.kind !== null} onOpenChange={o => { if (!o && !props.busy) props.onClose() }}>
      {props.kind && <SheetBody key={props.kind} {...props} kind={props.kind} />}
    </Dialog>
  )
}

function SheetBody({ kind, live, busy, onClose, onSubmit }: Props & { kind: ReviewKind }) {
  const noteId = useId()
  const countId = `${noteId}-count`
  const [note, setNote] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const kb = useKeyboardInset(true)

  const copy = reviewCopy(kind, live)
  const required = copy.noteTag === 'required'
  const check = checkReviewNote(note, required)
  const canSubmit = canSubmitReview(kind, note, busy, live)
  // An empty required note is shown as a hint (the tag says "required"); only a too-long note is an error.
  const overLimit = check.count > REVIEW_NOTE_MAX

  async function submit() {
    if (!canSubmit) return
    setMessage(null)
    const result = await onSubmit(kind, note)
    if (!result.ok && !result.close) setMessage(result.message)
  }

  return (
    <SheetDialogContent
      style={kb ? { bottom: kb.bottom, maxHeight: kb.maxHeight } : undefined}
      onInteractOutside={e => { if (busy) e.preventDefault() }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-2 pt-5">
        <div className="pr-12">
          <DialogTitle className="font-header text-xl font-bold text-white">{copy.title}</DialogTitle>
          <DialogDescription asChild>
            <div className={`mt-2 space-y-1 ${BODY} text-[#7DD8E8]`} aria-live="polite">
              {copy.lines.map(l => <p key={l} className="break-words">{l}</p>)}
            </div>
          </DialogDescription>
        </div>

        <div className="space-y-2">
          <label htmlFor={noteId} className={LABEL}>
            {copy.noteLabel} <span className="font-normal text-white/70">({copy.noteTag})</span>
          </label>
          <textarea
            id={noteId} value={note} onChange={e => { setNote(e.target.value); setMessage(null) }}
            disabled={busy} rows={5} aria-invalid={overLimit ? true : undefined} aria-describedby={countId}
            className={AREA}
          />
          <p id={countId} className={`text-right ${SECONDARY} ${overLimit ? 'text-red-300' : 'text-[#7DD8E8]'}`}>
            {check.count}/{REVIEW_NOTE_MAX}
          </p>
          {overLimit && check.error && <p className={ERR}>{check.error}</p>}
        </div>

        <div aria-live="polite">
          {message && <p role="alert" className={`rounded-lg border border-red-500/30 bg-red-500/10 p-3 ${BODY} break-words text-red-300`}>{message}</p>}
        </div>
      </div>

      <div className={`flex shrink-0 flex-col gap-2 border-t ${CARD_BORDER} bg-[#1a1819] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:flex-row`}>
        <button type="button" className={`${BTN_OUTLINE} sm:flex-1`} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className={`${BTN_PRIMARY} sm:flex-1`} disabled={!canSubmit} aria-busy={busy} onClick={() => void submit()}>
          {busy ? 'Working…' : copy.submitLabel}
        </button>
      </div>
    </SheetDialogContent>
  )
}
