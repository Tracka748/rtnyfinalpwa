// Pure single-flight queue for the draft editor's two save paths. No React, no fetch.
// Both paths write through PUT .../draft and every write bumps the same revision, so at most one write may be
// in flight, and each write must start with the revision the previous one returned.
// The queue never asks for a write on its own: only requestSave() adds one.

export type SaveKind = 'fields' | 'components'

export interface SaveQueue {
  /** The revision the next write must send. Only this queue changes it. */
  revision: number
  running: SaveKind | null
  /** First in, first out. A kind appears at most once. */
  waiting: SaveKind[]
  /** Set by a 409: nothing starts until adoptRevision() is called with the refetched revision. */
  paused: boolean
}

/** What the caller must start now, with the revision to send. Null: nothing to start. */
export type Start = { kind: SaveKind; revision: number } | null

export type Outcome =
  | { result: 'ok'; revision: number } // the server accepted it and returned the new revision
  | { result: 'skipped' } // started, but there was nothing to send
  | { result: 'failed' } // 400, 403, 404, 500 or network: the revision is unchanged as far as we know
  | { result: 'conflict' } // 409: someone else wrote first; pause until the refetched revision is adopted

export interface Step { queue: SaveQueue; start: Start }

export const initialQueue = (revision: number): SaveQueue => ({ revision, running: null, waiting: [], paused: false })

function advance(q: SaveQueue): Step {
  if (q.running !== null || q.paused || q.waiting.length === 0) return { queue: q, start: null }
  const [kind, ...rest] = q.waiting
  return { queue: { ...q, running: kind, waiting: rest }, start: { kind, revision: q.revision } }
}

/** Ask for a write. It starts now if nothing is running, otherwise it waits its turn. Asking twice is one request. */
export function requestSave(q: SaveQueue, kind: SaveKind): Step {
  return advance(q.waiting.includes(kind) ? q : { ...q, waiting: [...q.waiting, kind] })
}

/**
 * Report how a running write ended, then start the next one. A report for a kind that is not running is ignored,
 * so a late or duplicate report can never release someone else's turn.
 */
export function finishSave(q: SaveQueue, kind: SaveKind, outcome: Outcome): Step {
  if (q.running !== kind) return { queue: q, start: null }
  const done: SaveQueue = { ...q, running: null }
  if (outcome.result === 'ok') done.revision = Math.max(q.revision, outcome.revision)
  if (outcome.result === 'conflict') done.paused = true
  return advance(done)
}

/** After a refetch (a 409 on either path, or a reload), the server's revision becomes the queue's. Unpauses. */
export function adoptRevision(q: SaveQueue, revision: number): Step {
  return advance({ ...q, revision, paused: false })
}

/** Drop a waiting request that is no longer wanted (edits undone, or a components list built on an old base). Never touches a running write. */
export const cancelSave = (q: SaveQueue, kind: SaveKind): SaveQueue => ({ ...q, waiting: q.waiting.filter(k => k !== kind) })

/** Nothing running, nothing waiting, not paused: Submit, Withdraw and the review buttons may act. */
export const isIdle = (q: SaveQueue): boolean => q.running === null && q.waiting.length === 0 && !q.paused

export const isPending = (q: SaveQueue, kind: SaveKind): boolean => q.running === kind || q.waiting.includes(kind)
