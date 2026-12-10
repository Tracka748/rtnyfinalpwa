'use client'

import type { Issue } from '@/lib/admin-package-components'
import { BODY } from '@/components/admin/requests/ui'
import { BTN_OUTLINE, BTN_PRIMARY, CARD, ERR, H2, HINT } from './fields'
import { ReadinessList } from './ReadinessList'

interface Props {
  status: string
  editable: boolean
  canSubmit: { ok: boolean; reason: string | null }
  busy: 'submit' | 'withdraw' | null
  message: { text: string; error: boolean } | null
  /** findIssues for the list being edited: what still blocks Submit and Approve, shown above Submit. */
  readiness: Issue[]
  onSubmit: () => void
  onWithdraw: () => void
}

export function WorkflowActions({ status, editable, canSubmit, busy, message, readiness, onSubmit, onWithdraw }: Props) {
  return (
    <section className={`${CARD} space-y-4`} aria-label="Review">
      <h2 className={H2}>Review</h2>

      {editable && (
        <div className="space-y-2">
          <ReadinessList items={readiness} stage="submit" />
          <p className={HINT}>
            Submit sends this draft to be reviewed. It does not go live until an admin approves it.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button" className={BTN_PRIMARY} disabled={!canSubmit.ok || busy !== null} onClick={onSubmit}
              aria-describedby={canSubmit.reason ? 'submit-reason' : undefined}
            >
              {busy === 'submit' ? 'Submitting…' : 'Submit for review'}
            </button>
            {!canSubmit.ok && canSubmit.reason && (
              <p id="submit-reason" className={`${BODY} break-words text-yellow-300`}>{canSubmit.reason}</p>
            )}
          </div>
        </div>
      )}

      {status === 'in_review' && (
        <div className="space-y-2">
          <p className={HINT}>
            This version is in review. An admin can approve it or send it back in the Admin review section below.
            You can also withdraw it to keep editing.
          </p>
          <button type="button" className={BTN_OUTLINE} disabled={busy !== null} onClick={onWithdraw}>
            {busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw from review'}
          </button>
        </div>
      )}

      {!editable && status !== 'in_review' && (
        <p className={`${BODY} text-[#7DD8E8]`}>This version cannot be edited.</p>
      )}

      <div aria-live="polite">
        {message && <p className={message.error ? ERR : `${BODY} break-words text-[#59FFA0]`}>{message.text}</p>}
      </div>
    </section>
  )
}
