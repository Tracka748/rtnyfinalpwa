'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import {
  AUTOSAVE_MS, canSubmit, formFromVersion, initialEditorState, mergeConflict, pickField, planFromState,
  saveError, saveIndicatorText, saveReducer, shouldAutosave,
  type EditorEvent, type EditorState, type FieldKey, type FormState, type PricingForm,
} from '@/lib/admin-package-editor'
import { NETWORK_ERROR } from '@/lib/admin-package-ui'
import { ComponentsConflictPanel } from '@/components/admin/package-editor/ComponentsConflictPanel'
import { ComponentsEditor } from '@/components/admin/package-editor/ComponentsEditor'
import { ComponentsSummary } from '@/components/admin/package-editor/ComponentsSummary'
import { ConflictPanel } from '@/components/admin/package-editor/ConflictPanel'
import { ContentSection } from '@/components/admin/package-editor/ContentSection'
import { COVER_UPLOADING_TEXT } from '@/components/admin/package-editor/CoverImageField'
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
import {
  adoptRevision, cancelSave, finishSave, initialQueue, isIdle, isPending, requestSave,
  type Outcome, type SaveKind, type SaveQueue, type Start, type Step,
} from '@/lib/admin-package-save-queue'
import {
  buildComponentsBody, componentsAfterRefetch, componentsAsText, componentsError, componentsFromResponse, findIssues,
  rebaseMine, sameComponents, takeTheirs, type ComponentForm, type RefetchAction,
} from '@/lib/admin-package-components'
import { BTN_OUTLINE, CARD, ERR, heldMessage } from '@/components/admin/package-editor/fields'
import { BODY } from '@/components/admin/requests/ui'

const JSON_HEADERS = { 'Content-Type': 'application/json' }
// The two kinds of write the save queue orders. Named once so no request-looking literal appears in the page.
const FIELDS_KIND: SaveKind = 'fields'
const COMPONENTS_KIND: SaveKind = 'components'
const WAITING_TEXT = 'Waiting for the other save…'
const LOAD_FAILED = 'This draft could not be loaded.'
const RELOAD_FAILED = 'Saved, but the list could not be reloaded. Reload it to keep editing.'
// The UnsavedNotice key for the unsaved list when the draft stops being editable.
const LIST_NOTICE_KEY = 'what-is-included'

/**
 * Why Submit must wait for the list, or null. Unsaved, waiting, conflicted or not-yet-reloaded lists block it,
 * and so does anything findIssues says blocks submit (no components, a component without options or default).
 */
function listSubmitBlock(
  list: readonly ComponentForm[], base: readonly ComponentForm[],
  state: { conflictOpen: boolean; needsReload: boolean; pending: boolean },
): string | null {
  if (state.conflictOpen) return 'Resolve the conflict in What is included first.'
  if (state.needsReload) return 'Reload the list in What is included first.'
  if (state.pending || !sameComponents(list, base)) return 'Save What is included first.'
  if (findIssues(list).some(i => i.blocks === 'submit')) return 'Fix the items listed above first.'
  return null
}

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
  const [recheck, setRecheck] = useState(false)

  // While a cover image uploads, Save, autosave and Submit for review wait. The upload itself never saves: it puts
  // the new image in the cover field, and the normal draft save stores it like any other field.
  const [coverUploading, setCoverUploadingState] = useState(false)
  const coverUploadingRef = useRef(false)
  const setCoverUploading = useCallback((next: boolean) => {
    coverUploadingRef.current = next
    setCoverUploadingState(next)
  }, [])

  const editable = doc.editable
  const base = `/api/v1/admin/packages/${pkgId}/versions/${versionId}`

  // ---- the save queue: one write at a time, each starting with the revision the previous write returned ----
  // Like sRef, the queue lives in a ref (read and changed synchronously) and in state (to re-render).
  const qRef = useRef<SaveQueue>(initialQueue(initialDoc.head.revision))
  const [queue, setQueue] = useState<SaveQueue>(qRef.current)
  const runStartRef = useRef<(start: NonNullable<Start>) => void>(() => {})
  const applyStep = useCallback((step: Step) => {
    qRef.current = step.queue
    setQueue(step.queue)
    if (step.start) runStartRef.current(step.start)
  }, [])
  const report = useCallback((kind: SaveKind, outcome: Outcome) => applyStep(finishSave(qRef.current, kind, outcome)), [applyStep])

  // ---- components (What is included). The working list, its base (the list as last loaded), an open conflict,
  // a status line and a needs-reload flag. Each lives in a ref (read synchronously by the save) and in state. ----
  const [initialList] = useState(() => componentsFromResponse(initialDoc.rawComponents))
  const compBaseRef = useRef<ComponentForm[]>(initialList)
  const compCurrentRef = useRef<ComponentForm[]>(initialList)
  const compConflictRef = useRef<{ theirs: ComponentForm[] } | null>(null)
  const compNeedsReloadRef = useRef(false)
  const confirmEmptyRef = useRef(false)
  // One automatic retry after a 409 that changed nothing, per press of Save components. Set by saveComponents,
  // spent by handleConflict, and reset by every finished outcome (ok, failed, skipped).
  const compRetryRef = useRef(false)
  const [compBase, setCompBase] = useState<ComponentForm[]>(initialList)
  const [compList, setCompList] = useState<ComponentForm[]>(initialList)
  const [compConflict, setCompConflictState] = useState<{ theirs: ComponentForm[] } | null>(null)
  const [compNeedsReload, setCompNeedsReloadState] = useState(false)
  const [compStatus, setCompStatus] = useState<{ text: string; error: boolean } | null>(null)
  const [reloading, setReloading] = useState(false)

  const setLists = useCallback((list: ComponentForm[], listBase: ComponentForm[]) => {
    compCurrentRef.current = list
    compBaseRef.current = listBase
    setCompList(list)
    setCompBase(listBase)
  }, [])
  const setCompConflict = useCallback((c: { theirs: ComponentForm[] } | null) => {
    compConflictRef.current = c
    setCompConflictState(c)
  }, [])
  const setCompNeedsReload = useCallback((v: boolean) => {
    compNeedsReloadRef.current = v
    setCompNeedsReloadState(v)
  }, [])

  // After any refetch: compare the server's list with the base. A list built on an old base is never sent:
  // a waiting components write is cancelled unless the server's list is exactly the base.
  const syncComponents = useCallback((fresh: VersionDoc): RefetchAction => {
    const server = componentsFromResponse(fresh.rawComponents)
    const action = componentsAfterRefetch(compBaseRef.current, compCurrentRef.current, server)
    if (action === 'unchanged') return action
    const q = cancelSave(qRef.current, COMPONENTS_KIND)
    qRef.current = q
    setQueue(q)
    // No longer editable: keep the unsaved list on screen (UnsavedNotice) instead of replacing it or asking.
    if (!fresh.editable) return action
    if (action === 'replace') {
      setLists(server, server)
      setCompConflict(null)
      setCompStatus({ text: 'What is included was updated with changes made elsewhere.', error: false })
    } else {
      setCompConflict({ theirs: server }) // the conflict panel opens, Use theirs first
      setCompStatus(null)
    }
    return action
  }, [setLists, setCompConflict])

  // Replaces everything (form, base, revision) with the server's version. Only used when nothing is unsaved.
  const applyFresh = useCallback((fresh: VersionDoc) => {
    setDoc(fresh)
    const theirs = formFromVersion(fresh.version)
    send({ type: 'conflict', theirs: { form: theirs, revision: fresh.head.revision } })
    send({ type: 'resolve', merged: theirs })
    syncComponents(fresh)
    applyStep(adoptRevision(qRef.current, fresh.head.revision))
  }, [send, syncComponents, applyStep])

  // 409 on either path: the queue is already paused (finishSave with 'conflict'). Refetch once, merge the fields,
  // check the components against their base, then adopt the server's revision, which unpauses the queue.
  // source is the path whose write was refused; it is not given by Check again.
  const handleConflict = useCallback(async (source?: SaveKind) => {
    setRecheck(false)
    const fresh = await fetchDoc(pkgId, versionId)
    if ('error' in fresh) {
      if (sRef.current.status === 'saving') send({ type: 'saveFail', message: 'Could not check for changes made elsewhere. Try again.' })
      setRecheck(true) // the queue stays paused until a check succeeds
      return
    }
    setDoc(fresh)
    const cur = sRef.current
    // Whether the text had unsaved edits before this refetch. A components-only 409 usually finds none.
    const hadEdits = unsavedFields(cur.base, cur.form).length > 0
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
      // Only say edits were kept when there were edits. A clean form just takes theirs, silently.
      setNotice(hadEdits ? 'Updated with changes made elsewhere. Your edits were kept.' : null)
    } else {
      setConflict({ merged: m.merged, theirs: theirsForm, clashes: m.clashes })
      setNotice(null)
    }
    const compAction = syncComponents(fresh)
    applyStep(adoptRevision(qRef.current, fresh.head.revision))
    if (source === COMPONENTS_KIND) {
      // Our components write was refused, but the server's list is exactly the base it was built on (only the
      // revision moved): ask once more, so it is rebuilt from the current list with the adopted revision.
      // At most one retry per press of Save components: the retry spends it, so a second 409 does not loop.
      const mayRetry = compRetryRef.current
      compRetryRef.current = false
      if (compAction === 'unchanged' && fresh.editable) {
        if (mayRetry) {
          applyStep(requestSave(qRef.current, COMPONENTS_KIND))
        } else {
          setCompStatus({ text: 'The list could not be saved because the draft keeps changing. Try again.', error: true })
        }
      }
    }
  }, [pkgId, versionId, send, syncComponents, applyStep])

  // The fields write. It runs only when the queue starts it, with the queue's revision, and builds its plan
  // only now, from the form as it is at this moment (edits made while it waited are included).
  const runFieldsSave = useCallback(async (revision: number) => {
    if (sRef.current.revision !== revision) send({ type: 'adoptRevision', revision })
    const cur = sRef.current
    const plan = planFromState(cur)
    if (plan.kind !== 'send' || cur.status === 'saving' || cur.status === 'conflict') {
      report(FIELDS_KIND, { result: 'skipped' })
      return
    }
    send({ type: 'saveStart' })
    try {
      const res = await fetch(`${base}/draft`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(plan.body) })
      const json: unknown = await res.json().catch(() => null)
      const data = (json as { data?: { revision?: unknown } } | null)?.data
      if (res.ok && typeof data?.revision === 'number') {
        send({ type: 'saveOk', revision: data.revision })
        report(FIELDS_KIND, { result: 'ok', revision: data.revision })
      } else if (res.status === 409) {
        report(FIELDS_KIND, { result: 'conflict' })
        await handleConflict()
      } else {
        send({ type: 'saveFail', message: saveError(res.status, json) })
        report(FIELDS_KIND, { result: 'failed' })
      }
    } catch {
      send({ type: 'saveFail', message: saveError(null, null) })
      report(FIELDS_KIND, { result: 'failed' })
    }
  }, [base, send, report, handleConflict])

  // The server's list after a successful components save or a Reload list: it becomes both the list and its base,
  // and the doc is refreshed. Never a revision: the caller decides that (and Reload list never adopts one).
  const takeServerList = useCallback((fresh: VersionDoc) => {
    setDoc(fresh)
    const server = componentsFromResponse(fresh.rawComponents)
    setLists(server, server)
    setCompConflict(null)
  }, [setLists, setCompConflict])

  // The components write. It runs only when the queue starts it, with the queue's revision, and builds its body
  // only now, from the list as it is at this moment. The editor is locked from the request until this ends, so the
  // list sent is the list on screen when the answer comes back.
  const runComponentsSave = useCallback(async (revision: number, confirmEmpty: boolean) => {
    const list = compCurrentRef.current
    if (compConflictRef.current || compNeedsReloadRef.current || sameComponents(list, compBaseRef.current)) {
      compRetryRef.current = false
      report(COMPONENTS_KIND, { result: 'skipped' })
      return
    }
    const compBuilt = buildComponentsBody(list, revision, { confirmEmpty })
    if (!compBuilt.ok) {
      setCompStatus({ text: compBuilt.error, error: true })
      compRetryRef.current = false
      report(COMPONENTS_KIND, { result: 'skipped' })
      return
    }
    setCompStatus(null)
    try {
      const res = await fetch(`${base}/draft`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(compBuilt.body) })
      const json: unknown = await res.json().catch(() => null)
      const data = (json as { data?: { revision?: unknown } } | null)?.data
      if (res.ok && typeof data?.revision === 'number') {
        // The revision our own write returned. Not the reload's: a write by someone else after ours must still
        // give the next fields save a 409, so their text is merged instead of overwritten.
        const savedRevision = data.revision
        confirmEmptyRef.current = false
        // The queue's turn is held through the reload, so no other write starts before the list is replaced.
        const fresh = await fetchDoc(pkgId, versionId)
        if ('error' in fresh) {
          setCompNeedsReload(true)
          setCompStatus({ text: RELOAD_FAILED, error: true })
        } else {
          takeServerList(fresh)
          setCompStatus({ text: 'What is included was saved.', error: false })
        }
        send({ type: 'adoptRevision', revision: savedRevision })
        compRetryRef.current = false
        report(COMPONENTS_KIND, { result: 'ok', revision: savedRevision })
      } else if (res.status === 409) {
        report(COMPONENTS_KIND, { result: 'conflict' })
        await handleConflict(COMPONENTS_KIND)
      } else {
        setCompStatus({ text: componentsError(res.status, json), error: true })
        compRetryRef.current = false
        report(COMPONENTS_KIND, { result: 'failed' })
      }
    } catch {
      setCompStatus({ text: componentsError(null, null), error: true })
      compRetryRef.current = false
      report(COMPONENTS_KIND, { result: 'failed' })
    }
  }, [base, pkgId, versionId, send, report, handleConflict, takeServerList, setCompNeedsReload])

  // What the queue started, with the revision to send.
  runStartRef.current = (start: NonNullable<Start>) => {
    if (start.kind === FIELDS_KIND) void runFieldsSave(start.revision)
    else void runComponentsSave(start.revision, confirmEmptyRef.current)
  }

  // Save components: asks the queue for a components write. Only with changes, no conflict and nothing to reload.
  const saveComponents = useCallback((confirmEmpty: boolean) => {
    if (!editable || compConflictRef.current || compNeedsReloadRef.current) return
    if (isPending(qRef.current, COMPONENTS_KIND) || sameComponents(compCurrentRef.current, compBaseRef.current)) return
    confirmEmptyRef.current = confirmEmpty
    compRetryRef.current = true // this press may be retried once after a 409 that changed nothing
    setCompStatus(null)
    applyStep(requestSave(qRef.current, COMPONENTS_KIND))
  }, [editable, applyStep])

  // Edits from the editor. It never calls this while locked; this checks again.
  const editComponents = useCallback((next: ComponentForm[]) => {
    if (compConflictRef.current || compNeedsReloadRef.current || isPending(qRef.current, COMPONENTS_KIND)) return
    confirmEmptyRef.current = false
    compCurrentRef.current = next
    setCompList(next)
    setCompStatus(null)
  }, [])

  // Conflict choices. Neither saves: Use theirs adopts the server's list, Keep mine rebases yours onto it, and
  // the admin then presses Save components (which shows what will replace theirs).
  const chooseTheirList = () => {
    const c = compConflictRef.current
    if (!c) return
    const theirs = takeTheirs(c.theirs)
    setLists(theirs, theirs)
    setCompConflict(null)
    setCompStatus({ text: 'Their list is shown. Your unsaved changes were discarded.', error: false })
  }
  const chooseMyList = () => {
    const c = compConflictRef.current
    if (!c) return
    setLists(rebaseMine(compCurrentRef.current, c.theirs), c.theirs)
    setCompConflict(null)
    setCompStatus({ text: 'Your list is kept but not saved. Press Save package items to replace theirs.', error: false })
  }

  // Reload list, after a save whose reload failed. It replaces only the list, its base and the doc. It never
  // adopts a revision: the reloaded one was not returned by our own write.
  async function reloadList() {
    if (reloading) return
    setReloading(true)
    const fresh = await fetchDoc(pkgId, versionId)
    setReloading(false)
    if ('error' in fresh) {
      setCompStatus({ text: 'The list could not be reloaded. Try again.', error: true })
      return
    }
    takeServerList(fresh)
    setCompNeedsReload(false)
    setCompStatus({ text: 'List reloaded.', error: false })
  }

  // Asks the queue for a fields write. Only while there are unsaved, valid edits: status dirty, or error (Save now
  // retrying a failed save). Never while saving or in conflict, and only when the plan has something to send.
  // The reducer keeps its status until the queue starts the write.
  const save = useCallback(() => {
    const cur = sRef.current
    if (coverUploadingRef.current) return // a cover image is still uploading
    if (!editable || (cur.status !== 'dirty' && cur.status !== 'error') || planFromState(cur).kind !== 'send') return
    applyStep(requestSave(qRef.current, FIELDS_KIND))
  }, [editable, applyStep])

  const saveRef = useRef(save)
  saveRef.current = save

  // Autosave once a valid change has been quiet for a moment. Never while saving, in conflict, read-only, or while a
  // cover image uploads (it is scheduled again when the upload ends).
  useEffect(() => {
    if (s.status !== 'dirty' || !editable || coverUploading) return
    const wait = Math.max(0, AUTOSAVE_MS - (Date.now() - s.lastEditAt))
    const t = setTimeout(() => {
      if (shouldAutosave(sRef.current, Date.now())) void saveRef.current()
    }, wait)
    return () => clearTimeout(t)
  }, [s.status, s.lastEditAt, editable, coverUploading])

  // Warn before leaving with text or a list that is not saved.
  const compPending = isPending(queue, COMPONENTS_KIND)
  const compChanged = !sameComponents(compList, compBase)
  useEffect(() => {
    const unsavedText = s.status === 'dirty' || s.status === 'saving' || s.status === 'error' || s.status === 'conflict' || s.held.length > 0
    const unsavedList = compChanged || compPending || compConflict !== null || compNeedsReload
    if (!unsavedText && !unsavedList && !coverUploading) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [s.status, s.held.length, compChanged, compPending, compConflict, compNeedsReload, coverUploading])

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
    const listBlock = () => listSubmitBlock(compCurrentRef.current, compBaseRef.current, {
      conflictOpen: compConflictRef.current !== null, needsReload: compNeedsReloadRef.current,
      pending: isPending(qRef.current, COMPONENTS_KIND),
    })
    if (kind === 'submit' && coverUploadingRef.current) return // a cover image is still uploading
    if (busy || !isIdle(qRef.current) || (kind === 'submit' && (!canSubmit(cur).ok || listBlock() !== null))) return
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
    if (!isIdle(qRef.current)) return { ok: false, message: 'A save is still running. Try again in a moment.', close: false }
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
  // While in review: what the server would refuse at approve time, from the version's list as last loaded.
  // Display only; the server checks again when Approve is pressed.
  const reviewIssues = useMemo(
    () => (isReviewable(status) ? findIssues(componentsFromResponse(doc.rawComponents)) : []),
    [status, doc.rawComponents],
  )
  const locked = !editable || s.status === 'conflict'
  const fieldsWaiting = s.status === 'dirty' && isPending(queue, FIELDS_KIND) && queue.running !== FIELDS_KIND
  const canSaveNow = editable && (s.status === 'dirty' || s.status === 'error') && !isPending(queue, FIELDS_KIND) && planFromState(s).kind === 'send'
  const queueIdle = isIdle(queue)

  // What is included: locked while its save waits or runs, while a conflict is open, or until the list is reloaded.
  const compRunning = queue.running === COMPONENTS_KIND
  const compLocked = compPending || compConflict !== null || compNeedsReload
  const compLockedReason = compNeedsReload
    ? RELOAD_FAILED
    : compConflict !== null
      ? 'Choose Use theirs or Keep mine above to edit the list again.'
      : compRunning
        ? 'Saving the list. You can edit it again when the save is done.'
        : compPending
          ? 'The list will save after the other save finishes. You can edit it again then.'
          : null
  const compStatusLine = compPending && !compRunning ? { text: WAITING_TEXT, error: false } : compStatus
  const compIssues = useMemo(() => findIssues(compList), [compList])

  // Submit needs the text saved (canSubmit), an idle queue, and the list saved and ready.
  const submitCheck = canSubmit(s)
  const listBlockReason = listSubmitBlock(compList, compBase, {
    conflictOpen: compConflict !== null, needsReload: compNeedsReload, pending: compPending,
  })
  const submit = !submitCheck.ok
    ? submitCheck
    : !queueIdle
      ? { ok: false, reason: 'A save is still running. Try again in a moment.' }
      : listBlockReason !== null
        ? { ok: false, reason: listBlockReason }
        : submitCheck
  // A cover image upload blocks Save and Submit for review until it ends, with the reason shown.
  const submitGate = coverUploading ? { ok: false, reason: COVER_UPLOADING_TEXT } : submit
  const saveNowGate = canSaveNow && !coverUploading
  const pricingError = heldMessage(s.held, 'pricing_terms')
  // Unsaved when the draft stopped being editable: the text, and the list if it differs from the last saved one.
  const lostText = !editable
    ? [
        ...unsavedFields(s.base, s.form),
        ...(compChanged ? [{ key: LIST_NOTICE_KEY, label: 'What is included', text: componentsAsText(compList) }] : []),
      ]
    : []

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
          text={coverUploading ? COVER_UPLOADING_TEXT : fieldsWaiting ? WAITING_TEXT : saveIndicatorText(s)}
          failed={s.status === 'error'} canSaveNow={saveNowGate} showSave={editable}
          onSaveNow={() => void save()}
        />
      )}

      {recheck && (
        <div className={`${CARD} space-y-3`}>
          <p className={ERR}>Could not check for changes made elsewhere. Saving is paused until the check works.</p>
          <button type="button" className={BTN_OUTLINE} onClick={() => void handleConflict()}>Check again</button>
        </div>
      )}

      {conflict && (
        <ConflictPanel
          clashes={conflict.clashes} mine={conflict.merged} theirs={conflict.theirs}
          onKeepMine={keepMine} onUseTheirs={useTheirs}
        />
      )}

      <UnsavedNotice items={lostText} />

      <ContentSection
        form={s.form} held={s.held} disabled={locked} onChange={onContent}
        coverUploadPath={`${base}/cover-image`} onCoverUploadingChange={setCoverUploading}
      />
      <PricingSection pricing={s.form.pricing} error={pricingError} disabled={locked} onChange={onPricing} />

      {editable && compConflict && (
        <ComponentsConflictPanel list={compList} theirs={compConflict.theirs} onUseTheirs={chooseTheirList} onKeepMine={chooseMyList} />
      )}

      {editable && compNeedsReload && (
        <div className={`${CARD} space-y-3`}>
          <p className={ERR}>{RELOAD_FAILED}</p>
          <button type="button" className={BTN_OUTLINE} disabled={reloading} onClick={() => void reloadList()}>
            {reloading ? 'Reloading…' : 'Reload list'}
          </button>
        </div>
      )}

      {editable ? (
        <ComponentsEditor
          list={compList} base={compBase} locked={compLocked} lockedReason={compLockedReason} saving={compRunning}
          status={compStatusLine} onChange={editComponents} onSave={saveComponents}
        />
      ) : (
        <ComponentsSummary components={doc.components} />
      )}

      {routing ? (
        <RoutingSection routing={routing} onSave={saveRouting} />
      ) : (
        <section className={`${CARD} space-y-2`} aria-label="Request routing">
          <p className={ERR}>Request routing could not be loaded. Reload the page to try again.</p>
        </section>
      )}

      <WorkflowActions
        status={status} editable={editable} canSubmit={submitGate} busy={busy} message={actionMsg} readiness={compIssues}
        onSubmit={() => void transition('submit')} onWithdraw={() => void transition('withdraw')}
      />

      <div aria-live="polite">
        {reviewMsg && <p className={reviewMsg.error ? ERR : `${BODY} break-words text-[#59FFA0]`}>{reviewMsg.text}</p>}
      </div>

      {isReviewable(status) && <ReviewActions loadLive={loadLive} onReview={review} readiness={reviewIssues} />}

      <ReviewNote status={status} reviewNote={doc.head.review_note} events={doc.events} />
    </div>
  )
}
