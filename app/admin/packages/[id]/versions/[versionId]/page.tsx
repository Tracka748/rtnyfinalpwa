'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import {
  AUTOSAVE_MS, canSubmit, formFromVersion, initialEditorState, mergeConflict, pickField, planFromState,
  saveError, saveIndicatorText, saveReducer, shouldAutosave,
  type EditorEvent, type EditorState, type FieldKey, type FormState, type PricingForm,
} from '@/lib/admin-package-editor'
import { NETWORK_ERROR } from '@/lib/admin-package-ui'
import { ComponentsSummary } from '@/components/admin/package-editor/ComponentsSummary'
import { ConflictPanel } from '@/components/admin/package-editor/ConflictPanel'
import { ContentSection } from '@/components/admin/package-editor/ContentSection'
import { EditorHeader } from '@/components/admin/package-editor/EditorHeader'
import { PricingSection } from '@/components/admin/package-editor/PricingSection'
import { ReviewNote } from '@/components/admin/package-editor/ReviewNote'
import { RoutingSection } from '@/components/admin/package-editor/RoutingSection'
import { SaveStatus } from '@/components/admin/package-editor/SaveStatus'
import { ReviewActions } from '@/components/admin/package-editor/ReviewActions'
import type { ReviewResult } from '@/components/admin/package-editor/ReviewSheet'
import { UnsavedNotice } from '@/components/admin/package-editor/UnsavedNotice'
import { WorkflowActions } from '@/components/admin/package-editor/WorkflowActions'
import {
  liveVersionInfo, parsePackageHead, parseRouting, parseVersionDoc, unsavedFields,
  type PackageHead, type RoutingData, type VersionDoc,
} from '@/components/admin/package-editor/doc'
import { buildReviewBody, isReviewable, reviewError, reviewPath, shouldCloseReview, type ReviewKind } from '@/lib/admin-package-review'
import { BTN_OUTLINE, CARD, ERR, heldMessage } from '@/components/admin/package-editor/fields'
import { BODY } from '@/components/admin/requests/ui'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const LOAD_FAILED = 'This draft could not be loaded.'

async function fetchDoc(pkgId: string, versionId: string): Promise<VersionDoc | { error: string }> {
  try {
    const res = await fetch(`/api/v1/admin/packages/${pkgId}/versions/${versionId}`, { cache: 'no-store' })
    if (res.status === 404) return { error: 'This draft was not found.' }
    if (!res.ok) return { error: LOAD_FAILED }
    return parseVersionDoc(await res.json().catch(() => null)) ?? { error: LOAD_FAILED }
  } catch {
    return { error: NETWORK_ERROR }
  }
}

async function fetchRouting(pkgId: string): Promise<RoutingData | null> {
  try {
    const res = await fetch(`/api/v1/admin/packages/${pkgId}/routing`, { cache: 'no-store' })
    return res.ok ? parseRouting(await res.json().catch(() => null)) : null
  } catch {
    return null
  }
}

async function fetchHead(pkgId: string): Promise<PackageHead | null> {
  try {
    const res = await fetch(`/api/v1/admin/packages/${pkgId}`, { cache: 'no-store' })
    return res.ok ? parsePackageHead(await res.json().catch(() => null)) : null
  } catch {
    return null
  }
}

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; doc: VersionDoc; head: PackageHead | null; routing: RoutingData | null }

export default function PackageEditorPage() {
  const params = useParams<{ id: string; versionId: string }>()
  const pkgId = encodeURIComponent(params.id)
  const versionId = encodeURIComponent(params.versionId)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setLoad({ kind: 'loading' })
    ;(async () => {
      const [doc, head, routing] = await Promise.all([fetchDoc(pkgId, versionId), fetchHead(pkgId), fetchRouting(pkgId)])
      if (!alive) return
      setLoad('error' in doc ? { kind: 'error', message: doc.error } : { kind: 'ready', doc, head, routing })
    })()
    return () => { alive = false }
  }, [pkgId, versionId, tick])

  if (load.kind === 'loading') {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading draft">
        {[0, 1, 2].map(i => <div key={i} className="h-32 animate-pulse rounded-xl bg-white/5" />)}
      </div>
    )
  }
  if (load.kind === 'error') {
    return (
      <div className={`${CARD} space-y-3`}>
        <p className={`${BODY} text-white`}>{load.message}</p>
        <button type="button" className={BTN_OUTLINE} onClick={() => setTick(t => t + 1)}>Try again</button>
      </div>
    )
  }
  return <Editor pkgId={pkgId} versionId={versionId} initialDoc={load.doc} initialHead={load.head} initialRouting={load.routing} />
}

interface EditorProps {
  pkgId: string
  versionId: string
  initialDoc: VersionDoc
  initialHead: PackageHead | null
  initialRouting: RoutingData | null
}

type ConflictView = { merged: FormState; theirs: FormState; clashes: FieldKey[] }

function Editor({ pkgId, versionId, initialDoc, initialHead, initialRouting }: EditorProps) {
  const [doc, setDoc] = useState(initialDoc)
  const [head, setHead] = useState(initialHead)
  const [routing, setRouting] = useState(initialRouting)
  const [s, setS] = useState<EditorState>(() =>
    initialEditorState(formFromVersion(initialDoc.version), initialDoc.head.revision))
  // The reducer state lives in a ref as well, so a save always reads the latest state and the plan it sends
  // is exactly the one the reducer records as in flight.
  const sRef = useRef(s)
  const send = useCallback((e: EditorEvent) => {
    sRef.current = saveReducer(sRef.current, e)
    setS(sRef.current)
  }, [])

  const [conflict, setConflict] = useState<ConflictView | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<'submit' | 'withdraw' | null>(null)
  const [actionMsg, setActionMsg] = useState<{ text: string; error: boolean } | null>(null)

  const editable = doc.editable
  const base = `/api/v1/admin/packages/${pkgId}/versions/${versionId}`

  // Replaces everything (form, base, revision) with the server's version. Only used when nothing is unsaved.
  const applyFresh = useCallback((fresh: VersionDoc) => {
    setDoc(fresh)
    const theirs = formFromVersion(fresh.version)
    send({ type: 'conflict', theirs: { form: theirs, revision: fresh.head.revision } })
    send({ type: 'resolve', merged: theirs })
  }, [send])

  // 409: someone else saved first. Refetch, merge, and never drop what was typed.
  const handleConflict = useCallback(async () => {
    const fresh = await fetchDoc(pkgId, versionId)
    if ('error' in fresh) {
      send({ type: 'saveFail', message: 'Could not check for changes made elsewhere. Try again.' })
      return
    }
    setDoc(fresh)
    const cur = sRef.current
    const theirsForm = formFromVersion(fresh.version)
    const m = mergeConflict(cur.base, cur.form, theirsForm)
    send({ type: 'conflict', theirs: { form: theirsForm, revision: fresh.head.revision } })

    if (!fresh.editable) {
      // Submitted or approved elsewhere. Keep the typed text on screen (UnsavedNotice) and go read-only.
      send({ type: 'resolve', merged: m.merged })
      setConflict(null)
      setNotice('This draft can no longer be edited. It was submitted or approved somewhere else.')
    } else if (m.clashes.length === 0) {
      send({ type: 'resolve', merged: m.merged })
      setConflict(null)
      setNotice('Updated with changes made elsewhere. Your edits were kept.')
    } else {
      setConflict({ merged: m.merged, theirs: theirsForm, clashes: m.clashes })
      setNotice(null)
    }
  }, [pkgId, versionId, send])

  const save = useCallback(async () => {
    const cur = sRef.current
    if (cur.status === 'saving' || cur.status === 'conflict') return
    const plan = planFromState(cur)
    if (plan.kind !== 'send') return
    send({ type: 'saveStart' })
    try {
      const res = await fetch(`${base}/draft`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(plan.body) })
      const json: unknown = await res.json().catch(() => null)
      const data = (json as { data?: { revision?: unknown } } | null)?.data
      if (res.ok && typeof data?.revision === 'number') send({ type: 'saveOk', revision: data.revision })
      else if (res.status === 409) await handleConflict()
      else send({ type: 'saveFail', message: saveError(res.status, json) })
    } catch {
      send({ type: 'saveFail', message: saveError(null, null) })
    }
  }, [base, send, handleConflict])

  const saveRef = useRef(save)
  saveRef.current = save

  // Autosave once a valid change has been quiet for a moment. Never while saving, in conflict, or read-only.
  useEffect(() => {
    if (s.status !== 'dirty' || !editable) return
    const wait = Math.max(0, AUTOSAVE_MS - (Date.now() - s.lastEditAt))
    const t = setTimeout(() => {
      if (shouldAutosave(sRef.current, Date.now())) void saveRef.current()
    }, wait)
    return () => clearTimeout(t)
  }, [s.status, s.lastEditAt, editable])

  // Warn before leaving with text that is not saved.
  useEffect(() => {
    const unsaved = s.status === 'dirty' || s.status === 'saving' || s.status === 'error' || s.status === 'conflict' || s.held.length > 0
    if (!unsaved) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [s.status, s.held.length])

  const edit = (form: FormState) => send({ type: 'edit', form, now: Date.now() })
  const onContent = (patch: Partial<FormState>) => edit({ ...sRef.current.form, ...patch })
  const onPricing = (pricing: PricingForm) => edit({ ...sRef.current.form, pricing })

  // ---- conflict choices ----
  function finishConflict(next: ConflictView) {
    if (next.clashes.length > 0) { setConflict(next); return }
    send({ type: 'resolve', merged: next.merged })
    setConflict(null)
    setNotice('Conflicts resolved. Your choices were kept and will save automatically.')
  }
  const keepMine = (k: FieldKey) => conflict && finishConflict({ ...conflict, clashes: conflict.clashes.filter(c => c !== k) })
  const useTheirs = (k: FieldKey) =>
    conflict && finishConflict({ ...conflict, merged: pickField(conflict.merged, conflict.theirs, k), clashes: conflict.clashes.filter(c => c !== k) })

  // ---- submit / withdraw (they do not bump the revision; refetch so status, editable and the note are fresh) ----
  async function transition(kind: 'submit' | 'withdraw') {
    const cur = sRef.current
    if (busy || (kind === 'submit' && !canSubmit(cur).ok)) return
    setBusy(kind)
    setActionMsg(null)
    try {
      const res = await fetch(`${base}/${kind}`, {
        method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ expected_revision: cur.revision }),
      })
      const json: unknown = await res.json().catch(() => null)
      const fresh = await fetchDoc(pkgId, versionId)
      if (!('error' in fresh)) applyFresh(fresh)
      if (res.ok) {
        setActionMsg(
          'error' in fresh
            ? { text: 'Done, but the page could not refresh. Reload it to see the new status.', error: true }
            : { text: kind === 'submit' ? 'Submitted for review.' : 'Withdrawn. You can edit this draft again.', error: false }
        )
      } else {
        setActionMsg({ text: saveError(res.status, json), error: true })
      }
    } catch {
      setActionMsg({ text: NETWORK_ERROR, error: true })
    }
    setBusy(null)
  }

  // ---- admin review (Approve and Request changes). Only reachable through the confirm sheet. ----
  const [reviewMsg, setReviewMsg] = useState<{ text: string; error: boolean } | null>(null)

  // Reads the package again when the Approve sheet opens, so "It replaces version N" is current.
  async function loadLive(): Promise<{ ok: true; number: number | null } | { ok: false }> {
    const fresh = await fetchHead(pkgId)
    if (!fresh) return { ok: false }
    setHead(fresh)
    return liveVersionInfo(fresh)
  }

  async function review(kind: ReviewKind, note: string): Promise<ReviewResult> {
    const built = buildReviewBody(kind, doc.head.revision, note)
    if (!built.ok) return { ok: false, message: built.error, close: false }
    const path = reviewPath(kind)
    setReviewMsg(null)
    try {
      const res = await fetch(`${base}/${path}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(built.body) })
      const json: unknown = await res.json().catch(() => null)
      if (res.ok || shouldCloseReview(res.status)) {
        // Either it worked, or the version is not what this page showed: refetch so status, editable, note and history are fresh.
        const fresh = await fetchDoc(pkgId, versionId)
        if (!('error' in fresh)) applyFresh(fresh)
        if (res.ok) {
          setReviewMsg({
            text: 'error' in fresh
              ? 'Done, but the page could not refresh. Reload it to see the new status.'
              : kind === 'approve' ? 'Approved and published.' : 'Sent back for changes.',
            error: 'error' in fresh,
          })
          return { ok: true }
        }
        const message = reviewError(res.status, json)
        setReviewMsg({ text: message, error: true })
        return { ok: false, message, close: true }
      }
      return { ok: false, message: reviewError(res.status, json), close: false }
    } catch {
      return { ok: false, message: reviewError(null, null), close: false }
    }
  }

  async function saveRouting(patch: { category_id?: string | null; curator_id?: string | null }): Promise<string | null> {
    try {
      const res = await fetch(`/api/v1/admin/packages/${pkgId}/routing`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(patch) })
      if (!res.ok) return saveError(res.status, await res.json().catch(() => null))
      const fresh = await fetchRouting(pkgId)
      if (fresh) setRouting(fresh)
      return null
    } catch {
      return NETWORK_ERROR
    }
  }

  const status = doc.head.status
  const locked = !editable || s.status === 'conflict'
  const canSaveNow = editable && (s.status === 'dirty' || s.status === 'error') && planFromState(s).kind === 'send'
  const submit = canSubmit(s)
  const pricingError = heldMessage(s.held, 'pricing_terms')
  const lostText = !editable ? unsavedFields(s.base, s.form) : []

  return (
    <div className="space-y-6">
      <EditorHeader
        pkgKey={head?.key ?? ''} occasion={head?.occasion ?? ''} themeName={head?.theme_name ?? null}
        versionNumber={doc.head.version_number} status={status}
      />

      <div aria-live="polite">{notice && <p className={`${BODY} break-words text-[#59FFA0]`}>{notice}</p>}</div>

      {!editable && (
        <p className={`${BODY} max-w-prose text-white`}>
          {status === 'in_review'
            ? 'This version is in review, so it is read only. Withdraw it from review to keep editing.'
            : 'This version cannot be edited.'}
        </p>
      )}

      {editable && (
        <SaveStatus
          text={saveIndicatorText(s)} failed={s.status === 'error'} canSaveNow={canSaveNow} showSave={editable}
          onSaveNow={() => void save()}
        />
      )}

      {conflict && (
        <ConflictPanel
          clashes={conflict.clashes} mine={conflict.merged} theirs={conflict.theirs}
          onKeepMine={keepMine} onUseTheirs={useTheirs}
        />
      )}

      <UnsavedNotice items={lostText} />

      <ContentSection form={s.form} held={s.held} disabled={locked} onChange={onContent} />
      <PricingSection pricing={s.form.pricing} error={pricingError} disabled={locked} onChange={onPricing} />

      <ComponentsSummary components={doc.components} />

      {routing ? (
        <RoutingSection routing={routing} onSave={saveRouting} />
      ) : (
        <section className={`${CARD} space-y-2`} aria-label="Request routing">
          <p className={ERR}>Request routing could not be loaded. Reload the page to try again.</p>
        </section>
      )}

      <WorkflowActions
        status={status} editable={editable} canSubmit={submit} busy={busy} message={actionMsg}
        onSubmit={() => void transition('submit')} onWithdraw={() => void transition('withdraw')}
      />

      <div aria-live="polite">
        {reviewMsg && <p className={reviewMsg.error ? ERR : `${BODY} break-words text-[#59FFA0]`}>{reviewMsg.text}</p>}
      </div>

      {isReviewable(status) && <ReviewActions loadLive={loadLive} onReview={review} />}

      <ReviewNote status={status} reviewNote={doc.head.review_note} events={doc.events} />
    </div>
  )
}
