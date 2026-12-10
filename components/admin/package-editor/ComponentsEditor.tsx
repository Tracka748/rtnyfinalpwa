'use client'

// The editable "What is included" list of a draft. It only edits the list it is given and hands every change to
// onChange; it never sends anything. Saving is explicit: Save components calls onSave, and the page builds and
// sends the body when the save queue starts it.

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  EMPTY_CONFIRM, LIMITS, REQUIREMENT_LABEL, addComponent, addOption, blocksSave, canAddComponent,
  canAddOption, changeOption, findIssues, issuesFor, moveComponent, moveOption, removeComponent, removeOption,
  setDefaultOption, summarizeChanges, updateComponent,
  type ComponentForm, type Issue, type IssueField, type OptionChoice, type OptionForm,
} from '@/lib/admin-package-components'
import { REQUIREMENTS, type Requirement } from '@/lib/package-validation'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { AREA, BTN_OUTLINE, BTN_PRIMARY, CARD, ERR, FIELD, H2, HINT, LABEL, RADIO } from './fields'
import { ItemPicker } from './ItemPicker'

interface Props {
  /** The working list, as the admin is editing it. */
  list: ComponentForm[]
  /** The list as last loaded from the server: the Save button summarises the difference. */
  base: ComponentForm[]
  /** Nothing can be edited or saved: a save is waiting or running, a conflict is open, or the list must be reloaded. */
  locked: boolean
  /** Why it is locked, shown above the list. */
  lockedReason: string | null
  /** A save of this list is running. */
  saving: boolean
  /** The last save result, or that the save is waiting its turn. */
  status: { text: string; error: boolean } | null
  onChange: (next: ComponentForm[]) => void
  /** confirmEmpty is true only after the admin confirmed saving an empty list. */
  onSave: (confirmEmpty: boolean) => void
}

type PickerState = { mode: 'add'; componentKey: string } | { mode: 'change'; componentKey: string; optionKey: string } | null

const WARN = `${SECONDARY} break-words text-yellow-300`
const ROW_ACTIONS = 'flex flex-wrap gap-2'
const isRequirement = (v: string): v is Requirement => (REQUIREMENTS as readonly string[]).includes(v)
const componentName = (c: ComponentForm): string => c.slot_label.trim() || 'this package item'
// Screen reader names for the move, change and remove buttons, in the words the admin sees.
const componentAria = (c: ComponentForm): string => (c.slot_label.trim() ? `package item ${c.slot_label.trim()}` : 'this package item')
const optionName = (o: OptionForm): string => `item and vendor ${o.item_name}, ${o.service_title ?? 'no vendor'}`

function IssueList({ items, id }: { items: Issue[]; id?: string }) {
  if (items.length === 0) return null
  return (
    <ul id={id} className="space-y-1">
      {items.map((i, n) => (
        <li key={`${i.field}-${n}`} className={i.blocks === 'save' ? ERR : WARN}>{i.message}</li>
      ))}
    </ul>
  )
}

export function ComponentsEditor({ list, base, locked, lockedReason, saving, status, onChange, onSave }: Props) {
  const uid = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [picker, setPicker] = useState<PickerState>(null)
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  // Focus: opening the remove-all confirm moves to its Cancel; Cancel returns to Save components.
  const saveRef = useRef<HTMLButtonElement>(null)
  const emptyCancelRef = useRef<HTMLButtonElement>(null)
  const backToSave = useRef(false)
  useEffect(() => {
    if (confirmEmpty) emptyCancelRef.current?.focus()
    else if (backToSave.current) { backToSave.current = false; saveRef.current?.focus() }
  }, [confirmEmpty])

  // Client keys for new rows come from a counter, never from the clock or randomness, and skip any key in use.
  const seq = useRef(0)
  function nextKey(prefix: 'new' | 'o-new'): string {
    const taken = new Set(list.flatMap(c => [c.key, ...c.options.map(o => o.key)]))
    let key: string
    do { key = `${prefix}-${++seq.current}` } while (taken.has(key))
    return key
  }

  const issues = useMemo(() => findIssues(list), [list])
  const summary = useMemo(() => summarizeChanges(base, list), [base, list])
  const saveBlock = blocksSave(issues)
  const listIssues = issues.filter(i => i.componentKey === null)

  // Every edit goes through here, so nothing changes while locked.
  function apply(f: (l: ComponentForm[]) => ComponentForm[]) {
    if (locked) return
    setConfirmEmpty(false)
    onChange(f(list))
  }

  // A picker left open when the list locks (a conflict arrived, a save started) is closed, and its choice ignored.
  useEffect(() => { if (locked) { setPicker(null); setConfirmEmpty(false) } }, [locked])

  useEffect(() => {
    if (focusKey === null) return
    document.getElementById(`${uid}-${focusKey}-name`)?.focus()
    setFocusKey(null)
  }, [focusKey, uid])

  function add() {
    const key = nextKey('new')
    apply(l => addComponent(l, key))
    setFocusKey(key)
  }

  function remove(key: string) {
    apply(l => removeComponent(l, key))
    headingRef.current?.focus()
  }

  function choose(choice: OptionChoice) {
    const p = picker
    setPicker(null)
    if (!p || locked) return
    if (p.mode === 'add') {
      const key = nextKey('o-new')
      apply(l => addOption(l, p.componentKey, key, choice))
    } else {
      apply(l => changeOption(l, p.componentKey, p.optionKey, choice))
    }
  }

  function save() {
    if (locked || !summary.hasChanges || saveBlock.length > 0) return
    if (list.length === 0) { setConfirmEmpty(true); return }
    onSave(false)
  }

  const pickerComponent = picker ? list.find(c => c.key === picker.componentKey) : undefined
  const pickerOption = picker?.mode === 'change' ? pickerComponent?.options.find(o => o.key === picker.optionKey) : undefined
  const pickerTitle = !pickerComponent
    ? ''
    : pickerOption
      ? `Change ${pickerOption.item_name} in ${componentName(pickerComponent)}`
      : `Add an item and vendor to ${componentName(pickerComponent)}`

  const saveReasonId = `${uid}-save-reason`
  const saveReason = summary.hasChanges && saveBlock.length > 0 ? `Fix this first: ${saveBlock[0].message}` : null
  const canSave = !locked && summary.hasChanges && saveBlock.length === 0

  return (
    <section className={`${CARD} space-y-4`} aria-label="What is included">
      <h2 ref={headingRef} tabIndex={-1} className={H2}>What is included</h2>
      <p className={`${SECONDARY} max-w-prose break-words text-[#7DD8E8]`}>
        Each package item is one thing the package includes, with the items and vendors a customer can choose from. Changes
        here are saved only when you press Save package items, separately from the text above.
      </p>

      {locked && lockedReason && <p className={WARN}>{lockedReason}</p>}

      <IssueList items={listIssues} />

      {list.length === 0 ? (
        <p className={`${BODY} text-[#7DD8E8]`}>Nothing is included yet. Add a package item to start.</p>
      ) : (
        <ol className="space-y-4">
          {list.map((c, index) => (
            <ComponentCard
              key={c.key} item={c} idBase={`${uid}-${c.key}`} index={index} count={list.length}
              issues={issues.filter(i => i.componentKey === c.key)} locked={locked} apply={apply}
              onRemove={() => remove(c.key)}
              onAddOption={() => setPicker({ mode: 'add', componentKey: c.key })}
              onChangeOption={optionKey => setPicker({ mode: 'change', componentKey: c.key, optionKey })}
            />
          ))}
        </ol>
      )}

      <div className="space-y-2">
        <button type="button" className={BTN_OUTLINE} disabled={locked || !canAddComponent(list)} onClick={add}>
          Add package item
        </button>
        {!canAddComponent(list) && <p className={HINT}>A package can have at most {LIMITS.components} package items.</p>}
      </div>

      <div className={`space-y-3 border-t ${CARD_BORDER} pt-4`}>
        {confirmEmpty ? (
          <div className="space-y-3">
            <p className={WARN}>{EMPTY_CONFIRM}</p>
            <div className={ROW_ACTIONS}>
              <button
                type="button" className={BTN_OUTLINE} disabled={locked}
                onClick={() => { setConfirmEmpty(false); onSave(true) }}
              >
                Remove all package items
              </button>
              <button
                type="button" className={BTN_OUTLINE} ref={emptyCancelRef}
                onClick={() => { backToSave.current = true; setConfirmEmpty(false) }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button" className={BTN_PRIMARY} ref={saveRef} disabled={!canSave} onClick={save}
              aria-describedby={saveReason ? saveReasonId : undefined}
            >
              {saving ? 'Saving package items…' : summary.hasChanges ? `Save package items (${summary.text})` : 'Save package items'}
            </button>
            {saveReason && <p id={saveReasonId} className={ERR}>{saveReason}</p>}
          </div>
        )}
        <div aria-live="polite">
          {status && <p className={status.error ? ERR : `${BODY} break-words text-[#59FFA0]`}>{status.text}</p>}
        </div>
      </div>

      <ItemPicker open={picker !== null && !locked} title={pickerTitle} onClose={() => setPicker(null)} onChoose={choose} />
    </section>
  )
}

interface CardProps {
  item: ComponentForm
  idBase: string
  index: number
  count: number
  /** Every issue for this component and its options. */
  issues: Issue[]
  locked: boolean
  apply: (f: (l: ComponentForm[]) => ComponentForm[]) => void
  onRemove: () => void
  onAddOption: () => void
  onChangeOption: (optionKey: string) => void
}

function ComponentCard({ item: c, idBase, index, count, issues, locked, apply, onRemove, onAddOption, onChangeOption }: CardProps) {
  const [confirming, setConfirming] = useState(false)
  // Focus: opening the remove confirm moves to its Cancel; Cancel returns to Remove.
  const removeRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const backToRemove = useRef(false)
  useEffect(() => {
    if (confirming) cancelRef.current?.focus()
    else if (backToRemove.current) { backToRemove.current = false; removeRef.current?.focus() }
  }, [confirming])
  const name = componentAria(c)
  const own = issuesFor(issues, c.key)
  const on = (fields: IssueField[]) => own.filter(i => fields.includes(i.field))
  const ids = { name: `${idBase}-name`, req: `${idBase}-req`, qty: `${idBase}-qty`, notes: `${idBase}-notes` }
  const errId = (f: string) => `${idBase}-${f}-issues`
  const described = (f: string, list: Issue[]) => (list.length > 0 ? errId(f) : undefined)

  const nameIssues = on(['slot_label'])
  const qtyIssues = on(['quantity'])
  const notesIssues = on(['notes'])
  const optionIssues = on(['options', 'default'])

  const edit = (patch: Partial<Pick<ComponentForm, 'slot_label' | 'requirement' | 'quantity' | 'notes'>>) =>
    apply(l => updateComponent(l, c.key, patch))

  return (
    <li className={`space-y-4 rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
      <div className="space-y-3">
        <h3 className={`break-words ${BODY} font-semibold text-white`}>
          {index + 1}. {c.slot_label.trim() || 'New package item'}
        </h3>
        <div className={ROW_ACTIONS}>
          <button
            type="button" className={`${BTN_OUTLINE} min-w-[44px]`} disabled={locked || index === 0}
            aria-label={`Move ${name} up`} onClick={() => apply(l => moveComponent(l, c.key, 'up'))}
          >
            <span aria-hidden="true">↑</span>
          </button>
          <button
            type="button" className={`${BTN_OUTLINE} min-w-[44px]`} disabled={locked || index === count - 1}
            aria-label={`Move ${name} down`} onClick={() => apply(l => moveComponent(l, c.key, 'down'))}
          >
            <span aria-hidden="true">↓</span>
          </button>
          {!confirming && (
            <button
              type="button" className={BTN_OUTLINE} ref={removeRef} disabled={locked} aria-label={`Remove ${name}`}
              onClick={() => setConfirming(true)}
            >
              Remove
            </button>
          )}
        </div>
        {confirming && (
          <div className="space-y-3">
            <p className={WARN}>
              Remove {c.slot_label.trim() ? `“${c.slot_label.trim()}”` : 'this package item'}
              {c.options.length > 0 ? ` and its ${c.options.length === 1 ? 'item and vendor' : `${c.options.length} items and vendors`}` : ''}?
              {' '}This happens when you save package items.
            </p>
            <div className={ROW_ACTIONS}>
              <button type="button" className={BTN_OUTLINE} disabled={locked} onClick={() => { setConfirming(false); onRemove() }}>
                Remove
              </button>
              <button
                type="button" className={BTN_OUTLINE} ref={cancelRef}
                onClick={() => { backToRemove.current = true; setConfirming(false) }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor={ids.name} className={LABEL}>Name</label>
        <input
          id={ids.name} value={c.slot_label} onChange={e => edit({ slot_label: e.target.value })} maxLength={LIMITS.label}
          disabled={locked} autoComplete="off" placeholder="For example: Cake" aria-invalid={nameIssues.length > 0 ? true : undefined}
          aria-describedby={described('name', nameIssues)} className={FIELD}
        />
        <p className={HINT}>{c.slot_label.length} of {LIMITS.label} characters</p>
        <IssueList id={errId('name')} items={nameIssues} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <label htmlFor={ids.req} className={LABEL}>Requirement</label>
          <select
            id={ids.req} value={c.requirement} disabled={locked}
            onChange={e => { if (isRequirement(e.target.value)) edit({ requirement: e.target.value }) }} className={FIELD}
          >
            {REQUIREMENTS.map(r => <option key={r} value={r}>{REQUIREMENT_LABEL[r]}</option>)}
          </select>
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor={ids.qty} className={LABEL}>Quantity</label>
          <input
            id={ids.qty} value={c.quantity} onChange={e => edit({ quantity: e.target.value })} inputMode="numeric" maxLength={2}
            disabled={locked} autoComplete="off" aria-invalid={qtyIssues.length > 0 ? true : undefined}
            aria-describedby={described('qty', qtyIssues)} className={FIELD}
          />
          <IssueList id={errId('qty')} items={qtyIssues} />
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor={ids.notes} className={LABEL}>Notes (optional)</label>
        <textarea
          id={ids.notes} value={c.notes} onChange={e => edit({ notes: e.target.value })} rows={3} maxLength={LIMITS.notes}
          disabled={locked} aria-invalid={notesIssues.length > 0 ? true : undefined}
          aria-describedby={described('notes', notesIssues)} className={AREA}
        />
        <p className={HINT}>{c.notes.length} of {LIMITS.notes} characters</p>
        <IssueList id={errId('notes')} items={notesIssues} />
      </div>

      <fieldset className="min-w-0 space-y-3">
        <legend className={LABEL}>Items and vendors</legend>
        <p className={HINT}>Customers choose one of these. The selected one is the default.</p>
        <IssueList items={optionIssues} />

        {c.options.length > 0 && (
          <ul className="space-y-3">
            {c.options.map((o, i) => (
              <OptionRow
                key={o.key} option={o} index={i} count={c.options.length} radioName={`${idBase}-default`}
                issues={issuesFor(issues, c.key, o.key)} locked={locked}
                onDefault={() => apply(l => setDefaultOption(l, c.key, o.key))}
                onMove={dir => apply(l => moveOption(l, c.key, o.key, dir))}
                onChange={() => onChangeOption(o.key)}
                onRemove={() => apply(l => removeOption(l, c.key, o.key))}
              />
            ))}
          </ul>
        )}

        <button type="button" className={BTN_OUTLINE} disabled={locked || !canAddOption(c)} onClick={onAddOption}>
          Add item and vendor
        </button>
        {!canAddOption(c) && <p className={HINT}>A package item can have at most {LIMITS.options} items and vendors.</p>}
      </fieldset>
    </li>
  )
}

interface OptionRowProps {
  option: OptionForm
  index: number
  count: number
  radioName: string
  issues: Issue[]
  locked: boolean
  onDefault: () => void
  onMove: (dir: 'up' | 'down') => void
  onChange: () => void
  onRemove: () => void
}

function OptionRow({ option: o, index, count, radioName, issues, locked, onDefault, onMove, onChange, onRemove }: OptionRowProps) {
  const name = optionName(o)
  return (
    <li className={`space-y-2 rounded-lg border ${CARD_BORDER} p-3`}>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
        <input type="radio" name={radioName} checked={o.is_default} onChange={onDefault} disabled={locked} className={RADIO} />
        <span className="min-w-0">
          <span className={`block break-words ${BODY} text-white`}>{o.item_name}</span>
          <span className={`block break-words ${SECONDARY} ${o.service_title !== null ? 'text-[#7DD8E8]' : 'text-yellow-300'}`}>
            {o.service_title ?? 'No vendor chosen yet'}
          </span>
          {o.is_default && <span className={`block ${SECONDARY} text-[#59FFA0]`}>Default</span>}
        </span>
      </label>

      <div className={ROW_ACTIONS}>
        <button
          type="button" className={`${BTN_OUTLINE} min-w-[44px]`} disabled={locked || index === 0}
          aria-label={`Move ${name} up`} onClick={() => onMove('up')}
        >
          <span aria-hidden="true">↑</span>
        </button>
        <button
          type="button" className={`${BTN_OUTLINE} min-w-[44px]`} disabled={locked || index === count - 1}
          aria-label={`Move ${name} down`} onClick={() => onMove('down')}
        >
          <span aria-hidden="true">↓</span>
        </button>
        <button type="button" className={BTN_OUTLINE} disabled={locked} aria-label={`Change ${name}`} onClick={onChange}>
          Change
        </button>
        <button type="button" className={BTN_OUTLINE} disabled={locked} aria-label={`Remove ${name}`} onClick={onRemove}>
          Remove
        </button>
      </div>

      <IssueList items={issues} />
    </li>
  )
}
