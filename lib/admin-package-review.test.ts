import { describe, expect, it } from 'vitest'
import {
  LIVE_LOADING, LIVE_NONE, LIVE_UNKNOWN, REVIEW_GENERIC, REVIEW_NOTE_MAX, REVIEW_STALE,
  buildReviewBody, canSubmitReview, checkReviewNote, isReviewable, reviewCopy, reviewError, reviewPath, shouldCloseReview,
} from './admin-package-review'

describe('isReviewable and reviewPath', () => {
  it('only a version in review can be reviewed', () => {
    expect(isReviewable('in_review')).toBe(true)
    for (const s of ['draft', 'needs_changes', 'approved', 'superseded', '']) expect(isReviewable(s)).toBe(false)
  })
  it('maps each kind to its route segment', () => {
    expect(reviewPath('approve')).toBe('approve')
    expect(reviewPath('request_changes')).toBe('request-changes')
  })
})

describe('checkReviewNote', () => {
  it('trims, and is optional for approve', () => {
    expect(checkReviewNote('  ok  ', false)).toEqual({ value: 'ok', count: 2, error: null })
    expect(checkReviewNote('   ', false)).toEqual({ value: null, count: 0, error: null })
  })
  it('is required for request-changes', () => {
    const r = checkReviewNote('   ', true)
    expect(r.value).toBeNull()
    expect(r.error).toContain('required')
    expect(checkReviewNote('Fix the price', true).error).toBeNull()
  })
  it('allows exactly the maximum and rejects one more', () => {
    expect(REVIEW_NOTE_MAX).toBe(2000)
    expect(checkReviewNote('x'.repeat(2000), true).error).toBeNull()
    const over = checkReviewNote('x'.repeat(2001), false)
    expect(over.error).toContain('2000')
    expect(over.count).toBe(2001)
  })
})

describe('buildReviewBody', () => {
  it('approve: the note is left out when empty and sent trimmed when given', () => {
    expect(buildReviewBody('approve', 4, '')).toEqual({ ok: true, body: { expected_revision: 4 } })
    expect(buildReviewBody('approve', 4, '  Looks good ')).toEqual({ ok: true, body: { expected_revision: 4, note: 'Looks good' } })
  })
  it('request-changes: always has a note, and refuses an empty one', () => {
    expect(buildReviewBody('request_changes', 7, ' Add a deposit ')).toEqual({ ok: true, body: { expected_revision: 7, note: 'Add a deposit' } })
    const bad = buildReviewBody('request_changes', 7, '  ')
    expect(bad.ok).toBe(false)
  })
  it('refuses a note over the limit for both kinds', () => {
    expect(buildReviewBody('approve', 1, 'x'.repeat(2001)).ok).toBe(false)
    expect(buildReviewBody('request_changes', 1, 'x'.repeat(2001)).ok).toBe(false)
  })
  it('refuses a revision the server would reject', () => {
    expect(buildReviewBody('approve', 0, '').ok).toBe(false)
    expect(buildReviewBody('request_changes', 1.5, 'note').ok).toBe(false)
  })
  it('the body only ever has expected_revision and note', () => {
    for (const kind of ['approve', 'request_changes'] as const) {
      const r = buildReviewBody(kind, 3, 'n')
      expect(r.ok && Object.keys(r.body).sort()).toEqual(['expected_revision', 'note'])
    }
  })
})

describe('reviewCopy', () => {
  it('approve says it publishes now and keeps existing snapshots', () => {
    const c = reviewCopy('approve', { state: 'known', number: 3 })
    expect(c.title).toBe('Approve and publish this version?')
    expect(c.lines.join(' ')).toContain('publishes it right away')
    expect(c.lines.join(' ')).toContain('keep the snapshot they were made with')
    expect(c.noteTag).toBe('optional')
    expect(c.submitLabel).toBe('Approve and publish')
  })
  it('names the version it replaces, the first-version case, the loading text and the fallback', () => {
    expect(reviewCopy('approve', { state: 'known', number: 3 }).lines).toContain('It replaces version 3.')
    expect(reviewCopy('approve', { state: 'known', number: null }).lines).toContain(LIVE_NONE)
    expect(reviewCopy('approve', { state: 'loading' }).lines).toContain(LIVE_LOADING)
    expect(reviewCopy('approve', { state: 'unknown' }).lines).toContain('It replaces the current live version, if there is one.')
    expect(LIVE_UNKNOWN).toBe('It replaces the current live version, if there is one.')
  })
  it('request-changes requires a note and does not mention the live version', () => {
    const c = reviewCopy('request_changes', { state: 'loading' })
    expect(c.noteTag).toBe('required')
    expect(c.lines.join(' ')).not.toMatch(/replaces|live version/i)
    expect(c.lines.join(' ')).toContain('stays off the live page')
  })
})

describe('reviewError and shouldCloseReview', () => {
  it('uses fixed text for each status', () => {
    expect(reviewError(409, { error: 'PGSECRET' })).toBe(REVIEW_STALE)
    expect(reviewError(403, null)).toBe('Only admins can review a version.')
    expect(reviewError(401, null)).toBe('Only admins can review a version.')
    expect(reviewError(404, null)).toBe('This version no longer exists.')
    expect(reviewError(null, null)).toBe('Network error. Try again.')
  })
  it('shows a short server message on 400 only', () => {
    expect(reviewError(400, { error: 'package is not active' })).toBe('package is not active')
    expect(reviewError(400, { error: 'a package version needs at least one component' })).toBe('a package version needs at least one component')
    expect(reviewError(400, { error: 'x'.repeat(201) })).toBe(REVIEW_GENERIC)
    expect(reviewError(400, null)).toBe(REVIEW_GENERIC)
    expect(reviewError(500, { error: 'PGSECRET' })).toBe(REVIEW_GENERIC)
    expect(reviewError(502, { error: 'PGSECRET' })).not.toContain('PGSECRET')
  })
  it('closes the sheet only for 409 and 404', () => {
    expect(shouldCloseReview(409)).toBe(true)
    expect(shouldCloseReview(404)).toBe(true)
    for (const s of [400, 401, 403, 500, null]) expect(shouldCloseReview(s)).toBe(false)
  })
})

describe('canSubmitReview', () => {
  const known = { state: 'known', number: 2 } as const
  it('request-changes needs a note; approve does not', () => {
    expect(canSubmitReview('request_changes', '', false, known)).toBe(false)
    expect(canSubmitReview('request_changes', 'Fix it', false, known)).toBe(true)
    expect(canSubmitReview('approve', '', false, known)).toBe(true)
  })
  it('is off while busy, over the limit, or (approve only) still checking the live version', () => {
    expect(canSubmitReview('approve', '', true, known)).toBe(false)
    expect(canSubmitReview('approve', 'x'.repeat(2001), false, known)).toBe(false)
    expect(canSubmitReview('approve', '', false, { state: 'loading' })).toBe(false)
    expect(canSubmitReview('approve', '', false, { state: 'unknown' })).toBe(true)
    expect(canSubmitReview('request_changes', 'Fix it', false, { state: 'loading' })).toBe(true)
  })
})
