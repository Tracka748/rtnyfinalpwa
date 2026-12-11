// vitest here is node-only with no JSX transform, so the editor page and its components are checked by scanning
// source, and the pure helpers in doc.ts are tested directly.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { formFromVersion } from '@/lib/admin-package-editor'
import {
  EDITOR_EXPLAINER, actionLabel, fieldText, liveVersionInfo, parsePackageHead, parseRouting, parseVersionDoc, statusLabel,
  unsavedFields,
} from './doc'

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
const DIR = 'components/admin/package-editor'
const PAGE = 'app/admin/packages/[id]/versions/[versionId]/page.tsx'

const componentFiles = fs.readdirSync(path.join(root, DIR)).filter(f => f.endsWith('.tsx')).map(f => `${DIR}/${f}`)
const codeFiles = [PAGE, ...componentFiles, `${DIR}/doc.ts`, `${DIR}/fields.ts`, 'lib/admin-package-editor.ts', 'lib/admin-package-review.ts']
const page = read(PAGE)
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('components travel only in the components save', () => {
  it('the page sends exactly two PUTs, both to the draft route: the fields plan and the components body', () => {
    expect(page).toContain("const plan = planFromState(cur)")
    expect(page).toContain('JSON.stringify(plan.body)')
    expect(page.match(/method: 'PUT'/g)).toHaveLength(2)
    expect(page).toMatch(/fetch\(`\$\{base\}\/draft`, \{ method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify\(plan\.body\) \}\)/)
    expect(page).toMatch(/fetch\(`\$\{base\}\/draft`, \{ method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify\(compBuilt\.body\) \}\)/)
  })

  it('every JSON.stringify in the page is one of five known bodies', () => {
    const bodies = [...page.matchAll(/JSON\.stringify\(([^)]*(?:\([^)]*\))?[^)]*)\)/g)].map(m => m[1].trim())
    expect(bodies.sort()).toEqual(['built.body', 'compBuilt.body', 'patch', 'plan.body', '{ expected_revision: cur.revision }'].sort())
  })

  it('the word "components" is only ever used for reading and display, never as a request key', () => {
    for (const f of codeFiles) {
      const code = stripComments(read(f))
      expect(code, f).not.toMatch(/['"`]components['"`]\s*[:,)]/)
    }
    // No file except the page and ComponentsSummary.tsx has a `components:` key at all (the page hands the list over as a
    // JSX prop, `components={...}`, which is not a key). doc.ts only reads responses: see the next test.
    const KEYED = new Set([PAGE, `${DIR}/ComponentsSummary.tsx`, `${DIR}/doc.ts`])
    for (const f of codeFiles.filter(f => !KEYED.has(f))) {
      expect(stripComments(read(f)), f).not.toMatch(/\bcomponents\s*:/)
    }
    expect(stripComments(page)).not.toMatch(/\bcomponents\s*:/)
    // Only the page's read-only hand-off, the read-only summary, doc.ts, and the two components editor files mention them.
    // The editor and its conflict panel only edit a list they are given (their props are list, base, theirs) and send nothing:
    // components-editor.source.test.ts checks that. ReadinessList.tsx never uses the word.
    // Import paths are not request keys: '@/components/...' and the pure module '@/lib/admin-package-components' are ignored.
    const mentions = codeFiles.filter(f => /components/i.test(
      stripComments(read(f)).replace(/@\/components\//g, '').replace(/components\/admin/g, '').replace(/@\/lib\/admin-package-components/g, '')
    ))
    expect(mentions.sort()).toEqual([
      PAGE, `${DIR}/ComponentsConflictPanel.tsx`, `${DIR}/ComponentsEditor.tsx`, `${DIR}/ComponentsSummary.tsx`, `${DIR}/doc.ts`,
    ].sort())
  })

  it('ComponentsSummary.tsx only declares and destructures its read-only prop, and sends nothing', () => {
    const code = stripComments(read(`${DIR}/ComponentsSummary.tsx`))
    // The one allowed use of the word as a key: the prop type, written exactly like this.
    expect(code).toContain('({ components }: { components: ComponentView[] })')
    const rest = code.replace('({ components }: { components: ComponentView[] })', '')
    expect(rest).not.toMatch(/\bcomponents\s*:/)
    expect(rest).not.toMatch(/\bfetch\s*\(|JSON\.stringify|method\s*:\s*['"](?:PUT|POST|PATCH|DELETE)['"]/)
  })

  it('doc.ts only reads responses: no fetch, no JSON.stringify, no method', () => {
    const code = stripComments(read(`${DIR}/doc.ts`))
    expect(code).not.toMatch(/\bfetch\s*\(|JSON\.stringify|method\s*:/)
  })

  it('the editor logic module never mentions components in code', () => {
    expect(stripComments(read('lib/admin-package-editor.ts'))).not.toMatch(/component/i)
  })

  it('fetches only the known routes', () => {
    const urls = [...page.matchAll(/fetch\(\s*([`'][^,)]*[`'])/g)].map(m => m[1])
    expect(urls.sort()).toEqual([
      '`${base}/${kind}`',
      '`${base}/${path}`', // approve or request-changes, from reviewPath(kind)
      '`${base}/draft`', // the fields save
      '`${base}/draft`', // the components save
      '`/api/v1/admin/packages/${pkgId}/routing`',
      '`/api/v1/admin/packages/${pkgId}/routing`',
      '`/api/v1/admin/packages/${pkgId}/versions/${versionId}`',
      '`/api/v1/admin/packages/${pkgId}`',
    ].sort())
  })
})

describe('save, conflict and submit behaviour', () => {
  it('on a 409 it refetches, merges with mergeConflict, and applies the merge only when there are no clashes', () => {
    expect(page).toContain('mergeConflict(cur.base, cur.form, theirsForm)')
    expect(page).toContain('formFromVersion(fresh.version)')
    // 5b-2: the 409 branch first tells the queue (which pauses it), then refetches.
    expect(page).toMatch(/res\.status === 409\) \{\s*report\(FIELDS_KIND, \{ result: 'conflict' \}\)\s*await handleConflict\(\)/)
    expect(page).toContain('Updated with changes made elsewhere. Your edits were kept.')
    expect(page).toMatch(/m\.clashes\.length === 0\) \{\s*send\(\{ type: 'resolve', merged: m\.merged \}\)/)
    // 5d: the "edits were kept" notice only when the text had unsaved edits; a clean form takes theirs silently.
    const hc = page.slice(page.indexOf('const handleConflict'), page.indexOf('const runFieldsSave'))
    expect(hc).toContain('const hadEdits = unsavedFields(cur.base, cur.form).length > 0')
    expect(hc.indexOf('const hadEdits')).toBeLessThan(hc.indexOf("send({ type: 'conflict'"))
    expect(hc).toContain("setNotice(hadEdits ? 'Updated with changes made elsewhere. Your edits were kept.' : null)")
    expect(page).toContain('<ConflictPanel')
    expect(page).toContain('pickField(conflict.merged, conflict.theirs, k)')
  })

  it('keeps the typed text when the draft stops being editable', () => {
    expect(page).toContain('if (!fresh.editable)')
    expect(page).toContain("send({ type: 'resolve', merged: m.merged })")
    expect(page).toContain('unsavedFields(s.base, s.form)')
    expect(page).toContain('<UnsavedNotice')
  })

  it('refetches the version after submit and withdraw', () => {
    expect(page).toMatch(/const fresh = await fetchDoc\(pkgId, versionId\)\s*if \(!\('error' in fresh\)\) applyFresh\(fresh\)/)
  })

  it('submit is gated by canSubmit and shows the reason; Save now dispatches the save', () => {
    expect(page).toContain('canSubmit(cur).ok')
    // 5b-2: Submit also waits for the save queue to be idle, with its own reason. 5d: and for the list.
    expect(page).toContain('const submitCheck = canSubmit(s)')
    expect(page).toMatch(/const submit = !submitCheck\.ok\s*\? submitCheck\s*: !queueIdle/)
    const wf = read(`${DIR}/WorkflowActions.tsx`)
    expect(wf).toContain('canSubmit.reason')
    expect(wf).toContain('disabled={!canSubmit.ok || busy !== null}')
    expect(read(`${DIR}/SaveStatus.tsx`)).toContain('Save now')
    expect(page).toContain('onSaveNow={() => void save()}')
  })

  it('autosaves only through shouldAutosave and warns before leaving with unsaved text', () => {
    expect(page).toContain('shouldAutosave(sRef.current, Date.now())')
    expect(page).toContain('beforeunload')
  })

  it('reads the state through a ref so the plan it sends is the one recorded as in flight', () => {
    expect(page).toContain('sRef.current = saveReducer(sRef.current, e)')
  })

  it('shows the explainer and the save indicator as polite live regions', () => {
    expect(read(`${DIR}/EditorHeader.tsx`)).toContain('EDITOR_EXPLAINER')
    expect(EDITOR_EXPLAINER).toContain('does not change the live page')
    expect(EDITOR_EXPLAINER).toContain('keep the snapshot they were made with')
    expect(read(`${DIR}/SaveStatus.tsx`)).toContain('aria-live="polite"')
  })
})

describe('save queue wiring', () => {
  it('a fields write is requested only while dirty or after a failed save, with something to send, and only through requestSave', () => {
    expect(page).toMatch(
      /if \(!editable \|\| \(cur\.status !== 'dirty' && cur\.status !== 'error'\) \|\| planFromState\(cur\)\.kind !== 'send'\) return\s*applyStep\(requestSave\(qRef\.current, FIELDS_KIND\)\)/
    )
    // Three asks in all: the fields save, Save components, and the one retry after a 409 that changed nothing.
    expect(page.match(/requestSave\(/g)).toHaveLength(3)
    expect(page.match(/requestSave\(qRef\.current, FIELDS_KIND\)/g)).toHaveLength(1)
    expect(page.match(/requestSave\(qRef\.current, COMPONENTS_KIND\)/g)).toHaveLength(2)
  })

  it('Save now works after a failed save, but never while saving, in conflict, queued, or with nothing to send', () => {
    expect(page).toContain(
      "const canSaveNow = editable && (s.status === 'dirty' || s.status === 'error') && !isPending(queue, FIELDS_KIND) && planFromState(s).kind === 'send'"
    )
    // 'saving' and 'conflict' are not in either allow-list.
    const guard = page.slice(page.indexOf('const save = useCallback'), page.indexOf('const saveRef'))
    expect(guard).not.toMatch(/'saving'|'conflict'/)
    // Autosave itself still fires only from dirty (shouldAutosave requires it), so a failed save is never retried on its own.
    expect(page).toContain('if (shouldAutosave(sRef.current, Date.now())) void saveRef.current()')
  })

  it('the draft PUT runs only when the queue starts it, with the queue revision', () => {
    expect(page).toContain('if (start.kind === FIELDS_KIND) void runFieldsSave(start.revision)')
    expect(page.match(/runFieldsSave\(/g)).toHaveLength(1) // called only from the queue's start
    expect(page.indexOf('const runFieldsSave')).toBeLessThan(page.indexOf('const res = await fetch(`${base}/draft`'))
  })

  it('the plan is built after the turn starts, after adopting the queue revision', () => {
    const adopt = page.indexOf("send({ type: 'adoptRevision', revision })")
    const plan = page.indexOf('const plan = planFromState(cur)')
    const start = page.indexOf("send({ type: 'saveStart' })")
    expect(adopt).toBeGreaterThan(page.indexOf('const runFieldsSave'))
    expect(adopt).toBeLessThan(plan)
    expect(plan).toBeLessThan(start)
    expect(page).toContain("report(FIELDS_KIND, { result: 'skipped' })")
  })

  it('every ending of a fields write is reported to the queue, so it is never left stuck', () => {
    for (const r of ["{ result: 'ok', revision: data.revision }", "{ result: 'conflict' }", "{ result: 'failed' }", "{ result: 'skipped' }"]) {
      expect(page, r).toContain(`report(FIELDS_KIND, ${r})`)
    }
    // the network-error path reports too
    expect(page).toMatch(/catch \{\s*send\(\{ type: 'saveFail', message: saveError\(null, null\) \}\)\s*report\(FIELDS_KIND, \{ result: 'failed' \}\)/)
  })

  it('while a fields write waits its turn, the indicator says so and the reducer is not started', () => {
    expect(page).toContain("const WAITING_TEXT = 'Waiting for the other save…'")
    expect(page).toContain('fieldsWaiting ? WAITING_TEXT : saveIndicatorText(s)')
  })

  it('after a 409: merge the fields, check the components against their base, then adopt the revision', () => {
    const body = page.slice(page.indexOf('const handleConflict'), page.indexOf('const runFieldsSave'))
    const merge = body.indexOf('mergeConflict(cur.base, cur.form, theirsForm)')
    const comps = body.indexOf('syncComponents(fresh)')
    const adopt = body.indexOf('applyStep(adoptRevision(qRef.current, fresh.head.revision))')
    expect(merge).toBeGreaterThan(-1)
    expect(merge).toBeLessThan(comps)
    expect(comps).toBeLessThan(adopt)
    // A failed refetch leaves the queue paused and offers a retry instead of sending on a stale revision.
    expect(page).toContain('setRecheck(true) // the queue stays paused until a check succeeds')
    expect(page).toContain('onClick={() => void handleConflict()}>Check again')
  })

  it('a waiting components write is cancelled unless the server list is exactly the base', () => {
    const sync = page.slice(page.indexOf('const syncComponents'), page.indexOf('const applyFresh'))
    expect(sync).toContain('componentsAfterRefetch(compBaseRef.current, compCurrentRef.current, server)')
    expect(sync).toMatch(/if \(action === 'unchanged'\) return action\s*const q = cancelSave\(qRef\.current, COMPONENTS_KIND\)/)
    // 'conflict' opens the panel with the server's list; 'replace' adopts it; not editable keeps the list for UnsavedNotice.
    expect(sync).toContain('setCompConflict({ theirs: server })')
    expect(sync).toContain('setLists(server, server)')
    expect(sync).toContain('if (!fresh.editable) return action')
  })

  it('the queue starts the components write; it is asked for only by Save components and the unchanged retry', () => {
    expect(page).toContain('else void runComponentsSave(start.revision, confirmEmptyRef.current)')
    expect(page.match(/runComponentsSave\(/g)).toHaveLength(1) // called only from the queue's start
    const ask = page.slice(page.indexOf('const saveComponents'), page.indexOf('const editComponents'))
    expect(ask).toMatch(/if \(!editable \|\| compConflictRef\.current \|\| compNeedsReloadRef\.current\) return/)
    expect(ask).toContain('sameComponents(compCurrentRef.current, compBaseRef.current)) return')
    expect(ask).toContain('applyStep(requestSave(qRef.current, COMPONENTS_KIND))')
    const retry = page.slice(page.indexOf('const handleConflict'), page.indexOf('const runFieldsSave'))
    expect(retry).toMatch(/const mayRetry = compRetryRef\.current\s*compRetryRef\.current = false/)
    expect(retry).toMatch(/if \(compAction === 'unchanged' && fresh\.editable\) \{\s*if \(mayRetry\) \{\s*applyStep\(requestSave\(qRef\.current, COMPONENTS_KIND\)\)/)
  })

  it('at most one automatic retry per press of Save components; a second 409 just says so', () => {
    // Save components arms it; the 409 handling spends it before deciding; every other ending resets it.
    const ask = page.slice(page.indexOf('const saveComponents'), page.indexOf('const editComponents'))
    expect(ask).toMatch(/compRetryRef\.current = true[^\n]*\n\s*setCompStatus\(null\)\s*applyStep\(requestSave\(qRef\.current, COMPONENTS_KIND\)\)/)
    expect(page.match(/compRetryRef\.current = true/g)).toHaveLength(1)
    const run = page.slice(page.indexOf('const runComponentsSave'), page.indexOf('// What the queue started'))
    expect(run.match(/compRetryRef\.current = false\s*report\(COMPONENTS_KIND, \{ result: '(?:ok|failed|skipped)'/g)).toHaveLength(5)
    expect(run.match(/report\(COMPONENTS_KIND, \{ result: '(?:ok|failed|skipped)'/g)).toHaveLength(5)
    expect(run).toMatch(/res\.status === 409\) \{\s*report\(COMPONENTS_KIND, \{ result: 'conflict' \}\)/) // not reset before the 409 handling
    const retry = page.slice(page.indexOf('const handleConflict'), page.indexOf('const runFieldsSave'))
    expect(retry).toMatch(/\} else \{\s*setCompStatus\(\{ text: 'The list could not be saved because the draft keeps changing\. Try again\.', error: true \}\)/)
  })

  it('submit, withdraw and review need an idle queue, and their refetch adopts into the queue and the reducer', () => {
    expect(page).toContain('if (busy || !isIdle(qRef.current) ||')
    expect(page).toContain("if (!isIdle(qRef.current)) return { ok: false, message: 'A save is still running. Try again in a moment.', close: false }")
    const fresh = page.slice(page.indexOf('const applyFresh'), page.indexOf('const handleConflict'))
    expect(fresh).toContain("send({ type: 'resolve', merged: theirs })") // the reducer adopts fresh.head.revision
    expect(fresh).toContain('applyStep(adoptRevision(qRef.current, fresh.head.revision))') // and so does the queue
  })
})

describe('components save, reload and conflict (5d)', () => {
  const run = page.slice(page.indexOf('const runComponentsSave'), page.indexOf('// What the queue started'))
  const reload = page.slice(page.indexOf('async function reloadList'), page.indexOf('const save = useCallback'))

  it('builds the body only after the queue starts it, with the queue revision, before sending', () => {
    const build = run.indexOf('const compBuilt = buildComponentsBody(list, revision, { confirmEmpty })')
    expect(build).toBeGreaterThan(-1)
    expect(run.indexOf('const list = compCurrentRef.current')).toBeLessThan(build)
    expect(build).toBeLessThan(run.indexOf('const res = await fetch(`${base}/draft`'))
    expect(page.match(/buildComponentsBody\(/g)).toHaveLength(1)
  })

  it('revision race: adopts data.revision from its own PUT, never the reload\'s fresh.head.revision', () => {
    expect(run).toContain('const savedRevision = data.revision')
    expect(run).toContain("send({ type: 'adoptRevision', revision: savedRevision })")
    expect(run).toContain("report(COMPONENTS_KIND, { result: 'ok', revision: savedRevision })")
    expect(run).not.toContain('fresh.head.revision')
    expect(run).not.toMatch(/adoptRevision\(qRef/)
  })

  it('holds the queue turn through the reload: GET and replace the list before reporting ok', () => {
    const get = run.indexOf('const fresh = await fetchDoc(pkgId, versionId)')
    const take = run.indexOf('takeServerList(fresh)')
    const ok = run.indexOf("report(COMPONENTS_KIND, { result: 'ok'")
    expect(get).toBeGreaterThan(run.indexOf('if (res.ok && typeof data?.revision === \'number\')'))
    expect(get).toBeLessThan(take)
    expect(take).toBeLessThan(ok)
    const server = page.slice(page.indexOf('const takeServerList'), page.indexOf('const runComponentsSave'))
    expect(server).toContain('const server = componentsFromResponse(fresh.rawComponents)')
    expect(server).toContain('setLists(server, server)')
    expect(server).toContain('setDoc(fresh)')
  })

  it('every ending of a components write is reported to the queue', () => {
    for (const r of ["{ result: 'ok', revision: savedRevision }", "{ result: 'conflict' }", "{ result: 'failed' }", "{ result: 'skipped' }"]) {
      expect(run, r).toContain(`report(COMPONENTS_KIND, ${r})`)
    }
    expect(run).toMatch(/res\.status === 409\) \{\s*report\(COMPONENTS_KIND, \{ result: 'conflict' \}\)\s*await handleConflict\(COMPONENTS_KIND\)/)
    expect(run).toMatch(/catch \{\s*setCompStatus\(\{ text: componentsError\(null, null\), error: true \}\)\s*compRetryRef\.current = false\s*report\(COMPONENTS_KIND, \{ result: 'failed' \}\)/)
    expect(run.match(/report\(COMPONENTS_KIND, \{ result: 'failed' \}\)/g)).toHaveLength(2)
  })

  it('a failed reload keeps the list, locks it and offers Reload list, which never adopts a revision', () => {
    expect(run).toMatch(/if \('error' in fresh\) \{\s*setCompNeedsReload\(true\)\s*setCompStatus\(\{ text: RELOAD_FAILED, error: true \}\)/)
    expect(page).toContain("const RELOAD_FAILED = 'Saved, but the list could not be reloaded. Reload it to keep editing.'")
    expect(page).toContain("onClick={() => void reloadList()}")
    expect(page).toContain("{reloading ? 'Reloading…' : 'Reload list'}")
    expect(reload).toContain('takeServerList(fresh)')
    expect(reload).toContain('setCompNeedsReload(false)')
    expect(reload).not.toMatch(/adoptRevision|applyStep|report\(|send\(|requestSave/)
  })

  it('conflict choices: Use theirs takes theirs, Keep mine rebases mine; neither saves', () => {
    const choices = page.slice(page.indexOf('const chooseTheirList'), page.indexOf('async function reloadList'))
    expect(choices).toContain('const theirs = takeTheirs(c.theirs)')
    expect(choices).toContain('setLists(rebaseMine(compCurrentRef.current, c.theirs), c.theirs)')
    expect(choices).not.toMatch(/requestSave|applyStep|fetch\(/)
    expect(page).toContain('<ComponentsConflictPanel list={compList} theirs={compConflict.theirs} onUseTheirs={chooseTheirList} onKeepMine={chooseMyList} />')
  })

  it('the editor is locked while its save waits or runs, while a conflict is open, or until reloaded, with a reason', () => {
    expect(page).toContain('const compLocked = compPending || compConflict !== null || compNeedsReload')
    expect(page).toContain('const compPending = isPending(queue, COMPONENTS_KIND)')
    expect(page).toContain('locked={compLocked} lockedReason={compLockedReason}')
    expect(page).toMatch(/const compLockedReason = compNeedsReload\s*\? RELOAD_FAILED\s*: compConflict !== null/)
    const edits = page.slice(page.indexOf('const editComponents'), page.indexOf('const chooseTheirList'))
    expect(edits).toContain('if (compConflictRef.current || compNeedsReloadRef.current || isPending(qRef.current, COMPONENTS_KIND)) return')
  })

  it('warns before leaving with an unsaved, waiting, conflicted or not-reloaded list', () => {
    expect(page).toContain('const compChanged = !sameComponents(compList, compBase)')
    expect(page).toContain('const unsavedList = compChanged || compPending || compConflict !== null || compNeedsReload')
  })

  it('Submit is blocked by the list, in the button and again in transition(), with the readiness list above it', () => {
    expect(page).toContain("if (state.conflictOpen) return 'Resolve the conflict in What is included first.'")
    expect(page).toContain("if (state.pending || !sameComponents(list, base)) return 'Save What is included first.'")
    expect(page).toContain("if (findIssues(list).some(i => i.blocks === 'submit')) return 'Fix the items listed above first.'")
    expect(page).toContain("(kind === 'submit' && (!canSubmit(cur).ok || listBlock() !== null))")
    expect(page).toContain('readiness={compIssues}')
    const wf = read(`${DIR}/WorkflowActions.tsx`)
    expect(wf).toContain('<ReadinessList items={readiness} stage="submit" />')
    expect(wf.indexOf('<ReadinessList')).toBeLessThan(wf.indexOf('Submit for review'))
  })

  it('5d commit 3: the readiness list also sits above Approve, display only, from the loaded list, only in review', () => {
    const actions = read(`${DIR}/ReviewActions.tsx`)
    expect(actions).toContain('<ReadinessList items={readiness} stage="approve" />')
    expect(actions.indexOf('<ReadinessList')).toBeLessThan(actions.indexOf(">Approve</button>"))
    // The buttons are exactly as before: only busy disables them, never the readiness list.
    expect(actions).toContain(`<button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => openSheet('approve')}>Approve</button>`)
    expect(actions).toContain(`<button type="button" className={BTN_OUTLINE} disabled={busy} onClick={() => openSheet('request_changes')}>Request changes</button>`)
    expect(actions).not.toMatch(/disabled=\{[^}]*readiness/)
    // Computed on the page from the version's own list, only while it is in review, and handed over as a prop.
    expect(page).toMatch(/const reviewIssues = useMemo\(\s*\(\) => \(isReviewable\(status\) \? findIssues\(componentsFromResponse\(doc\.rawComponents\)\) : \[\]\),\s*\[status, doc\.rawComponents\],\s*\)/)
    expect(page).toContain('{isReviewable(status) && <ReviewActions loadLive={loadLive} onReview={review} readiness={reviewIssues} />}')
  })

  it('the editor is mounted only while editable, the read-only summary only when not', () => {
    expect(page).toMatch(/\{editable \? \(\s*<ComponentsEditor/)
    expect(page).toMatch(/\) : \(\s*<ComponentsSummary components=\{doc\.components\} \/>\s*\)\}/)
    expect(page.match(/<ComponentsEditor\b/g)).toHaveLength(1)
    expect(page.match(/<ComponentsSummary\b/g)).toHaveLength(1)
    const summary = read(`${DIR}/ComponentsSummary.tsx`)
    expect(summary).not.toContain('not available here yet')
    expect(summary).toContain('This version is read only, so its list is shown as it was saved.')
  })

  it('an unsaved list is kept on screen when the draft stops being editable', () => {
    expect(page).toContain("const LIST_NOTICE_KEY = 'what-is-included'")
    expect(page).toContain("{ key: LIST_NOTICE_KEY, label: 'What is included', text: componentsAsText(compList) }")
  })

  it('names the save kinds only through the two constants', () => {
    const code = stripComments(page)
    expect(code.match(/'components'/g)).toHaveLength(1)
    expect(code.match(/'fields'/g)).toHaveLength(1)
    expect(code).toContain("const COMPONENTS_KIND: SaveKind = 'components'")
    expect(code).toContain("const FIELDS_KIND: SaveKind = 'fields'")
  })
})

describe('admin review (Approve and Request changes)', () => {
  const actions = read(`${DIR}/ReviewActions.tsx`)
  const sheet = read(`${DIR}/ReviewSheet.tsx`)
  const lib = read('lib/admin-package-review.ts')

  it('the review buttons only open the confirm sheet: neither file can send anything', () => {
    for (const [name, src] of [['ReviewActions', actions], ['ReviewSheet', sheet]] as const) {
      const code = stripComments(src)
      expect(code, name).not.toMatch(/\bfetch\s*\(|JSON\.stringify|method\s*:/)
    }
    expect(actions).toContain("onClick={() => openSheet('approve')}")
    expect(actions).toContain("onClick={() => openSheet('request_changes')}")
    expect(actions).toContain('<ReviewSheet')
  })

  it('the page sends a review only from the sheet handler, after buildReviewBody, to the two review routes', () => {
    expect(page).toContain('const built = buildReviewBody(kind, doc.head.revision, note)')
    expect(page.indexOf('buildReviewBody(kind')).toBeLessThan(page.indexOf('const res = await fetch(`${base}/${path}`'))
    expect(page).toContain('const path = reviewPath(kind)')
    expect(page).toContain('onReview={review}')
    expect(lib).toContain("kind === 'approve' ? 'approve' : 'request-changes'")
  })

  it('shows the buttons only for a version in review', () => {
    expect(page).toContain('{isReviewable(status) && <ReviewActions')
  })

  it('request-changes needs a note: the sheet checks it and disables the button, and the body builder refuses an empty one', () => {
    expect(sheet).toContain('checkReviewNote(note, required)')
    expect(sheet).toContain('canSubmitReview(kind, note, busy, live)')
    expect(sheet).toContain('disabled={!canSubmit}')
    expect(lib).toContain("checkReviewNote(rawNote, kind === 'request_changes')")
    expect(lib).toContain("noteTag: 'required'")
  })

  it('approve refetches the package when the sheet opens, and falls back to wording that is always true', () => {
    expect(actions).toContain("if (kind !== 'approve') return")
    expect(actions).toContain('loadLive()')
    expect(page).toContain('const fresh = await fetchHead(pkgId)')
    expect(page).toContain('liveVersionInfo(fresh)')
    expect(actions).toContain("setLive({ state: 'unknown' })")
    expect(lib).toContain('It replaces the current live version, if there is one.')
  })

  it('a stale or missing version closes the sheet and refetches; other errors stay in the sheet', () => {
    expect(page).toContain('res.ok || shouldCloseReview(res.status)')
    expect(page).toContain('close: true')
    expect(page).toContain('close: false')
    expect(actions).toContain('if (result.ok || result.close) setOpen(null)')
    expect(sheet).toContain('if (!result.ok && !result.close) setMessage(result.message)')
  })

  it('the result message is shown at page level, so it survives the section unmounting after approval', () => {
    expect(page).toContain('{reviewMsg && <p')
  })
})

describe('readability and layout', () => {
  it('uses no toasts', () => {
    for (const f of codeFiles) expect(read(f), f).not.toMatch(/sonner|toast\(/)
  })

  it('has no text under 14px, no table, and nothing that scrolls or refuses to wrap sideways', () => {
    for (const f of codeFiles) {
      const src = read(f)
      expect(src, f).not.toMatch(/\btext-xs\b|text-\[(?:[0-9]|1[0-3])px\]/)
      expect(src, f).not.toMatch(/<table\b|overflow-x-auto|overflow-x-scroll|whitespace-nowrap/)
    }
  })

  it('every button, input, select and textarea uses the shared control classes', () => {
    for (const f of [PAGE, ...componentFiles]) {
      const src = read(f)
      const buttons = (src.match(/<button\b/g) ?? []).length
      // className={BTN_x} or a template that starts with ${BTN_x} (to add a layout class such as sm:flex-1).
      const styledButtons = (src.match(/<button\s+type="(?:button|submit)"\s+className=\{(?:BTN|BTN_PRIMARY|BTN_OUTLINE|`\$\{BTN(?:_PRIMARY|_OUTLINE)?\}[^`]*`)\}/g) ?? []).length
      expect(styledButtons, `${f} buttons`).toBe(buttons)

      const fields = (src.match(/<(?:input|select|textarea)\b/g) ?? []).length
      const styledFields = (src.match(/className=\{(?:FIELD|AREA|RADIO|FILE_INPUT)\}/g) ?? []).length
      expect(styledFields, `${f} fields`).toBe(fields)
    }
  })

  it('the shared classes are built from TAP, FOCUS_RING and the 16px body token', () => {
    const fields = read(`${DIR}/fields.ts`)
    expect(fields).toContain("from '@/components/admin/requests/ui'")
    for (const name of ['FIELD', 'AREA', 'RADIO', 'BTN']) {
      const line = fields.split('\n').find(l => l.startsWith(`export const ${name} =`)) ?? ''
      expect(line, name).toContain('${FOCUS_RING}')
    }
    expect(fields.split('\n').find(l => l.startsWith('export const FIELD ='))).toMatch(/\$\{TAP\}.*\$\{BODY\}/)
    expect(fields.split('\n').find(l => l.startsWith('export const BTN ='))).toContain('${TAP}')
  })

  it('links are styled as buttons', () => {
    for (const f of [PAGE, ...componentFiles, 'app/admin/packages/page.tsx']) {
      const src = read(f)
      const links = (src.match(/<Link\b/g) ?? []).length
      const styled = (src.match(/<Link[\s\S]*?className=\{[^}]*\$\{?BTN/g) ?? []).length
      expect(styled, f).toBe(links)
    }
  })

  it('long text wraps instead of widening the page', () => {
    expect(read(`${DIR}/EditorHeader.tsx`)).toContain('break-all') // the key
    expect(read(`${DIR}/ConflictPanel.tsx`)).toContain('break-words')
    expect(read(`${DIR}/UnsavedNotice.tsx`)).toContain('whitespace-pre-wrap break-words')
  })
})

describe('list page links, navigation and shell', () => {
  const list = read('app/admin/packages/page.tsx')

  it('links each package with an open version to its editor, and goes there after starting a draft or creating a package', () => {
    expect(list).toContain('href={editorPath(p.id, p.open_version.id)}')
    expect(list).toContain('router.push(editorPath(p.id, versionId))')
    expect(list).toContain('router.push(editorPath(created.packageId, created.versionId))')
    expect(list).not.toContain('in a later update')
  })

  it('titles the editor page and lists it in the guard snapshot', () => {
    expect(read('components/admin/AdminShell.tsx')).toContain("pathname.startsWith('/admin/packages/') ? 'Package'")
    const before = JSON.parse(read('lib/test-support/admin-guards-before.json'))
    expect(before.pages['/admin/packages/[id]/versions/[versionId]']).toBe('admin-layout')
  })
})

describe('doc helpers', () => {
  it('reads the version document and rejects other shapes', () => {
    const body = {
      success: true,
      data: {
        version: { id: 'v', package_id: 'p', version_number: 2, status: 'draft', revision: 4, title: 'T', review_note: 'Fix it' },
        editable: true,
        components: [{
          id: 'c', slot_label: 'Cake', requirement: 'required', quantity: 2, notes: null,
          options: [{ id: 'o', is_default: true, catalog_item: { name: 'Vanilla' }, service: { title: 'Bakery' } }, { nope: 1 }],
        }, 7],
        events: [{ id: 'e', action: 'needs_changes', from_status: 'in_review', to_status: 'needs_changes', note: 'n', created_at: '2026-01-01T00:00:00Z' }, {}],
      },
    }
    const doc = parseVersionDoc(body)
    expect(doc?.head).toEqual({ id: 'v', package_id: 'p', version_number: 2, status: 'draft', revision: 4, title: 'T', review_note: 'Fix it' })
    expect(doc?.editable).toBe(true)
    expect(doc?.components).toEqual([{
      id: 'c', slot_label: 'Cake', requirement: 'required', quantity: 2, notes: null,
      options: [{ id: 'o', name: 'Vanilla', service: 'Bakery', is_default: true }],
    }])
    expect(doc?.events).toHaveLength(1)

    expect(parseVersionDoc(null)).toBeNull()
    expect(parseVersionDoc({ success: false })).toBeNull()
    expect(parseVersionDoc({ success: true, data: { version: { id: 'v', package_id: 'p', status: 'draft', revision: 0 }, editable: true } })).toBeNull()
    expect(parseVersionDoc({ success: true, data: { version: body.data.version } })).toBeNull() // no editable flag
  })

  it('reads the package head and the routing data', () => {
    expect(parsePackageHead({ success: true, data: { package: { key: 'zz_demo', occasion: 'Birthday', theme_name: null, extra: 1 } } }))
      .toEqual({ key: 'zz_demo', occasion: 'Birthday', theme_name: null, live_version_id: null, live_version_number: null })
    expect(parsePackageHead({ success: true, data: {} })).toBeNull()

    const r = parseRouting({
      success: true,
      data: {
        category_id: 'c1', curator_id: null,
        current_category: { id: 'c1', key: 'old', label: 'Old', active: false }, current_curator: null,
        categories: [{ id: 'c2', key: 'b', label: 'B' }, { key: 'no id' }], coordinators: [{ id: 'u', name: '' }],
      },
    })
    expect(r?.current_category).toEqual({ id: 'c1', key: 'old', label: 'Old', active: false })
    expect(r?.categories).toEqual([{ id: 'c2', key: 'b', label: 'B' }])
    expect(r?.coordinators).toEqual([{ id: 'u', name: 'Staff member' }])
    expect(parseRouting({ success: false })).toBeNull()
  })

  it('reads the live version number from the versions list, and says "unknown" rather than guessing', () => {
    const pkg = { key: 'k', occasion: 'o', theme_name: null, live_version_id: 'v2' }
    const versions = [{ id: 'v3', version_number: 3, status: 'draft' }, { id: 'v2', version_number: 2, status: 'approved' }, 'junk']
    const head = parsePackageHead({ success: true, data: { package: pkg, versions } })
    expect(head).toMatchObject({ live_version_id: 'v2', live_version_number: 2 })
    expect(liveVersionInfo(head!)).toEqual({ ok: true, number: 2 })

    // Nothing live: the first version would be the first live one.
    const none = parsePackageHead({ success: true, data: { package: { ...pkg, live_version_id: null }, versions } })
    expect(liveVersionInfo(none!)).toEqual({ ok: true, number: null })

    // Something is live but the list does not contain it (or has no list): do not claim "first live version".
    const missing = parsePackageHead({ success: true, data: { package: pkg, versions: [{ id: 'other', version_number: 1 }] } })
    expect(missing?.live_version_number).toBeNull()
    expect(liveVersionInfo(missing!)).toEqual({ ok: false })
    expect(liveVersionInfo(parsePackageHead({ success: true, data: { package: pkg } })!)).toEqual({ ok: false })
  })

  it('describes fields as text, including pricing', () => {
    const f = formFromVersion({
      title: 'T', subtitle: '', pricing_terms: { mode: 'structured', base_price: 100, included_guests: 10, deposit_amount: 20, notes: ['N'] },
    })
    expect(fieldText(f, 'title')).toBe('T')
    expect(fieldText(f, 'subtitle')).toBe('(empty)')
    expect(fieldText(f, 'pricing_terms')).toBe('Base price: 100\nIncluded guests: 10\nDeposit: 20\nNote: N')
    expect(fieldText({ ...f, pricing: { ...f.pricing, mode: 'none' } }, 'pricing_terms')).toBe('(no pricing)')
  })

  it('lists only the fields whose text differs from the saved base', () => {
    const base = formFromVersion({ title: 'T', subtitle: 'S' })
    expect(unsavedFields(base, base)).toEqual([])
    const typed = { ...base, title: ' T ', subtitle: 'S2', description: 'new' }
    expect(unsavedFields(base, typed)).toEqual([
      { key: 'subtitle', label: 'Subtitle', text: 'S2' },
      { key: 'description', label: 'Description', text: 'new' },
    ])
  })

  it('labels statuses and actions', () => {
    expect(statusLabel('needs_changes')).toBe('Changes requested')
    expect(statusLabel('weird')).toBe('Unknown status')
    expect(actionLabel('needs_changes')).toBe('Needs changes')
    expect(actionLabel('')).toBe('Event')
  })
})
