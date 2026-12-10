// Pure helpers for the draft editor page: reading the API responses and describing fields as text.
// No React, no fetch. Every value read from a response is checked, never trusted.

import { FIELD_KEYS, FIELD_LABELS, pricingKey, type FieldKey, type FormState } from '@/lib/admin-package-editor'

export const EDITOR_EXPLAINER =
  '"Start a new draft" on a live package creates a new draft. It does not change the live page: customers keep seeing the live version until an admin approves this draft. Reservations already made keep the snapshot they were made with.'

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  in_review: 'In review',
  needs_changes: 'Changes requested',
  approved: 'Approved',
  superseded: 'Replaced by a newer version',
}
export const statusLabel = (s: string): string => STATUS_LABEL[s] ?? 'Unknown status'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export interface VersionHead {
  id: string
  package_id: string
  version_number: number
  status: string
  revision: number
  title: string
  review_note: string | null
}
export interface OptionView { id: string; name: string; service: string | null; is_default: boolean }
export interface ComponentView {
  id: string
  slot_label: string
  requirement: string
  quantity: number
  notes: string | null
  options: OptionView[]
}
export interface EventView {
  id: string
  action: string
  from_status: string | null
  to_status: string | null
  note: string | null
  created_at: string
}
export interface VersionDoc {
  /** The raw version object, passed to formFromVersion. */
  version: Record<string, unknown>
  head: VersionHead
  editable: boolean
  components: ComponentView[]
  /** The raw list from the response, untouched, for componentsFromResponse (it needs the ids the views drop). */
  rawComponents: unknown[]
  events: EventView[]
}

function parseOption(raw: unknown): OptionView | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null
  const item = isObj(raw.catalog_item) ? raw.catalog_item : null
  const svc = isObj(raw.service) ? raw.service : null
  return {
    id: raw.id,
    name: str(item?.name) || 'Unnamed item',
    service: svc && typeof svc.title === 'string' ? svc.title : null,
    is_default: raw.is_default === true,
  }
}

function parseComponent(raw: unknown): ComponentView | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null
  const options = (Array.isArray(raw.options) ? raw.options : []).map(parseOption).filter((o): o is OptionView => o !== null)
  return {
    id: raw.id,
    slot_label: str(raw.slot_label),
    requirement: str(raw.requirement),
    quantity: typeof raw.quantity === 'number' ? raw.quantity : 1,
    notes: strOrNull(raw.notes),
    options,
  }
}

function parseEvent(raw: unknown): EventView | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.action !== 'string' || typeof raw.created_at !== 'string') return null
  return {
    id: raw.id, action: raw.action, from_status: strOrNull(raw.from_status), to_status: strOrNull(raw.to_status),
    note: strOrNull(raw.note), created_at: raw.created_at,
  }
}

/** GET /api/v1/admin/packages/<id>/versions/<versionId> */
export function parseVersionDoc(json: unknown): VersionDoc | null {
  if (!isObj(json) || json.success !== true || !isObj(json.data)) return null
  const d = json.data
  const v = d.version
  if (!isObj(v) || typeof v.id !== 'string' || typeof v.package_id !== 'string' || typeof v.status !== 'string') return null
  if (typeof v.revision !== 'number' || !Number.isInteger(v.revision) || v.revision < 1) return null
  if (typeof d.editable !== 'boolean') return null
  return {
    version: v,
    head: {
      id: v.id, package_id: v.package_id, status: v.status, revision: v.revision,
      version_number: typeof v.version_number === 'number' ? v.version_number : 0,
      title: str(v.title), review_note: strOrNull(v.review_note),
    },
    editable: d.editable,
    components: (Array.isArray(d.components) ? d.components : []).map(parseComponent).filter((c): c is ComponentView => c !== null),
    rawComponents: Array.isArray(d.components) ? d.components : [],
    events: (Array.isArray(d.events) ? d.events : []).map(parseEvent).filter((e): e is EventView => e !== null),
  }
}

export interface PackageHead {
  key: string
  occasion: string
  theme_name: string | null
  /** The package's live version id, or null when nothing is live. */
  live_version_id: string | null
  /** version_number of the live version, found in the versions list. Null if nothing is live or it was not listed. */
  live_version_number: number | null
}

/** GET /api/v1/admin/packages/<id> -> { package: { key, occasion, theme_name, live_version_id, ... }, versions: [{ id, version_number, ... }] } */
export function parsePackageHead(json: unknown): PackageHead | null {
  if (!isObj(json) || json.success !== true || !isObj(json.data) || !isObj(json.data.package)) return null
  const p = json.data.package
  if (typeof p.key !== 'string') return null
  const liveId = strOrNull(p.live_version_id)
  const versions = Array.isArray(json.data.versions) ? json.data.versions : []
  const live = liveId ? versions.find(v => isObj(v) && v.id === liveId) : undefined
  return {
    key: p.key,
    occasion: str(p.occasion),
    theme_name: strOrNull(p.theme_name),
    live_version_id: liveId,
    live_version_number: isObj(live) && typeof live.version_number === 'number' ? live.version_number : null,
  }
}

/**
 * What the Approve sheet can say about the live version. If a version is live but its number could not be read
 * (a malformed list), the answer is "unknown" rather than a wrong "first live version".
 */
export function liveVersionInfo(head: PackageHead): { ok: true; number: number | null } | { ok: false } {
  if (head.live_version_id === null) return { ok: true, number: null }
  return head.live_version_number === null ? { ok: false } : { ok: true, number: head.live_version_number }
}

export interface RoutingData {
  category_id: string | null
  curator_id: string | null
  current_category: { id: string; key: string; label: string; active: boolean } | null
  current_curator: { id: string; name: string; eligible: boolean } | null
  categories: { id: string; key: string; label: string }[]
  coordinators: { id: string; name: string }[]
}

/** GET /api/v1/admin/packages/<id>/routing */
export function parseRouting(json: unknown): RoutingData | null {
  if (!isObj(json) || json.success !== true || !isObj(json.data)) return null
  const d = json.data
  const cc = d.current_category
  const cu = d.current_curator
  return {
    category_id: strOrNull(d.category_id),
    curator_id: strOrNull(d.curator_id),
    current_category: isObj(cc) && typeof cc.id === 'string'
      ? { id: cc.id, key: str(cc.key), label: str(cc.label), active: cc.active === true } : null,
    current_curator: isObj(cu) && typeof cu.id === 'string'
      ? { id: cu.id, name: str(cu.name) || 'Staff member', eligible: cu.eligible === true } : null,
    categories: (Array.isArray(d.categories) ? d.categories : [])
      .filter((c): c is Record<string, unknown> => isObj(c) && typeof c.id === 'string')
      .map(c => ({ id: c.id as string, key: str(c.key), label: str(c.label) })),
    coordinators: (Array.isArray(d.coordinators) ? d.coordinators : [])
      .filter((c): c is Record<string, unknown> => isObj(c) && typeof c.id === 'string')
      .map(c => ({ id: c.id as string, name: str(c.name) || 'Staff member' })),
  }
}

/** A field as plain text, for the conflict panel and the unsaved-text notice. */
export function fieldText(form: FormState, k: FieldKey): string {
  if (k !== 'pricing_terms') return form[k].trim() || '(empty)'
  const p = form.pricing
  if (p.mode === 'none') return '(no pricing)'
  const notes = p.notes.map(n => n.trim()).filter(Boolean)
  if (p.mode === 'free_text') return [p.free_text.trim() || '(empty)', ...notes.map(n => `Note: ${n}`)].join('\n')
  const rows: [string, string][] = [
    ['Base price', p.base_price], ['Included guests', p.included_guests], ['Extra guest price', p.extra_guest_price],
    ['Service charge percent', p.service_charge_pct], ['Service charge label', p.service_charge_label],
    ['Deposit', p.deposit_amount], ['Balance due days', p.balance_due_days],
  ]
  return [
    ...rows.filter(([, v]) => v.trim() !== '').map(([l, v]) => `${l}: ${v.trim()}`),
    ...notes.map(n => `Note: ${n}`),
  ].join('\n')
}

/** Fields whose text differs from base: what the admin typed that is not saved. */
export function unsavedFields(base: FormState, form: FormState): { key: FieldKey; label: string; text: string }[] {
  return FIELD_KEYS
    .filter(k => (k === 'pricing_terms' ? pricingKey(base.pricing) !== pricingKey(form.pricing) : base[k].trim() !== form[k].trim()))
    .map(k => ({ key: k, label: FIELD_LABELS[k], text: fieldText(form, k) }))
}

/** "needs_changes" -> "Needs changes" for timeline entries. */
export function actionLabel(action: string): string {
  const s = action.replace(/_/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Event'
}
