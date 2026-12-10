'use client'

import { useRef, useState } from 'react'
import type { Issue } from '@/lib/admin-package-components'
import type { LiveVersionInfo, ReviewKind } from '@/lib/admin-package-review'
import { BTN_OUTLINE, BTN_PRIMARY, CARD, H2, HINT } from './fields'
import { ReadinessList } from './ReadinessList'
import { ReviewSheet, type ReviewResult } from './ReviewSheet'

interface Props {
  /** Reads the package again and says which version is live. Called when the Approve sheet opens. */
  loadLive: () => Promise<{ ok: true; number: number | null } | { ok: false }>
  /** Sends the review. Shown only for a version in review (the page decides). */
  onReview: (kind: ReviewKind, note: string) => Promise<ReviewResult>
  /** findIssues for this version's list as loaded: what the server would refuse at approve time. Display only. */
  readiness: Issue[]
}

// Approve and Request changes. Both go through a confirm sheet: nothing is sent from these buttons directly.
// The readiness list above them is information only: it never enables or disables a button.
export function ReviewActions({ loadLive, onReview, readiness }: Props) {
  const [open, setOpen] = useState<ReviewKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState<LiveVersionInfo>({ state: 'loading' })
  const openCount = useRef(0)

  function openSheet(kind: ReviewKind) {
    const mine = ++openCount.current
    setOpen(kind)
    if (kind !== 'approve') return
    // Refetch the package so "It replaces version N" is current. A failure falls back to wording that is always true.
    setLive({ state: 'loading' })
    loadLive()
      .then(r => { if (mine === openCount.current) setLive(r.ok ? { state: 'known', number: r.number } : { state: 'unknown' }) })
      .catch(() => { if (mine === openCount.current) setLive({ state: 'unknown' }) })
  }

  async function submit(kind: ReviewKind, note: string): Promise<ReviewResult> {
    setBusy(true)
    const result = await onReview(kind, note)
    setBusy(false)
    if (result.ok || result.close) setOpen(null)
    return result
  }

  return (
    <section className={`${CARD} space-y-4`} aria-label="Admin review">
      <h2 className={H2}>Admin review</h2>
      <p className={HINT}>
        Approving publishes this version right away. Sending it back returns it to be edited, with your note.
      </p>
      <ReadinessList items={readiness} stage="approve" />
      <p className={HINT}>
        This check uses the package items as this page last loaded them. The server checks again when you approve.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => openSheet('approve')}>Approve</button>
        <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => openSheet('request_changes')}>Request changes</button>
      </div>

      <ReviewSheet kind={open} live={live} busy={busy} onClose={() => setOpen(null)} onSubmit={submit} />
    </section>
  )
}
