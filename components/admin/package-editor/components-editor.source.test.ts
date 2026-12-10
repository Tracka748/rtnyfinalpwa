// vitest here is node-only with no JSX transform, so the components editor, its conflict panel and the readiness
// list are checked by scanning source. Their logic lives in lib/admin-package-components.ts and is tested there.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8')
const DIR = 'components/admin/package-editor'
const EDITOR = `${DIR}/ComponentsEditor.tsx`
const PANEL = `${DIR}/ComponentsConflictPanel.tsx`
const READY = `${DIR}/ReadinessList.tsx`
const PAGE = 'app/admin/packages/[id]/versions/[versionId]/page.tsx'
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const editor = read(EDITOR)
const panel = read(PANEL)
const ready = read(READY)
const files = [[EDITOR, editor], [PANEL, panel], [READY, ready]] as const

describe('they send nothing, and the page mounts them', () => {
  it('no fetch, no JSON.stringify, no method, no request body in any of the three files', () => {
    for (const [f, src] of files) {
      const code = stripComments(src)
      expect(code, f).not.toMatch(/\bfetch\s*\(|JSON\.stringify|method\s*:|\bbody\s*:/)
      expect(code, f).not.toMatch(/buildComponentsBody|requestSave|expected_revision/)
    }
  })

  it('the page mounts the editor and the conflict panel once each; ReadinessList sits in WorkflowActions and ReviewActions', () => {
    const page = read(PAGE)
    expect(page.match(/<ComponentsEditor\b/g)).toHaveLength(1)
    expect(page.match(/<ComponentsConflictPanel\b/g)).toHaveLength(1)
    expect(page).not.toContain('<ReadinessList')
    expect(read(`${DIR}/WorkflowActions.tsx`).match(/<ReadinessList\b/g)).toHaveLength(1)
    expect(read(`${DIR}/ReviewActions.tsx`).match(/<ReadinessList\b/g)).toHaveLength(1)
  })

  it('props are named list, items or theirs, never components', () => {
    for (const [f, src] of files) {
      const code = stripComments(src)
      expect(code, f).not.toMatch(/\bcomponents\s*[?:=]/)
      expect(code, f).not.toMatch(/[{,]\s*components\s*[,}]/)
      expect(code, f).not.toMatch(/['"`]components['"`]/)
    }
    expect(editor).toContain('export function ComponentsEditor({ list, base, locked, lockedReason, saving, status, onChange, onSave }: Props)')
    expect(panel).toContain('export function ComponentsConflictPanel({ list, theirs, onUseTheirs, onKeepMine }: Props)')
    expect(ready).toContain('export function ReadinessList({ items, stage }: Props)')
  })
})

describe('the editor', () => {
  it('changes the list only through the pure helpers, and only through apply, which does nothing while locked', () => {
    for (const fn of [
      'addComponent', 'removeComponent', 'moveComponent', 'updateComponent',
      'addOption', 'changeOption', 'removeOption', 'setDefaultOption', 'moveOption',
    ]) {
      expect(editor, fn).toMatch(new RegExp(`apply\\(l => ${fn}\\(l, `))
    }
    expect(editor).toMatch(/function apply\(f: \(l: ComponentForm\[\]\) => ComponentForm\[\]\) \{\s*if \(locked\) return/)
    // onChange is called in exactly one place: apply.
    expect(stripComments(editor).match(/\bonChange\(/g)).toHaveLength(1)
    expect(editor).toContain('onChange(f(list))')
  })

  it('client keys come from a counter ref, never from the clock or randomness, and skip keys in use', () => {
    expect(editor).toContain('const seq = useRef(0)')
    expect(editor).toContain('do { key = `${prefix}-${++seq.current}` } while (taken.has(key))')
    expect(editor).not.toMatch(/randomUUID|Math\.random|Date\.now/)
    expect(editor).toContain("const key = nextKey('new')")
    expect(editor).toContain("const key = nextKey('o-new')")
  })

  it('adds and changes options only through one ItemPicker, and ignores a choice once locked', () => {
    expect(editor.match(/<ItemPicker\b/g)).toHaveLength(1)
    expect(editor).toContain('onChoose={choose}')
    expect(editor).toContain("open={picker !== null && !locked}")
    expect(editor).toMatch(/function choose\(choice: OptionChoice\) \{\s*const p = picker\s*setPicker\(null\)\s*if \(!p \|\| locked\) return/)
    expect(editor).toContain("if (p.mode === 'add')")
    expect(editor).toContain('useEffect(() => { if (locked) { setPicker(null); setConfirmEmpty(false) } }, [locked])')
  })

  it('removing a component asks first; removing an option does not (nothing is lost until saved)', () => {
    const card = editor.slice(editor.indexOf('function ComponentCard'), editor.indexOf('function OptionRow'))
    expect(card).toContain('onClick={() => setConfirming(true)}')
    expect(card).toContain('onClick={() => { setConfirming(false); onRemove() }}')
    expect(card).toContain('This happens when you save package items.')
    expect(card.match(/onRemove\(\)/g)).toHaveLength(1)
  })

  it('Save components shows the change summary and is disabled when locked, unchanged or blocked', () => {
    expect(editor).toContain("summary.hasChanges ? `Save package items (${summary.text})` : 'Save package items'")
    expect(editor).toContain("saving ? 'Saving package items…'")
    expect(editor).toContain('const summary = useMemo(() => summarizeChanges(base, list), [base, list])')
    expect(editor).toContain('const canSave = !locked && summary.hasChanges && saveBlock.length === 0')
    expect(editor).toContain('disabled={!canSave} onClick={save}')
    expect(editor).toContain('const saveBlock = blocksSave(issues)')
    expect(editor).toMatch(/function save\(\) \{\s*if \(locked \|\| !summary\.hasChanges \|\| saveBlock\.length > 0\) return/)
  })

  it('an empty list is saved only after the EMPTY_CONFIRM step, and any edit cancels that step', () => {
    expect(editor).toContain("if (list.length === 0) { setConfirmEmpty(true); return }")
    expect(editor).toContain('{EMPTY_CONFIRM}')
    expect(editor.match(/onSave\(true\)/g)).toHaveLength(1)
    expect(editor).toContain('onClick={() => { setConfirmEmpty(false); onSave(true) }}')
    expect(editor).toMatch(/if \(locked\) return\s*setConfirmEmpty\(false\)/)
  })

  it('shows findIssues messages per field and per option, red only when they block saving', () => {
    expect(editor).toContain('const issues = useMemo(() => findIssues(list), [list])')
    expect(editor).toContain('issuesFor(issues, c.key, o.key)')
    expect(editor).toContain('const own = issuesFor(issues, c.key)')
    expect(editor).toContain("className={i.blocks === 'save' ? ERR : WARN}")
  })

  it('one default per component, as a radio group named per component', () => {
    expect(editor).toContain('radioName={`${idBase}-default`}')
    expect(editor).toContain('<input type="radio" name={radioName} checked={o.is_default} onChange={onDefault} disabled={locked} className={RADIO} />')
  })
})

describe('phones and screen readers', () => {
  it('every move, change and remove button names its item', () => {
    for (const label of [
      'aria-label={`Move ${name} up`}', 'aria-label={`Move ${name} down`}',
      'aria-label={`Change ${name}`}', 'aria-label={`Remove ${name}`}',
    ]) expect(editor, label).toContain(label)
    // Two move pairs (component and option), each labelled.
    expect(editor.match(/aria-label=\{`Move \$\{name\} (?:up|down)`\}/g)).toHaveLength(4)
    expect(editor).toContain('const optionName = (o: OptionForm): string => `item and vendor ${o.item_name}, ${o.service_title ?? \'no vendor\'}`')
    expect(editor).toContain("const componentAria = (c: ComponentForm): string => (c.slot_label.trim() ? `package item ${c.slot_label.trim()}` : 'this package item')")
    expect(editor).toContain('  const name = componentAria(c)\n')
  })

  it('action rows wrap, and the arrow buttons are at least 44px wide as well as tall', () => {
    expect(editor).toContain("const ROW_ACTIONS = 'flex flex-wrap gap-2'")
    const arrows = editor.match(/<span aria-hidden="true">[↑↓]<\/span>/g) ?? []
    expect(arrows).toHaveLength(4)
    expect(editor.match(/className=\{`\$\{BTN_OUTLINE\} min-w-\[44px\]`\}/g)).toHaveLength(4)
    // the radio row is a 44px tap target too
    expect(editor).toContain('flex min-h-[44px] cursor-pointer items-start gap-3')
  })

  it('nothing scrolls sideways: long text wraps and grid columns can shrink', () => {
    for (const [f, src] of files) {
      expect(src, f).not.toMatch(/overflow-x-auto|overflow-x-scroll|whitespace-nowrap|<table\b|\btext-xs\b|text-\[(?:[0-9]|1[0-3])px\]/)
      expect(src, f).not.toMatch(/sonner|toast\(/)
    }
    expect(editor).toContain('grid grid-cols-1 gap-4 sm:grid-cols-2')
    expect(editor.match(/min-w-0 space-y-2/g)).toHaveLength(2)
    expect(editor).toContain('block break-words ${BODY} text-white`}>{o.item_name}')
  })

  it('every field has a label; the save result is a polite live region', () => {
    for (const id of ['ids.name', 'ids.req', 'ids.qty', 'ids.notes']) expect(editor).toContain(`<label htmlFor={${id}}`)
    expect(editor).toContain('<legend className={LABEL}>Items and vendors</legend>')
    expect(editor).toMatch(/<div aria-live="polite">\s*\{status && /)
  })
})

describe('focus', () => {
  it('opening a confirm moves focus to its Cancel; Cancel returns focus to the button that opened it', () => {
    expect(editor).toContain('if (confirming) cancelRef.current?.focus()')
    expect(editor).toContain('else if (backToRemove.current) { backToRemove.current = false; removeRef.current?.focus() }')
    expect(editor).toContain('onClick={() => { backToRemove.current = true; setConfirming(false) }}')
    expect(editor).toContain('if (confirmEmpty) emptyCancelRef.current?.focus()')
    expect(editor).toContain('else if (backToSave.current) { backToSave.current = false; saveRef.current?.focus() }')
    expect(editor).toContain('onClick={() => { backToSave.current = true; setConfirmEmpty(false) }}')
  })

  it('the conflict panel moves focus to its heading when it appears', () => {
    expect(panel).toContain('useEffect(() => { headingRef.current?.focus() }, [])')
    expect(panel).toContain('<h2 ref={headingRef} tabIndex={-1}')
  })
})

describe('the conflict panel', () => {
  it('Use theirs is the primary button, first, with USE_THEIRS_NOTE', () => {
    expect(panel).toContain('<button type="button" className={BTN_PRIMARY} onClick={onUseTheirs}>Use theirs</button>')
    expect(panel).toContain('{USE_THEIRS_NOTE}')
    expect(panel.indexOf('>Use theirs<')).toBeLessThan(panel.indexOf('>Keep mine<'))
    expect(panel.match(/BTN_PRIMARY\}/g)).toHaveLength(1)
  })

  it('Keep mine needs the KEEP_MINE_WARNING confirm, and only hands the choice to the page', () => {
    expect(panel).toContain('onClick={() => setConfirming(true)}>Keep mine')
    expect(panel).toContain('{KEEP_MINE_WARNING}')
    expect(panel.match(/onKeepMine\(\)/g)).toHaveLength(1)
    expect(panel).toContain('onClick={() => { setConfirming(false); onKeepMine() }}')
    expect(panel).not.toMatch(/rebaseMine|onSave/) // the page rebases; nothing is saved here
  })

  it('the unsaved list is copyable text: a read-only, labelled textarea and a Copy button', () => {
    expect(panel).toContain('const mineText = componentsAsText(list)')
    expect(panel).toContain('const theirText = componentsAsText(theirs)')
    expect(panel).toMatch(/<textarea\s+id=\{mineId\} value=\{mineText\} readOnly/)
    expect(panel).toContain('<label htmlFor={mineId} className={LABEL}>Your unsaved list</label>')
    expect(panel).toContain('await navigator.clipboard.writeText(mineText)')
    expect(panel).toContain('Select the text above and copy it.')
    expect(panel).toContain('whitespace-pre-wrap break-words')
  })
})

describe('the readiness list', () => {
  it('reads readinessMessages: submit blockers, then approve blockers; for approve, everything', () => {
    expect(ready).toContain("readinessMessages(items.filter(i => i.blocks === 'submit'))")
    expect(ready).toContain("readinessMessages(items.filter(i => i.blocks === 'approve'))")
    expect(ready).toContain(": readinessMessages(items)")
    expect(ready).toContain('Before this can be submitted')
    expect(ready).toContain('Submit works, but approval will be refused until these are fixed')
    expect(ready).toContain('Approval will be refused until these are fixed')
  })

  it('is display only: no buttons, no inputs, no live region (it changes on every keystroke)', () => {
    expect(ready).not.toMatch(/<button\b|<input\b|<select\b|<textarea\b|aria-live/)
  })
})
