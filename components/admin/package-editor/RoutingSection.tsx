'use client'

import { useId, useState } from 'react'
import { BODY, SECONDARY } from '@/components/admin/requests/ui'
import { BTN_PRIMARY, CARD, ERR, FIELD, H2, HINT, LABEL } from './fields'
import type { RoutingData } from './doc'

interface Props {
  routing: RoutingData
  /** Resolves to an error message, or null when saved. */
  onSave: (patch: { category_id?: string | null; curator_id?: string | null }) => Promise<string | null>
}

// Who is told about requests for this package. Saved on its own: it belongs to the package, not to this version.
export function RoutingSection({ routing, onSave }: Props) {
  const ids = { cat: useId(), cur: useId() }
  const [category, setCategory] = useState(routing.category_id ?? '')
  const [curator, setCurator] = useState(routing.curator_id ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  const cc = routing.current_category
  const cu = routing.current_curator
  const changed = category !== (routing.category_id ?? '') || curator !== (routing.curator_id ?? '')

  // What is saved, in the words the selects use, so the admin can tell it apart from what is chosen.
  const savedCategory = routing.category_id === null
    ? null
    : cc
      ? (cc.active ? cc.label : `${cc.label} (not active)`)
      : routing.categories.find(c => c.id === routing.category_id)?.label ?? 'a category that is no longer listed'
  const savedCurator = routing.curator_id === null
    ? null
    : cu
      ? (cu.eligible ? cu.name : `${cu.name} (no longer eligible)`)
      : routing.coordinators.find(c => c.id === routing.curator_id)?.name ?? 'a person who is no longer listed'
  const categoryPending = category !== (routing.category_id ?? '')
  const curatorPending = curator !== (routing.curator_id ?? '')
  const describe = (base: string, pending: boolean) => (pending ? `${base}-saved ${base}-pending` : `${base}-saved`)

  async function save() {
    if (busy || !changed) return
    const patch: { category_id?: string | null; curator_id?: string | null } = {}
    if (category !== (routing.category_id ?? '')) patch.category_id = category || null
    if (curator !== (routing.curator_id ?? '')) patch.curator_id = curator || null
    setBusy(true)
    setMessage(null)
    const error = await onSave(patch)
    setMessage(error ? { text: error, error: true } : { text: 'Routing saved.', error: false })
    setBusy(false)
  }

  return (
    <section className={`${CARD} space-y-4`} aria-label="Request routing">
      <h2 className={H2}>Request routing</h2>
      <p className={`${SECONDARY} max-w-prose break-words text-[#7DD8E8]`}>
        Who is told when someone sends a request for this package. Admins are always told. If a curator is set and can
        manage requests, they are told too. Otherwise the coordinators for the category are told.
      </p>

      <div className="space-y-2">
        <label htmlFor={ids.cat} className={LABEL}>Category</label>
        <select
          id={ids.cat} value={category} onChange={e => setCategory(e.target.value)}
          aria-describedby={describe(ids.cat, categoryPending)} className={FIELD}
        >
          <option value="">Not set</option>
          {routing.categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          {cc && !cc.active && <option value={cc.id}>{cc.label} (not active)</option>}
        </select>
        <p id={`${ids.cat}-saved`} className={HINT}>Saved: {savedCategory ?? 'not set'}</p>
        {categoryPending && (
          <p id={`${ids.cat}-pending`} className={`${SECONDARY} break-words text-yellow-300`}>Not saved yet. Press Save routing.</p>
        )}
        {cc && !cc.active && (
          <p className={`${SECONDARY} break-words text-yellow-300`}>
            The current category “{cc.label}” is not active. Choose another one, or clear it.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor={ids.cur} className={LABEL}>Curator</label>
        <select
          id={ids.cur} value={curator} onChange={e => setCurator(e.target.value)}
          aria-describedby={describe(ids.cur, curatorPending)} className={FIELD}
        >
          <option value="">Not set</option>
          {routing.coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          {cu && !cu.eligible && <option value={cu.id}>{cu.name} (no longer eligible)</option>}
        </select>
        <p id={`${ids.cur}-saved`} className={HINT}>Saved: {savedCurator ?? 'not set'}</p>
        {curatorPending && (
          <p id={`${ids.cur}-pending`} className={`${SECONDARY} break-words text-yellow-300`}>Not saved yet. Press Save routing.</p>
        )}
        {cu && !cu.eligible && (
          <p className={`${SECONDARY} break-words text-yellow-300`}>
            {cu.name} can no longer manage requests, so they are not told. Choose another curator, or clear it.
          </p>
        )}
        <p className={HINT}>Only people who can manage requests are listed.</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button type="button" className={BTN_PRIMARY} disabled={busy || !changed} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save routing'}
        </button>
        <div aria-live="polite" className="min-w-0">
          {message && <p className={message.error ? ERR : `${BODY} break-words text-[#59FFA0]`}>{message.text}</p>}
        </div>
      </div>
    </section>
  )
}
