// Pure helpers for the catalog pickers on the draft editor. No React, no fetch.
// Sources (verified): GET /api/v1/admin/catalog/items returns { items, has_more, next_offset } at 200 per page;
// GET /api/v1/admin/catalog/items/<id>/services returns { links: [{ id, service_id, status, price_treatment, ...,
// service: { title, price, pricing_model, status, owner_type, owner_name, ... } | null }] }.

import type { OptionChoice } from '@/lib/admin-package-components'
import { formatUsd } from '@/lib/package-page-format'

export const ITEM_TYPE_LABEL: Record<string, string> = {
  decoration: 'Decoration', venue: 'Venue', entertainment: 'Entertainment', activity: 'Activity',
  food: 'Food', favor: 'Favor', other: 'Other',
}

/** The items route allows offsets up to 10000 at 200 per page. */
export const MAX_ITEM_PAGES = 50

export interface PickerItem {
  id: string
  name: string
  item_type: string
  image_url: string | null
  status: string
  approved_link_count: number
}

export interface PickerService {
  link_id: string
  service_id: string
  title: string
  price: number | null
  pricing_model: string | null
  service_status: string
  link_status: string
  price_treatment: string | null
  owner_name: string | null
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** GET /api/v1/admin/catalog/items?status=active[&offset=n] -> one page. Null for any other shape. */
export function parseItemsPage(json: unknown): { items: PickerItem[]; nextOffset: number | null } | null {
  if (!isObj(json) || json.success !== true || !isObj(json.data) || !Array.isArray(json.data.items)) return null
  const items = json.data.items.flatMap((raw): PickerItem[] => {
    if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return []
    return [{
      id: raw.id, name: raw.name, item_type: str(raw.item_type) || 'other', image_url: strOrNull(raw.image_url),
      status: str(raw.status),
      approved_link_count: typeof raw.approved_link_count === 'number' ? raw.approved_link_count : 0,
    }]
  })
  const n = json.data.next_offset
  return { items, nextOffset: typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null }
}

/** GET /api/v1/admin/catalog/items/<id>/services -> every link of the item, with its service. Null for any other shape. */
export function parseItemServices(json: unknown): PickerService[] | null {
  if (!isObj(json) || json.success !== true || !isObj(json.data) || !Array.isArray(json.data.links)) return null
  return json.data.links.flatMap((raw): PickerService[] => {
    if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.service_id !== 'string') return []
    const svc = isObj(raw.service) ? raw.service : null
    return [{
      link_id: raw.id, service_id: raw.service_id,
      title: str(svc?.title) || 'Unnamed service',
      price: typeof svc?.price === 'number' && Number.isFinite(svc.price) ? svc.price : null,
      pricing_model: strOrNull(svc?.pricing_model),
      service_status: str(svc?.status),
      link_status: str(raw.status),
      price_treatment: strOrNull(raw.price_treatment),
      owner_name: strOrNull(svc?.owner_name),
    }]
  })
}

/** What the database accepts at approval: an approved link to an active, non-promotional service. */
export function isEligibleService(s: PickerService): boolean {
  return s.link_status === 'approved' && s.service_status === 'active' && s.pricing_model !== 'bogo' && s.pricing_model !== 'perk'
}

/** The services the picker offers, sorted by title, then id. */
export const eligibleServices = (list: readonly PickerService[]): PickerService[] =>
  list.filter(isEligibleService).sort((a, b) => a.title.localeCompare(b.title) || a.service_id.localeCompare(b.service_id))

/** How many links exist but cannot be picked (pending, rejected, inactive or promotional). */
export const unusableCount = (list: readonly PickerService[]): number => list.filter(s => !isEligibleService(s)).length

const fold = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Active items whose name contains every word of the query (any order; case and accents ignored), optionally of one type. */
export function filterItems(items: readonly PickerItem[], query: string, type: string | null = null): PickerItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return items
    .filter(i => i.status === 'active' && (type === null || i.item_type === type))
    .filter(i => { const n = fold(i.name); return words.every(w => n.includes(w)) })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/**
 * One line for a service: title, owner, and a price only when the admin chose to list it on the link
 * (price_treatment 'listed'). Same wording as the public package page: "Included", "Price on request", "per guest".
 */
export function serviceLine(s: PickerService): string {
  const owner = s.owner_name ? ` · ${s.owner_name}` : ''
  let price = ' · Price on request'
  if (s.price_treatment === 'free') price = ' · Included'
  else if (s.price_treatment === 'listed' && s.price !== null && s.price > 0) {
    price = ` · ${formatUsd(s.price)}${s.pricing_model === 'per_person' ? ' per guest' : ''}`
  }
  return `${s.title}${owner}${price}`
}

/** What the picker hands to addOption / changeOption. A null service means "No vendor chosen yet". */
export function choiceFor(item: PickerItem, service: PickerService | null): OptionChoice {
  return {
    catalog_item_id: item.id,
    item_name: item.name,
    item_status: item.status,
    service_id: service ? service.service_id : null,
    service_title: service ? service.title : null,
    link_status: service ? service.link_status : null,
    service_status: service ? service.service_status : null,
    pricing_model: service ? service.pricing_model : null,
  }
}
