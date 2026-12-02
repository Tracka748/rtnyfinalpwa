// Pure helpers for Approve and Request changes on the draft editor. No React, no fetch.

import { PKG_LIMITS, validateApprove, validateRequestChanges } from '@/lib/package-validation'
import { NETWORK_ERROR } from '@/lib/admin-package-ui'

export const REVIEW_NOTE_MAX = PKG_LIMITS.note // 2000
export type ReviewKind = 'approve' | 'request_changes'

/** Only a version that is in review can be approved or sent back. */
export const isReviewable = (status: string): boolean => status === 'in_review'

export const reviewPath = (kind: ReviewKind): 'approve' | 'request-changes' =>
  kind === 'approve' ? 'approve' : 'request-changes'

export interface NoteCheck { value: string | null; count: number; error: string | null }

/** Trimmed length is what the server counts. Required for request-changes, optional for approve. */
export function checkReviewNote(raw: string, required: boolean): NoteCheck {
  const value = raw.trim()
  const count = value.length
  if (count > REVIEW_NOTE_MAX) {
    return { value: null, count, error: `The note can be at most ${REVIEW_NOTE_MAX} characters.` }
  }
  if (required && count === 0) {
    return { value: null, count, error: 'Say what needs to change. A note is required.' }
  }
  return { value: count > 0 ? value : null, count, error: null }
}

export type ReviewBody = { expected_revision: number; note?: string }

/** The request body, checked with the server's own validators. Approve leaves the note out when it is empty. */
export function buildReviewBody(
  kind: ReviewKind, revision: number, rawNote: string
): { ok: true; body: ReviewBody } | { ok: false; error: string } {
  const c = checkReviewNote(rawNote, kind === 'request_changes')
  if (c.error) return { ok: false, error: c.error }
  const body: ReviewBody = c.value ? { expected_revision: revision, note: c.value } : { expected_revision: revision }
  const v = kind === 'approve' ? validateApprove(body) : validateRequestChanges(body)
  return v.ok ? { ok: true, body } : { ok: false, error: v.error }
}

/** What the Approve sheet knows about the live version: still checking, could not check, or the answer. */
export type LiveVersionInfo =
  | { state: 'loading' }
  | { state: 'unknown' }
  | { state: 'known'; number: number | null }

export interface ReviewCopy {
  title: string
  lines: string[]
  noteLabel: string
  noteTag: 'optional' | 'required'
  submitLabel: string
}

export const LIVE_LOADING = 'Checking which version is live…'
export const LIVE_UNKNOWN = 'It replaces the current live version, if there is one.'
export const LIVE_NONE = 'This will be the first live version.'

function replacesLine(live: LiveVersionInfo): string {
  if (live.state === 'loading') return LIVE_LOADING
  if (live.state === 'unknown') return LIVE_UNKNOWN
  return live.number !== null ? `It replaces version ${live.number}.` : LIVE_NONE
}

/** What the confirm sheet says. `live` only matters for approve. */
export function reviewCopy(kind: ReviewKind, live: LiveVersionInfo): ReviewCopy {
  if (kind === 'approve') {
    return {
      title: 'Approve and publish this version?',
      lines: [
        'Approving publishes it right away. Customers will see this version on the live page.',
        replacesLine(live),
        'Reservations and requests already made keep the snapshot they were made with.',
      ],
      noteLabel: 'Note for the history',
      noteTag: 'optional',
      submitLabel: 'Approve and publish',
    }
  }
  return {
    title: 'Send back for changes?',
    lines: [
      'The draft goes back to be edited. It stays off the live page.',
      'The note is shown to whoever edits it next.',
    ],
    noteLabel: 'What needs to change',
    noteTag: 'required',
    submitLabel: 'Send back',
  }
}

export const REVIEW_STALE =
  'This version changed since you loaded it. The page was refreshed. Check it and try again.'
export const REVIEW_GENERIC = 'Something went wrong. Try again.'

/** Fixed text, except a short server message on 400 (for example "package is not active"). */
export function reviewError(status: number | null, body: unknown): string {
  if (status === null) return NETWORK_ERROR
  if (status === 409) return REVIEW_STALE
  if (status === 401 || status === 403) return 'Only admins can review a version.'
  if (status === 404) return 'This version no longer exists.'
  if (status === 400) {
    const raw = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined
    const msg = typeof raw === 'string' ? raw.trim() : ''
    return msg && msg.length <= 200 ? msg : REVIEW_GENERIC
  }
  return REVIEW_GENERIC
}

/** 409 and 404 mean the version is not what the page showed: close the sheet and refresh. Other errors stay in the sheet. */
export const shouldCloseReview = (status: number | null): boolean => status === 409 || status === 404

/** The sheet can submit when the note is valid, nothing is running, and (for approve) the live version has been checked. */
export function canSubmitReview(kind: ReviewKind, note: string, busy: boolean, live: LiveVersionInfo): boolean {
  if (busy) return false
  if (kind === 'approve' && live.state === 'loading') return false
  return checkReviewNote(note, kind === 'request_changes').error === null
}
