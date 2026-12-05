import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  ITEM_TYPE_LABEL, MAX_ITEM_PAGES, choiceFor, eligibleServices, filterItems, isEligibleService, parseItemServices,
  parseItemsPage, serviceLine, unusableCount, type PickerItem, type PickerService,
} from './admin-catalog-pickers'
import { addOption, buildComponentsBody, componentsFromResponse, findIssues, NO_VENDOR_MESSAGE } from './admin-package-components'

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const item = (over: Partial<PickerItem> = {}): PickerItem => ({
  id: U(1), name: 'Vanilla cake', item_type: 'food', image_url: null, status: 'active', approved_link_count: 1, ...over,
})
const service = (over: Partial<PickerService> = {}): PickerService => ({
  link_id: U(50), service_id: U(60), title: 'Bakery A', price: 120, pricing_model: 'flat', service_status: 'active',
  link_status: 'approved', price_treatment: 'listed', owner_name: 'Sweet Co', ...over,
})

describe('parseItemsPage', () => {
  const page = (items: unknown[], next: unknown = null) => ({ success: true, data: { items, has_more: next !== null, next_offset: next } })

  it('reads the fields the items route returns', () => {
    const r = parseItemsPage(page([{
      id: U(1), key: 'vanilla_cake', name: 'Vanilla cake', description: 'x', item_type: 'food', occasions: [],
      image_url: 'https://e.com/a.png', status: 'active', themes: [], approved_link_count: 2,
    }]))
    expect(r).toEqual({
      items: [{ id: U(1), name: 'Vanilla cake', item_type: 'food', image_url: 'https://e.com/a.png', status: 'active', approved_link_count: 2 }],
      nextOffset: null,
    })
  })

  it('reads the next offset and ignores a bad one', () => {
    expect(parseItemsPage(page([], 200))?.nextOffset).toBe(200)
    for (const bad of [0, -5, 1.5, '200', null, undefined]) expect(parseItemsPage(page([], bad))?.nextOffset).toBeNull()
  })

  it('skips rows without an id or name, and defaults missing values', () => {
    const r = parseItemsPage(page([{ id: U(2), name: 'Balloons' }, { name: 'no id' }, { id: U(3) }, 7, null]))
    expect(r?.items).toEqual([{ id: U(2), name: 'Balloons', item_type: 'other', image_url: null, status: '', approved_link_count: 0 }])
  })

  it('rejects anything that is not the route shape', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}, { success: false }, { success: true, data: [] }, { success: true, data: { items: {} } }]) {
      expect(parseItemsPage(bad)).toBeNull()
    }
  })

  it('the page cap matches the route offset limit (10000 at 200 per page)', () => {
    expect(MAX_ITEM_PAGES * 200).toBe(10000)
  })
})

describe('parseItemServices', () => {
  const body = (links: unknown[]) => ({ success: true, data: { links } })

  it('reads the link and its nested service as the services route returns them', () => {
    const r = parseItemServices(body([{
      id: U(50), catalog_item_id: U(1), service_id: U(60), status: 'approved', price_treatment: 'listed',
      proposed_by: null, approved_by: null, approved_at: null, created_at: '2026-01-01',
      service: { id: U(60), title: 'Bakery A', price: 120, pricing_model: 'per_person', status: 'active',
        partner_id: null, vendor_id: U(70), owner_type: 'vendor', owner_name: 'Sweet Co' },
    }]))
    expect(r).toEqual([{
      link_id: U(50), service_id: U(60), title: 'Bakery A', price: 120, pricing_model: 'per_person',
      service_status: 'active', link_status: 'approved', price_treatment: 'listed', owner_name: 'Sweet Co',
    }])
  })

  it('handles a link whose service is missing', () => {
    const r = parseItemServices(body([{ id: U(51), service_id: U(61), status: 'approved', price_treatment: 'quote', service: null }]))
    expect(r).toEqual([{
      link_id: U(51), service_id: U(61), title: 'Unnamed service', price: null, pricing_model: null,
      service_status: '', link_status: 'approved', price_treatment: 'quote', owner_name: null,
    }])
  })

  it('skips rows without an id or service id, and rejects other shapes', () => {
    expect(parseItemServices(body([{ service_id: U(1) }, { id: U(2) }, 'x', null]))).toEqual([])
    for (const bad of [null, 3, 'x', [], {}, { success: false }, { success: true, data: { links: 'no' } }]) {
      expect(parseItemServices(bad)).toBeNull()
    }
  })
})

describe('eligibility', () => {
  it('only an approved link to an active, non-promotional service is eligible', () => {
    expect(isEligibleService(service())).toBe(true)
    expect(isEligibleService(service({ pricing_model: null }))).toBe(true)
    for (const bad of [
      service({ link_status: 'pending' }),
      service({ link_status: 'rejected' }),
      service({ service_status: 'inactive' }),
      service({ service_status: '' }), // service missing
      service({ pricing_model: 'bogo' }),
      service({ pricing_model: 'perk' }),
    ]) expect(isEligibleService(bad)).toBe(false)
  })

  it('eligibleServices sorts by title then id; unusableCount counts the rest', () => {
    const list = [
      service({ service_id: U(3), title: 'Zed' }),
      service({ service_id: U(2), title: 'Alpha' }),
      service({ service_id: U(1), title: 'Alpha' }),
      service({ service_id: U(4), title: 'Beta', link_status: 'pending' }),
      service({ service_id: U(5), title: 'Gamma', pricing_model: 'perk' }),
    ]
    expect(eligibleServices(list).map(s => s.service_id)).toEqual([U(1), U(2), U(3)])
    expect(unusableCount(list)).toBe(2)
    expect(eligibleServices([])).toEqual([])
  })
})

describe('filterItems', () => {
  const items = [
    item({ id: U(3), name: 'Crème brûlée bar', item_type: 'food' }),
    item({ id: U(1), name: 'Balloon arch', item_type: 'decoration' }),
    item({ id: U(2), name: 'Balloon arch', item_type: 'decoration' }),
    item({ id: U(4), name: 'Archived arch', item_type: 'decoration', status: 'archived' }),
    item({ id: U(5), name: 'Draft balloons', item_type: 'decoration', status: 'draft' }),
    item({ id: U(6), name: 'DJ set', item_type: 'entertainment' }),
  ]

  it('drops items that are not active, and is sorted and stable (name, then id)', () => {
    expect(filterItems(items, '').map(i => i.id)).toEqual([U(1), U(2), U(3), U(6)])
    expect(filterItems([...items].reverse(), '').map(i => i.id)).toEqual([U(1), U(2), U(3), U(6)])
  })

  it('matches every word, in any order, ignoring case and accents', () => {
    expect(filterItems(items, 'ARCH balloon').map(i => i.id)).toEqual([U(1), U(2)])
    expect(filterItems(items, 'creme brulee').map(i => i.id)).toEqual([U(3)])
    expect(filterItems(items, '  dj  ').map(i => i.id)).toEqual([U(6)])
    expect(filterItems(items, 'balloon dj')).toEqual([])
  })

  it('filters by type', () => {
    expect(filterItems(items, '', 'decoration').map(i => i.id)).toEqual([U(1), U(2)])
    expect(filterItems(items, '', 'venue')).toEqual([])
  })

  it('does not change its input', () => {
    const copy = JSON.stringify(items)
    filterItems(items, 'arch', 'decoration')
    expect(JSON.stringify(items)).toBe(copy)
  })

  it('labels every item type the catalog allows', () => {
    for (const t of ['decoration', 'venue', 'entertainment', 'activity', 'food', 'favor', 'other']) expect(ITEM_TYPE_LABEL[t]).toBeTruthy()
  })
})

describe('serviceLine', () => {
  it('shows a price only when the link lists it, with the public page wording', () => {
    expect(serviceLine(service())).toBe('Bakery A · Sweet Co · $120')
    expect(serviceLine(service({ pricing_model: 'per_person', price: 12.5 }))).toBe('Bakery A · Sweet Co · $12.50 per guest')
    expect(serviceLine(service({ price_treatment: 'free', price: 0 }))).toBe('Bakery A · Sweet Co · Included')
    expect(serviceLine(service({ price_treatment: 'quote' }))).toBe('Bakery A · Sweet Co · Price on request')
    expect(serviceLine(service({ price_treatment: 'listed', price: 0 }))).toBe('Bakery A · Sweet Co · Price on request')
    expect(serviceLine(service({ price_treatment: null, owner_name: null }))).toBe('Bakery A · Price on request')
  })
})

describe('choiceFor', () => {
  it('with a service: carries the ids and the statuses the warnings need', () => {
    expect(choiceFor(item(), service())).toEqual({
      catalog_item_id: U(1), item_name: 'Vanilla cake', item_status: 'active',
      service_id: U(60), service_title: 'Bakery A', link_status: 'approved', service_status: 'active', pricing_model: 'flat',
    })
  })

  it('without a service: "No vendor chosen yet", which the components logic shows as a note and still saves', () => {
    const c = choiceFor(item(), null)
    expect(c).toEqual({
      catalog_item_id: U(1), item_name: 'Vanilla cake', item_status: 'active',
      service_id: null, service_title: null, link_status: null, service_status: null, pricing_model: null,
    })
    const list = addOption(componentsFromResponse([{ id: U(10), slot_label: 'Cake', requirement: 'required', quantity: 1, options: [] }]), U(10), 'o1', c)
    expect(findIssues(list).map(i => i.message)).toContain(NO_VENDOR_MESSAGE)
    const r = buildComponentsBody(list, 2)
    expect(r.ok && r.body.components[0].options).toEqual([{ catalog_item_id: U(1), service_id: null, is_default: true }])
  })

  it('a picked eligible service raises no approval warning', () => {
    const list = addOption(componentsFromResponse([{ id: U(10), slot_label: 'Cake', requirement: 'required', quantity: 1, options: [] }]), U(10), 'o1', choiceFor(item(), service()))
    expect(findIssues(list).filter(i => i.blocks === 'approve')).toEqual([])
  })
})

describe('module boundaries', () => {
  it('does no I/O and has no React', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/admin-catalog-pickers.ts'), 'utf8')
    expect(src).not.toMatch(/\bfetch\s*\(|from 'react'|next\//)
  })
})
