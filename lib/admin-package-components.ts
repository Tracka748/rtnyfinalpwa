// Pure logic for the components editor of a package draft. No React, no fetch, no Next imports.
//
// Rules this module keeps:
// 1. The save body is ONLY { expected_revision, components }. This module has no knowledge of the text and
//    pricing fields: those travel on their own save path, and the two never share a request.
// 2. The components array is authoritative on the server: anything left out is deleted. So every existing
//    id is always kept, every component always carries its full options list, and an empty list is only
//    ever sent after an explicit confirm.
// 3. Limits mirror the database function and lib/package-validation.ts exactly.

import { isUuid } from '@/lib/catalog-validation'
import { NETWORK_ERROR } from '@/lib/admin-package-ui'
import { PKG_LIMITS, REQUIREMENTS, validateSaveDraft, type Requirement } from '@/lib/package-validation'

export const LIMITS = {
  components: PKG_LIMITS.components, // 30
  label: PKG_LIMITS.slotLabel, // 80
  quantity: PKG_LIMITS.quantityMax, // 99
  notes: PKG_LIMITS.notes, // 500
  options: PKG_LIMITS.options, // 10
} as const

// ---------------------------------------------------------------- model

export interface OptionForm {
  /** React key: the option id when it has one, otherwise a client-made key. */
  key: string
  id: string | null
  catalog_item_id: string
  service_id: string | null
  is_default: boolean
  // Display only. These are never sent.
  item_name: string
  service_title: string | null
  item_status: string | null
  link_status: string | null
  service_status: string | null
  pricing_model: string | null
}

export interface ComponentForm {
  key: string
  id: string | null
  slot_label: string
  requirement: Requirement
  quantity: string
  notes: string
  options: OptionForm[]
}

/** What a picker hands over when the admin chooses an item and (optionally) one of its approved vendor services. */
export interface OptionChoice {
  catalog_item_id: string
  service_id: string | null
  item_name: string
  service_title: string | null
  item_status: string | null
  link_status: string | null
  service_status: string | null
  pricing_model: string | null
}

export const REQUIREMENT_LABEL: Record<Requirement, string> = {
  required: 'Required',
  optional_on: 'Optional, on by default',
  optional_off: 'Optional, off by default',
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/**
 * The `components` array from GET .../versions/<id> -> the form. Each option carries the ids to send and the
 * names and statuses to show. Anything unusable is skipped.
 */
export function componentsFromResponse(raw: unknown): ComponentForm[] {
  const out: ComponentForm[] = []
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!isObj(c) || typeof c.id !== 'string') continue
    const options: OptionForm[] = []
    for (const o of Array.isArray(c.options) ? c.options : []) {
      if (!isObj(o) || typeof o.id !== 'string' || typeof o.catalog_item_id !== 'string') continue
      const item = isObj(o.catalog_item) ? o.catalog_item : null
      const svc = isObj(o.service) ? o.service : null
      options.push({
        key: o.id, id: o.id, catalog_item_id: o.catalog_item_id, service_id: strOrNull(o.service_id),
        is_default: o.is_default === true,
        item_name: str(item?.name) || 'Unnamed item',
        service_title: svc ? str(svc.title) || 'Unnamed service' : null,
        item_status: strOrNull(item?.status), link_status: strOrNull(o.link_status),
        service_status: strOrNull(svc?.status), pricing_model: strOrNull(svc?.pricing_model),
      })
    }
    out.push({
      key: c.id, id: c.id, slot_label: str(c.slot_label),
      requirement: (REQUIREMENTS as readonly string[]).includes(str(c.requirement)) ? (c.requirement as Requirement) : 'required',
      quantity: typeof c.quantity === 'number' && Number.isFinite(c.quantity) ? String(c.quantity) : '1',
      notes: str(c.notes), options,
    })
  }
  return out
}

export function cloneComponents(list: readonly ComponentForm[]): ComponentForm[] {
  return list.map(c => ({ ...c, options: c.options.map(o => ({ ...o })) }))
}

// ---------------------------------------------------------------- edits (each returns a new list)

const mapComponent = (list: readonly ComponentForm[], key: string, f: (c: ComponentForm) => ComponentForm): ComponentForm[] =>
  list.map(c => (c.key === key ? f(c) : c))

export const canAddComponent = (list: readonly ComponentForm[]): boolean => list.length < LIMITS.components

export function addComponent(list: readonly ComponentForm[], key: string): ComponentForm[] {
  if (!canAddComponent(list)) return [...list]
  return [...list, { key, id: null, slot_label: '', requirement: 'required', quantity: '1', notes: '', options: [] }]
}

export const removeComponent = (list: readonly ComponentForm[], key: string): ComponentForm[] => list.filter(c => c.key !== key)

function swap<T>(items: readonly T[], index: number, dir: 'up' | 'down'): T[] {
  const to = dir === 'up' ? index - 1 : index + 1
  if (index < 0 || to < 0 || to >= items.length) return [...items]
  const next = [...items]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

export const moveComponent = (list: readonly ComponentForm[], key: string, dir: 'up' | 'down'): ComponentForm[] =>
  swap(list, list.findIndex(c => c.key === key), dir)

export function updateComponent(
  list: readonly ComponentForm[], key: string,
  patch: Partial<Pick<ComponentForm, 'slot_label' | 'requirement' | 'quantity' | 'notes'>>
): ComponentForm[] {
  return mapComponent(list, key, c => ({ ...c, ...patch }))
}

export const canAddOption = (c: ComponentForm): boolean => c.options.length < LIMITS.options

/** The first option of a component becomes its default, so a component is never left without one by accident. */
export function addOption(list: readonly ComponentForm[], componentKey: string, optionKey: string, choice: OptionChoice): ComponentForm[] {
  return mapComponent(list, componentKey, c => {
    if (!canAddOption(c)) return c
    return { ...c, options: [...c.options, { key: optionKey, id: null, is_default: c.options.length === 0, ...choice }] }
  })
}

/** Removing the default promotes the first remaining option, so the one-default rule is not broken by a click. */
export function removeOption(list: readonly ComponentForm[], componentKey: string, optionKey: string): ComponentForm[] {
  return mapComponent(list, componentKey, c => {
    const hadDefault = c.options.some(o => o.key === optionKey && o.is_default)
    const options = c.options.filter(o => o.key !== optionKey).map(o => ({ ...o }))
    if (hadDefault && options.length > 0) options[0].is_default = true
    return { ...c, options }
  })
}

export function setDefaultOption(list: readonly ComponentForm[], componentKey: string, optionKey: string): ComponentForm[] {
  return mapComponent(list, componentKey, c => ({ ...c, options: c.options.map(o => ({ ...o, is_default: o.key === optionKey })) }))
}

export function moveOption(list: readonly ComponentForm[], componentKey: string, optionKey: string, dir: 'up' | 'down'): ComponentForm[] {
  return mapComponent(list, componentKey, c => ({ ...c, options: swap(c.options, c.options.findIndex(o => o.key === optionKey), dir) }))
}

/** Swap the item or vendor of an option in place: its id and default flag stay, so the server updates it rather than recreating it. */
export function changeOption(list: readonly ComponentForm[], componentKey: string, optionKey: string, choice: OptionChoice): ComponentForm[] {
  return mapComponent(list, componentKey, c => ({ ...c, options: c.options.map(o => (o.key === optionKey ? { ...o, ...choice } : o)) }))
}

// ---------------------------------------------------------------- validation

export type IssueField = 'list' | 'slot_label' | 'quantity' | 'notes' | 'options' | 'default' | 'item' | 'service' | 'duplicate' | 'vendor'
/**
 * save: the server would refuse this save. submit / approve: it saves fine but the draft cannot be submitted /
 * approved until fixed. null: shown for information only.
 */
export type Blocks = 'save' | 'submit' | 'approve' | null

export interface Issue {
  componentKey: string | null
  optionKey: string | null
  field: IssueField
  blocks: Blocks
  message: string
}

export const NO_VENDOR_MESSAGE =
  'No vendor chosen yet. Customers will see "Price on request", no vendor is notified, and your team has to arrange this item.'

const issue = (componentKey: string | null, optionKey: string | null, field: IssueField, blocks: Blocks, message: string): Issue =>
  ({ componentKey, optionKey, field, blocks, message })

const canonNum = (s: string): string => {
  const t = s.trim()
  return t !== '' && Number.isFinite(Number(t)) ? String(Number(t)) : t
}

/** Every problem and warning in the list. Limits are the database's: 30 components, 80-character names, 1 to 99, 500, 10 options. */
export function findIssues(list: readonly ComponentForm[]): Issue[] {
  const out: Issue[] = []
  if (list.length > LIMITS.components) out.push(issue(null, null, 'list', 'save', `A package can have at most ${LIMITS.components} package items.`))
  if (list.length === 0) out.push(issue(null, null, 'list', 'submit', 'A package needs at least one package item before it can be submitted.'))

  for (const c of list) {
    const label = c.slot_label.trim()
    if (!label) out.push(issue(c.key, null, 'slot_label', 'save', 'Give this package item a name.'))
    else if (label.length > LIMITS.label) out.push(issue(c.key, null, 'slot_label', 'save', `The name can be at most ${LIMITS.label} characters.`))

    const q = c.quantity.trim()
    if (!/^\d+$/.test(q) || Number(q) < 1 || Number(q) > LIMITS.quantity) {
      out.push(issue(c.key, null, 'quantity', 'save', `Quantity must be a whole number from 1 to ${LIMITS.quantity}.`))
    }
    if (c.notes.trim().length > LIMITS.notes) out.push(issue(c.key, null, 'notes', 'save', `Notes can be at most ${LIMITS.notes} characters.`))

    if (c.options.length > LIMITS.options) out.push(issue(c.key, null, 'options', 'save', `A package item can have at most ${LIMITS.options} items and vendors.`))
    if (c.options.length === 0) {
      out.push(issue(c.key, null, 'options', 'submit', 'Add at least one item and vendor. Every package item needs one before the draft can be submitted.'))
    } else {
      const defaults = c.options.filter(o => o.is_default).length
      if (defaults === 0) out.push(issue(c.key, null, 'default', 'submit', 'Choose a default item and vendor. Every package item needs exactly one.'))
      if (defaults > 1) out.push(issue(c.key, null, 'default', 'save', 'Only one item and vendor can be the default.'))
    }

    const seen = new Set<string>()
    for (const o of c.options) {
      if (!isUuid(o.catalog_item_id)) out.push(issue(c.key, o.key, 'item', 'save', 'Choose an item.'))
      if (o.service_id !== null && !isUuid(o.service_id)) out.push(issue(c.key, o.key, 'service', 'save', 'Choose a valid vendor service.'))

      // The database checks these when the draft is approved (and again when a customer requests it), not when it is saved.
      if (isUuid(o.catalog_item_id) && o.item_status !== 'active') {
        out.push(issue(c.key, o.key, 'item', 'approve', 'This item is not active, so the draft cannot be approved.'))
      }
      if (o.service_id === null) {
        out.push(issue(c.key, o.key, 'vendor', null, NO_VENDOR_MESSAGE))
      } else {
        if (o.link_status !== 'approved') out.push(issue(c.key, o.key, 'service', 'approve', 'This vendor service is not an approved fulfilment of the item, so the draft cannot be approved.'))
        if (o.service_status !== 'active') out.push(issue(c.key, o.key, 'service', 'approve', 'This vendor service is not active, so the draft cannot be approved.'))
        if (o.pricing_model === 'bogo' || o.pricing_model === 'perk') {
          out.push(issue(c.key, o.key, 'service', 'approve', 'Promotional services cannot be package items.'))
        }
      }

      const pair = `${o.catalog_item_id}:${o.service_id ?? ''}`
      if (seen.has(pair)) out.push(issue(c.key, o.key, 'duplicate', null, 'This choice is already listed in this package item.'))
      seen.add(pair)
    }
  }
  return out
}

export const blocksSave = (issues: readonly Issue[]): Issue[] => issues.filter(i => i.blocks === 'save')

/** What still stands between this draft and review: the messages that block submit or approve. */
export const readinessMessages = (issues: readonly Issue[]): string[] =>
  [...new Set(issues.filter(i => i.blocks === 'submit' || i.blocks === 'approve').map(i => i.message))]

export const issuesFor = (issues: readonly Issue[], componentKey: string, optionKey: string | null = null): Issue[] =>
  issues.filter(i => i.componentKey === componentKey && i.optionKey === optionKey)

// ---------------------------------------------------------------- the save body

export interface ComponentsOptionBody { id?: string; catalog_item_id: string; service_id: string | null; is_default: boolean }
export interface ComponentsComponentBody {
  id?: string
  slot_label: string
  requirement: Requirement
  quantity: number
  notes: string | null
  options: ComponentsOptionBody[]
}
export interface ComponentsBody { expected_revision: number; components: ComponentsComponentBody[] }

export const EMPTY_CONFIRM =
  'This removes every package item from the draft. A draft with no package items cannot be submitted. Confirm to continue.'

export type BuildResult =
  | { ok: true; body: ComponentsBody }
  | { ok: false; reason: 'invalid' | 'confirm_empty'; error: string }

/**
 * The only function that builds a components save. Existing ids are always sent, every component carries its
 * whole options list, and the body has exactly two keys. An empty list is refused unless `confirmEmpty` is true,
 * because sending [] deletes every component on the server.
 */
export function buildComponentsBody(list: readonly ComponentForm[], revision: number, opts: { confirmEmpty?: boolean } = {}): BuildResult {
  const blocking = blocksSave(findIssues(list))
  if (blocking.length > 0) return { ok: false, reason: 'invalid', error: blocking[0].message }
  if (list.length === 0 && opts.confirmEmpty !== true) return { ok: false, reason: 'confirm_empty', error: EMPTY_CONFIRM }

  const components: ComponentsComponentBody[] = list.map(c => ({
    ...(c.id ? { id: c.id } : {}),
    slot_label: c.slot_label.trim(),
    requirement: c.requirement,
    quantity: Number(c.quantity.trim()),
    notes: c.notes.trim() || null,
    options: c.options.map(o => ({
      ...(o.id ? { id: o.id } : {}),
      catalog_item_id: o.catalog_item_id,
      service_id: o.service_id,
      is_default: o.is_default,
    })),
  }))
  const body: ComponentsBody = { expected_revision: revision, components }

  // The server's own validator has the last word, so the browser and the server cannot disagree.
  const v = validateSaveDraft(body)
  return v.ok ? { ok: true, body } : { ok: false, reason: 'invalid', error: v.error }
}

// ---------------------------------------------------------------- change summary

export interface ChangeSummary {
  addedComponents: number
  removedComponents: number
  changedComponents: number
  reordered: boolean
  optionsAdded: number
  optionsRemoved: number
  hasChanges: boolean
  text: string
}

const optionSig = (o: OptionForm): string => `${o.id ?? ''}|${o.catalog_item_id}|${o.service_id ?? ''}|${o.is_default ? 1 : 0}`

function componentChanged(b: ComponentForm, c: ComponentForm): boolean {
  if (b.slot_label.trim() !== c.slot_label.trim() || b.requirement !== c.requirement) return true
  if (canonNum(b.quantity) !== canonNum(c.quantity) || b.notes.trim() !== c.notes.trim()) return true
  return b.options.length !== c.options.length || b.options.some((o, i) => optionSig(o) !== optionSig(c.options[i]))
}

const itemsAndVendors = (n: number): string => `${n} ${n === 1 ? 'item and vendor' : 'items and vendors'}`

/** "2 added, 1 removed, 1 changed, order changed" for the Save components button. base is the list as last loaded. */
export function summarizeChanges(base: readonly ComponentForm[], current: readonly ComponentForm[]): ChangeSummary {
  const baseById = new Map(base.filter(b => b.id).map(b => [b.id as string, b]))
  const currentIds = new Set(current.filter(c => c.id).map(c => c.id as string))

  const added = current.filter(c => !c.id || !baseById.has(c.id)).length
  const removed = base.filter(b => b.id && !currentIds.has(b.id)).length

  let changed = 0
  let optionsAdded = 0
  let optionsRemoved = 0
  for (const c of current) {
    const b = c.id ? baseById.get(c.id) : undefined
    if (!b) continue
    if (componentChanged(b, c)) changed++
    const baseOptionIds = new Set(b.options.filter(o => o.id).map(o => o.id as string))
    const currentOptionIds = new Set(c.options.filter(o => o.id).map(o => o.id as string))
    optionsAdded += c.options.filter(o => !o.id || !baseOptionIds.has(o.id)).length
    optionsRemoved += b.options.filter(o => o.id && !currentOptionIds.has(o.id)).length
  }

  const keptBase = base.filter(b => b.id && currentIds.has(b.id)).map(b => b.id)
  const keptCurrent = current.filter(c => c.id && baseById.has(c.id)).map(c => c.id)
  const reordered = keptBase.some((id, i) => id !== keptCurrent[i])

  const parts: string[] = []
  if (added) parts.push(`${added} added`)
  if (removed) parts.push(`${removed} removed`)
  if (changed) parts.push(`${changed} changed`)
  if (reordered) parts.push('order changed')
  if (optionsAdded) parts.push(`${itemsAndVendors(optionsAdded)} added`)
  if (optionsRemoved) parts.push(`${itemsAndVendors(optionsRemoved)} removed`)

  return {
    addedComponents: added, removedComponents: removed, changedComponents: changed, reordered, optionsAdded, optionsRemoved,
    hasChanges: parts.length > 0, text: parts.length > 0 ? parts.join(', ') : 'No changes',
  }
}

// ---------------------------------------------------------------- comparing with the server

/**
 * The list as the server stores it, as one string: component ids and order, name, requirement, quantity and notes,
 * and each option's id, item, vendor and default flag in order. Display-only fields and client keys are ignored,
 * and so are spacing and number formatting.
 */
export function componentsKey(list: readonly ComponentForm[]): string {
  return JSON.stringify(list.map(c => [
    c.id, c.slot_label.trim(), c.requirement, canonNum(c.quantity), c.notes.trim(),
    c.options.map(o => [o.id, o.catalog_item_id, o.service_id, o.is_default]),
  ]))
}

export const sameComponents = (a: readonly ComponentForm[], b: readonly ComponentForm[]): boolean =>
  componentsKey(a) === componentsKey(b)

/**
 * After any refetch caused by a 409 (on either save path), what the components editor must do.
 * - 'unchanged': the server's list is exactly the base this editor started from, so a waiting (or just
 *   refused) components save may go ahead with the refetched revision.
 * - 'replace': the server's list changed, and either there is nothing unsaved here, or the server already holds
 *   exactly the list shown here. Adopt the server's list as the new base; nothing is lost.
 * - 'conflict': the server's list changed to something other than the list shown here, and there are unsaved
 *   changes here: cancel any waiting components save and show the conflict choice. A list built on the old base
 *   must never be sent: the array is authoritative and would delete what the other person added.
 */
export type RefetchAction = 'unchanged' | 'replace' | 'conflict'

export function componentsAfterRefetch(
  base: readonly ComponentForm[], current: readonly ComponentForm[], server: readonly ComponentForm[]
): RefetchAction {
  if (sameComponents(server, base)) return 'unchanged'
  if (sameComponents(server, current)) return 'replace'
  return sameComponents(current, base) ? 'replace' : 'conflict'
}

// ---------------------------------------------------------------- conflicts

export const USE_THEIRS_NOTE =
  'Use theirs discards your unsaved package item changes. Copy your list first if you want to keep it.'
export const KEEP_MINE_WARNING =
  'Keep mine replaces the package items saved by the other person with your list. Their changes to package items will be lost.'

/** The unsaved list as plain text, so it can be selected and copied while a conflict is shown. */
export function componentsAsText(list: readonly ComponentForm[]): string {
  if (list.length === 0) return '(no package items)'
  return list.map((c, i) => {
    const head = `${i + 1}. ${c.slot_label.trim() || '(no name)'} (${REQUIREMENT_LABEL[c.requirement]}${canonNum(c.quantity) !== '1' ? `, ×${c.quantity.trim()}` : ''})`
    const lines = [head]
    if (c.notes.trim()) lines.push(`   Notes: ${c.notes.trim()}`)
    for (const o of c.options) {
      const vendor = o.service_title ?? 'No vendor chosen yet'
      lines.push(`   - ${o.item_name} · ${vendor}${o.is_default ? ' (default)' : ''}`)
    }
    return lines.join('\n')
  }).join('\n')
}

/**
 * "Keep mine" after a conflict: your list, made safe to send against the server's current list. A component or
 * option the server no longer has loses its id, so it is created again instead of being rejected as foreign.
 * Ids the server still has are kept, so those rows are updated in place.
 */
export function rebaseMine(mine: readonly ComponentForm[], theirs: readonly ComponentForm[]): ComponentForm[] {
  const theirById = new Map(theirs.filter(t => t.id).map(t => [t.id as string, t]))
  return mine.map(c => {
    const t = c.id ? theirById.get(c.id) : undefined
    if (!t) {
      return { ...c, id: null, options: c.options.map(o => ({ ...o, id: null })) }
    }
    const theirOptionIds = new Set(t.options.filter(o => o.id).map(o => o.id as string))
    return { ...c, options: c.options.map(o => ({ ...o, id: o.id && theirOptionIds.has(o.id) ? o.id : null })) }
  })
}

/** "Use theirs": the server's list as the working list. */
export const takeTheirs = (theirs: readonly ComponentForm[]): ComponentForm[] => cloneComponents(theirs)

// ---------------------------------------------------------------- errors

export const COMPONENTS_GENERIC = 'Something went wrong. Try again.'
export const COMPONENTS_CONFLICT = 'The package items were changed somewhere else. Your list is kept below.'

/** status null means the request never reached the server. Fixed text, except a short server message on 400. */
export function componentsError(status: number | null, body: unknown): string {
  if (status === null) return NETWORK_ERROR
  if (status === 409) return COMPONENTS_CONFLICT
  if (status === 401 || status === 403) return 'You do not have permission to edit this draft.'
  if (status === 404) return 'This draft no longer exists.'
  if (status === 400) {
    const raw = isObj(body) ? body.error : undefined
    const msg = typeof raw === 'string' ? raw.trim() : ''
    return msg && msg.length <= 200 ? msg : COMPONENTS_GENERIC
  }
  return COMPONENTS_GENERIC
}
