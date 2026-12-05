import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  adoptRevision, cancelSave, finishSave, initialQueue, isIdle, isPending, requestSave,
  type Outcome, type SaveKind, type SaveQueue, type Step,
} from './admin-package-save-queue'
import { componentsAfterRefetch, componentsFromResponse, updateComponent } from './admin-package-components'

/** Checks the invariants after every step: one write at most, no start while busy, no duplicates waiting. */
function check(step: Step): Step {
  const q = step.queue
  expect(q.waiting.length).toBe(new Set(q.waiting).size)
  if (q.running !== null) expect(q.waiting).not.toContain(undefined)
  if (step.start) {
    expect(q.running).toBe(step.start.kind)
    expect(step.start.revision).toBe(q.revision)
  }
  return step
}

describe('single flight', () => {
  it('starts at once when nothing runs, otherwise waits', () => {
    const a = check(requestSave(initialQueue(3), 'fields'))
    expect(a.start).toEqual({ kind: 'fields', revision: 3 })
    const b = check(requestSave(a.queue, 'components'))
    expect(b.start).toBeNull()
    expect(b.queue).toMatchObject({ running: 'fields', waiting: ['components'] })
  })

  it('never has two writes in flight, whatever the order of requests and finishes', () => {
    const kinds: SaveKind[] = ['fields', 'components']
    const outcomes: Outcome[] = [{ result: 'ok', revision: 0 }, { result: 'failed' }, { result: 'skipped' }]
    let q: SaveQueue = initialQueue(1)
    let rev = 1
    let started = 0
    // A fixed pseudo-random script, so the test is repeatable.
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
    for (let i = 0; i < 500; i++) {
      let step: Step
      if (q.running && rnd(2) === 0) {
        const o = outcomes[rnd(outcomes.length)]
        step = finishSave(q, q.running, o.result === 'ok' ? { result: 'ok', revision: ++rev } : o)
      } else {
        step = requestSave(q, kinds[rnd(2)])
      }
      check(step)
      if (step.start) {
        started++
        expect(step.start.revision).toBe(rev) // always the latest revision the server returned
      }
      q = step.queue
    }
    expect(started).toBeGreaterThan(50)
  })

  it('asking twice is one request; waiting writes start first in, first out', () => {
    let s = requestSave(initialQueue(1), 'fields')
    s = requestSave(s.queue, 'components')
    s = requestSave(s.queue, 'components')
    expect(s.queue.waiting).toEqual(['components'])
    s = requestSave(s.queue, 'fields') // a follow-up for the kind that is running
    expect(s.queue.waiting).toEqual(['components', 'fields'])
    const next = check(finishSave(s.queue, 'fields', { result: 'ok', revision: 2 }))
    expect(next.start).toEqual({ kind: 'components', revision: 2 })
    expect(next.queue.waiting).toEqual(['fields'])
  })
})

describe('revision hand-off', () => {
  it('the second write always uses the revision returned by the first, in both orders', () => {
    for (const [first, second] of [['fields', 'components'], ['components', 'fields']] as const) {
      let s = requestSave(initialQueue(5), first)
      s = requestSave(s.queue, second)
      const next = finishSave(s.queue, first, { result: 'ok', revision: 6 })
      expect(next.start).toEqual({ kind: second, revision: 6 })
    }
  })

  it('never moves the revision backwards on a stale ok', () => {
    const s = requestSave(initialQueue(9), 'fields')
    expect(finishSave(s.queue, 'fields', { result: 'ok', revision: 4 }).queue.revision).toBe(9)
  })
})

describe('never stuck', () => {
  it('a failed or skipped write releases its turn; the waiting one starts with the unchanged revision', () => {
    for (const outcome of [{ result: 'failed' }, { result: 'skipped' }] as const) {
      let s = requestSave(initialQueue(4), 'fields')
      s = requestSave(s.queue, 'components')
      const next = check(finishSave(s.queue, 'fields', outcome))
      expect(next.start).toEqual({ kind: 'components', revision: 4 })
    }
  })

  it('a conflict pauses until the refetched revision is adopted, then the waiting write starts with it', () => {
    let s = requestSave(initialQueue(4), 'fields')
    s = requestSave(s.queue, 'components')
    s = finishSave(s.queue, 'fields', { result: 'conflict' })
    expect(s.start).toBeNull()
    expect(s.queue.paused).toBe(true)
    expect(requestSave(s.queue, 'fields').start).toBeNull() // still paused
    const after = check(adoptRevision(s.queue, 7))
    expect(after.start).toEqual({ kind: 'components', revision: 7 })
  })

  it('is idle again after every kind of ending when nothing waits', () => {
    for (const outcome of [{ result: 'ok', revision: 2 }, { result: 'failed' }, { result: 'skipped' }] as const) {
      const s = finishSave(requestSave(initialQueue(1), 'components').queue, 'components', outcome)
      expect(isIdle(s.queue)).toBe(true)
    }
    const paused = finishSave(requestSave(initialQueue(1), 'fields').queue, 'fields', { result: 'conflict' })
    expect(isIdle(paused.queue)).toBe(false)
    expect(isIdle(adoptRevision(paused.queue, 2).queue)).toBe(true)
  })

  it('ignores a report for a kind that is not running, so it cannot release another turn', () => {
    let s = requestSave(initialQueue(1), 'fields')
    s = requestSave(s.queue, 'components')
    const stale = finishSave(s.queue, 'components', { result: 'ok', revision: 9 })
    expect(stale.start).toBeNull()
    expect(stale.queue).toEqual(s.queue)
  })
})

describe('cancelSave, isPending and the queue never asking by itself', () => {
  it('cancels a waiting request and never a running one', () => {
    let s = requestSave(initialQueue(1), 'fields')
    s = requestSave(s.queue, 'components')
    expect(isPending(s.queue, 'components')).toBe(true)
    const q = cancelSave(s.queue, 'components')
    expect(q.waiting).toEqual([])
    expect(isPending(q, 'components')).toBe(false)
    expect(cancelSave(q, 'fields').running).toBe('fields')
  })

  it('finishing a fields write never adds a components write on its own', () => {
    for (const outcome of [{ result: 'ok', revision: 2 }, { result: 'failed' }, { result: 'skipped' }, { result: 'conflict' }] as const) {
      const s = finishSave(requestSave(initialQueue(1), 'fields').queue, 'fields', outcome)
      expect(s.start).toBeNull()
      expect(isPending(s.queue, 'components')).toBe(false)
      expect(isPending(adoptRevision(s.queue, 3).queue, 'components')).toBe(false)
    }
  })

  it('the module only adds a write in requestSave', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/admin-package-save-queue.ts'), 'utf8')
    expect(src.match(/\[\.\.\.q\.waiting, kind\]/g)).toHaveLength(1)
  })
})

describe('a 409 and the components base', () => {
  const raw = [{ id: 'c1', slot_label: 'Cake', requirement: 'required', quantity: 1, notes: null, options: [] }]
  const base = componentsFromResponse(raw)

  // The page's rule after any 409: compare the server list with the base, and cancel a waiting components save if it changed.
  function after409(q: SaveQueue, server: ReturnType<typeof componentsFromResponse>, current = base, revision = 8): Step & { action: string } {
    const action = componentsAfterRefetch(base, current, server)
    const queue = action === 'unchanged' ? q : cancelSave(q, 'components')
    return { ...adoptRevision(queue, revision), action }
  }

  it('a waiting components save is cancelled when the server list changed', () => {
    let s = requestSave(initialQueue(4), 'fields')
    s = requestSave(s.queue, 'components')
    s = finishSave(s.queue, 'fields', { result: 'conflict' })
    const edited = updateComponent(base, 'c1', { quantity: '2' })
    const serverChanged = componentsFromResponse([...raw, { id: 'c2', slot_label: 'Music', requirement: 'required', quantity: 1, options: [] }])
    const r = after409(s.queue, serverChanged, edited)
    expect(r.action).toBe('conflict')
    expect(r.start).toBeNull()
    expect(isPending(r.queue, 'components')).toBe(false)
  })

  it('a waiting components save proceeds, with the adopted revision, when the server list is identical', () => {
    let s = requestSave(initialQueue(4), 'fields')
    s = requestSave(s.queue, 'components')
    s = finishSave(s.queue, 'fields', { result: 'conflict' })
    const r = after409(s.queue, componentsFromResponse(raw), updateComponent(base, 'c1', { quantity: '2' }))
    expect(r.action).toBe('unchanged')
    expect(r.start).toEqual({ kind: 'components', revision: 8 })
  })

  it('a changed server list with nothing unsaved here is replaced quietly, and nothing is sent', () => {
    const s = finishSave(requestSave(initialQueue(4), 'fields').queue, 'fields', { result: 'conflict' })
    const r = after409(s.queue, componentsFromResponse([{ ...raw[0], slot_label: 'Cakes' }]))
    expect(r.action).toBe('replace')
    expect(r.start).toBeNull()
  })
})
