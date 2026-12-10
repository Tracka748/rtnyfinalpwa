import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  COMPONENTS_CONFLICT, COMPONENTS_GENERIC, EMPTY_CONFIRM, LIMITS, NO_VENDOR_MESSAGE,
  addComponent, addOption, blocksSave, buildComponentsBody, canAddComponent, canAddOption, changeOption, cloneComponents,
  componentsAfterRefetch, componentsAsText, componentsError, componentsFromResponse, componentsKey, findIssues, sameComponents, issuesFor, moveComponent, moveOption,
  readinessMessages, rebaseMine, removeComponent, removeOption, setDefaultOption, summarizeChanges, takeTheirs,
  updateComponent, type ComponentForm, type OptionChoice,
} from './admin-package-components'

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ITEM = U(1)
const ITEM2 = U(2)
const SVC = U(3)
const SVC2 = U(4)

const choice = (over: Partial<OptionChoice> = {}): OptionChoice => ({
  catalog_item_id: ITEM, service_id: SVC, item_name: 'Vanilla cake', service_title: 'Bakery A',
  item_status: 'active', link_status: 'approved', service_status: 'active', pricing_model: null, ...over,
})

const raw = [
  {
    id: U(10), slot_label: 'Cake', sort_order: 1, requirement: 'required', quantity: 2, notes: 'Two tiers',
    options: [
      { id: U(20), component_id: U(10), catalog_item_id: ITEM, service_id: SVC, is_default: true, sort_order: 1,
        catalog_item: { name: 'Vanilla cake', status: 'active' }, service: { title: 'Bakery A', status: 'active', pricing_model: null }, link_status: 'approved' },
      { id: U(21), component_id: U(10), catalog_item_id: ITEM2, service_id: null, is_default: false, sort_order: 2,
        catalog_item: { name: 'Chocolate cake', status: 'active' }, service: null, link_status: null },
    ],
  },
  { id: U(11), slot_label: 'Music', sort_order: 2, requirement: 'optional_on', quantity: 1, notes: null, options: [] },
]

const base = (): ComponentForm[] => componentsFromResponse(raw)
const byLabel = (list: ComponentForm[], label: string) => list.find(c => c.slot_label === label)!

describe('componentsFromResponse', () => {
  it('reads ids, order, fields and the display data of each option', () => {
    const list = base()
    expect(list.map(c => c.slot_label)).toEqual(['Cake', 'Music'])
    expect(list[0]).toMatchObject({ key: U(10), id: U(10), requirement: 'required', quantity: '2', notes: 'Two tiers' })
    expect(list[0].options[0]).toEqual({
      key: U(20), id: U(20), catalog_item_id: ITEM, service_id: SVC, is_default: true, item_name: 'Vanilla cake',
      service_title: 'Bakery A', item_status: 'active', link_status: 'approved', service_status: 'active', pricing_model: null,
    })
    expect(list[0].options[1]).toMatchObject({ service_id: null, service_title: null, link_status: null })
    expect(list[1].notes).toBe('')
  })
  it('skips junk and defaults an unknown requirement', () => {
    expect(componentsFromResponse(null)).toEqual([])
    expect(componentsFromResponse([1, null, { slot_label: 'no id' }, { id: 'c', slot_label: 'x', requirement: 'weird', options: [5, { id: 'o' }] }]))
      .toEqual([{ key: 'c', id: 'c', slot_label: 'x', requirement: 'required', quantity: '1', notes: '', options: [] }])
  })
})

describe('edits', () => {
  it('adds a component (blank, no id) and refuses past the limit', () => {
    const list = addComponent(base(), 'new-1')
    expect(list).toHaveLength(3)
    expect(list[2]).toEqual({ key: 'new-1', id: null, slot_label: '', requirement: 'required', quantity: '1', notes: '', options: [] })
    let full: ComponentForm[] = []
    for (let i = 0; i < LIMITS.components; i++) full = addComponent(full, `k${i}`)
    expect(canAddComponent(full)).toBe(false)
    expect(addComponent(full, 'one-more')).toHaveLength(LIMITS.components)
  })
  it('removes, moves and edits without changing the input', () => {
    const b = base()
    const snapshot = JSON.stringify(b)
    expect(removeComponent(b, U(10)).map(c => c.slot_label)).toEqual(['Music'])
    expect(moveComponent(b, U(11), 'up').map(c => c.slot_label)).toEqual(['Music', 'Cake'])
    expect(moveComponent(b, U(10), 'up').map(c => c.slot_label)).toEqual(['Cake', 'Music']) // already first
    expect(moveComponent(b, U(11), 'down').map(c => c.slot_label)).toEqual(['Cake', 'Music']) // already last
    expect(moveComponent(b, 'missing', 'up')).toHaveLength(2)
    expect(updateComponent(b, U(11), { slot_label: 'DJ', quantity: '3' })[1]).toMatchObject({ slot_label: 'DJ', quantity: '3' })
    expect(JSON.stringify(b)).toBe(snapshot)
  })
  it('the first option of a component becomes its default, later ones do not', () => {
    let list = addOption(base(), U(11), 'o-new-1', choice())
    expect(byLabel(list, 'Music').options[0]).toMatchObject({ id: null, key: 'o-new-1', is_default: true })
    list = addOption(list, U(11), 'o-new-2', choice({ catalog_item_id: ITEM2, service_id: null, service_title: null }))
    expect(byLabel(list, 'Music').options.map(o => o.is_default)).toEqual([true, false])
  })
  it('stops at ten options', () => {
    let list = base()
    for (let i = 0; i < 12; i++) list = addOption(list, U(11), `o${i}`, choice())
    expect(byLabel(list, 'Music').options).toHaveLength(LIMITS.options)
    expect(canAddOption(byLabel(list, 'Music'))).toBe(false)
  })
  it('removing the default promotes the first remaining option; removing another keeps the default', () => {
    const b = base()
    const afterDefault = removeOption(b, U(10), U(20))
    expect(byLabel(afterDefault, 'Cake').options.map(o => [o.key, o.is_default])).toEqual([[U(21), true]])
    const afterOther = removeOption(b, U(10), U(21))
    expect(byLabel(afterOther, 'Cake').options.map(o => [o.key, o.is_default])).toEqual([[U(20), true]])
    expect(byLabel(removeOption(afterDefault, U(10), U(21)), 'Cake').options).toEqual([])
  })
  it('setDefaultOption leaves exactly one default, and moveOption reorders', () => {
    const list = setDefaultOption(base(), U(10), U(21))
    expect(byLabel(list, 'Cake').options.map(o => o.is_default)).toEqual([false, true])
    expect(moveOption(list, U(10), U(21), 'up')[0].options.map(o => o.key)).toEqual([U(21), U(20)])
  })
  it('changeOption keeps the option id and default flag so the server updates it in place', () => {
    const list = changeOption(base(), U(10), U(20), choice({ catalog_item_id: ITEM2, item_name: 'Lemon cake', service_id: SVC2, service_title: 'Bakery B' }))
    expect(byLabel(list, 'Cake').options[0]).toMatchObject({ id: U(20), key: U(20), is_default: true, catalog_item_id: ITEM2, service_id: SVC2, item_name: 'Lemon cake' })
  })
})

describe('findIssues', () => {
  const issuesOf = (list: ComponentForm[]) => findIssues(list)
  const msgs = (list: ComponentForm[], blocks: string | null) => issuesOf(list).filter(i => i.blocks === blocks).map(i => i.message)

  it('a good list has nothing that blocks a save', () => {
    expect(blocksSave(issuesOf(base()))).toEqual([])
  })

  it('blocks a save on the database limits', () => {
    const b = base()
    expect(msgs(updateComponent(b, U(10), { slot_label: '  ' }), 'save')).toContain('Give this package item a name.')
    expect(msgs(updateComponent(b, U(10), { slot_label: 'x'.repeat(81) }), 'save')).toContain('The name can be at most 80 characters.')
    expect(blocksSave(issuesOf(updateComponent(b, U(10), { slot_label: 'x'.repeat(80) })))).toEqual([])
    for (const q of ['0', '100', '1.5', '', 'abc', '-1']) {
      expect(msgs(updateComponent(b, U(10), { quantity: q }), 'save'), q).toContain('Quantity must be a whole number from 1 to 99.')
    }
    for (const q of ['1', '99', ' 7 ']) expect(blocksSave(issuesOf(updateComponent(b, U(10), { quantity: q }))), q).toEqual([])
    expect(msgs(updateComponent(b, U(10), { notes: 'n'.repeat(501) }), 'save')).toContain('Notes can be at most 500 characters.')
    expect(blocksSave(issuesOf(updateComponent(b, U(10), { notes: 'n'.repeat(500) })))).toEqual([])
  })

  it('blocks a save for more than 30 components, more than 10 options, two defaults, and a missing item', () => {
    let many: ComponentForm[] = []
    for (let i = 0; i < 31; i++) many.push({ key: `k${i}`, id: null, slot_label: 'x', requirement: 'required', quantity: '1', notes: '', options: [] })
    expect(msgs(many, 'save')).toContain('A package can have at most 30 package items.')

    let ten = addComponent([], 'c')
    for (let i = 0; i < 11; i++) {
      const opt = { key: `o${i}`, id: null, is_default: i === 0, ...choice() }
      ten = ten.map(c => ({ ...c, options: [...c.options, opt] }))
    }
    expect(msgs(ten, 'save')).toContain('A package item can have at most 10 items and vendors.')

    const twoDefaults = base().map(c => (c.id === U(10) ? { ...c, options: c.options.map(o => ({ ...o, is_default: true })) } : c))
    expect(msgs(twoDefaults, 'save')).toContain('Only one item and vendor can be the default.')

    const noItem = updateComponent(base(), U(10), {}).map(c => (c.id === U(10) ? { ...c, options: [{ ...c.options[0], catalog_item_id: '' }] } : c))
    expect(msgs(noItem, 'save')).toContain('Choose an item.')
  })

  it('warns, without blocking a save, when the draft is not ready to submit', () => {
    const b = base()
    expect(blocksSave(issuesOf(b))).toEqual([])
    // Music has no options.
    expect(issuesFor(issuesOf(b), U(11)).map(i => [i.field, i.blocks])).toContainEqual(['options', 'submit'])
    // No default.
    const noDefault = setDefaultOption(b, U(10), 'nope')
    expect(issuesFor(issuesOf(noDefault), U(10)).map(i => [i.field, i.blocks])).toContainEqual(['default', 'submit'])
    // Empty list.
    expect(issuesOf([]).map(i => [i.field, i.blocks])).toEqual([['list', 'submit']])
  })

  it('warns about fulfilment problems the database checks at approval', () => {
    const bad = changeOption(base(), U(10), U(20), choice({ item_status: 'archived', link_status: 'proposed', service_status: 'inactive', pricing_model: 'bogo' }))
    const forOption = issuesFor(issuesOf(bad), U(10), U(20)).filter(i => i.blocks === 'approve').map(i => i.message)
    expect(forOption).toEqual([
      'This item is not active, so the draft cannot be approved.',
      'This vendor service is not an approved fulfilment of the item, so the draft cannot be approved.',
      'This vendor service is not active, so the draft cannot be approved.',
      'Promotional services cannot be package items.',
    ])
    expect(blocksSave(issuesOf(bad))).toEqual([])
  })

  it('shows a visible note on an option with no vendor, which blocks nothing', () => {
    const noVendor = issuesFor(issuesOf(base()), U(10), U(21))
    expect(noVendor).toEqual([{ componentKey: U(10), optionKey: U(21), field: 'vendor', blocks: null, message: NO_VENDOR_MESSAGE }])
    expect(NO_VENDOR_MESSAGE).toContain('Price on request')
    expect(NO_VENDOR_MESSAGE).toContain('no vendor is notified')
    expect(NO_VENDOR_MESSAGE).toContain('your team has to arrange')
    expect(readinessMessages(issuesOf(base()))).not.toContain(NO_VENDOR_MESSAGE)
  })

  it('notes the same choice listed twice in one component', () => {
    const twice = addOption(base(), U(10), 'dup', choice())
    expect(issuesFor(issuesOf(twice), U(10), 'dup').map(i => i.field)).toContain('duplicate')
  })

  it('readinessMessages lists what blocks submit or approve, once each', () => {
    const list = addComponent(addComponent(base(), 'a'), 'b').map(c => (c.key === 'a' || c.key === 'b' ? { ...c, slot_label: c.key } : c))
    const r = readinessMessages(findIssues(list))
    expect(r).toEqual(['Add at least one item and vendor. Every package item needs one before the draft can be submitted.'])
  })
})

describe('buildComponentsBody', () => {
  it('the body has exactly expected_revision and components, and keeps every existing id', () => {
    const r = buildComponentsBody(base(), 7)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.body).sort()).toEqual(['components', 'expected_revision'])
    expect(r.body.expected_revision).toBe(7)
    expect(r.body.components.map(c => c.id)).toEqual([U(10), U(11)])
    expect(r.body.components[0].options.map(o => o.id)).toEqual([U(20), U(21)])
    expect(r.body.components[0]).toEqual({
      id: U(10), slot_label: 'Cake', requirement: 'required', quantity: 2, notes: 'Two tiers',
      options: [
        { id: U(20), catalog_item_id: ITEM, service_id: SVC, is_default: true },
        { id: U(21), catalog_item_id: ITEM2, service_id: null, is_default: false },
      ],
    })
  })

  it('always sends each component with its whole options list, even when it has none', () => {
    const r = buildComponentsBody(base(), 1)
    expect(r.ok && r.body.components[1]).toEqual({ id: U(11), slot_label: 'Music', requirement: 'optional_on', quantity: 1, notes: null, options: [] })
  })

  it('never sends display-only fields, and leaves id out for new components and options', () => {
    let list = addComponent(base(), 'n1')
    list = updateComponent(list, 'n1', { slot_label: ' Photos ', quantity: ' 3 ', notes: '  ' })
    list = addOption(list, 'n1', 'o1', choice())
    const r = buildComponentsBody(list, 2)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const added = r.body.components[2]
    expect(added).toEqual({
      slot_label: 'Photos', requirement: 'required', quantity: 3, notes: null,
      options: [{ catalog_item_id: ITEM, service_id: SVC, is_default: true }],
    })
    expect('id' in added).toBe(false)
    expect(JSON.stringify(r.body)).not.toMatch(/item_name|service_title|item_status|link_status|service_status|pricing_model|"key"/)
  })

  it('keeps the order of the list and the ids when components are moved or an option is swapped', () => {
    const moved = moveComponent(base(), U(11), 'up')
    const swapped = changeOption(moved, U(10), U(20), choice({ catalog_item_id: ITEM2, service_id: SVC2 }))
    const r = buildComponentsBody(swapped, 3)
    expect(r.ok && r.body.components.map(c => c.id)).toEqual([U(11), U(10)])
    expect(r.ok && r.body.components[1].options[0]).toEqual({ id: U(20), catalog_item_id: ITEM2, service_id: SVC2, is_default: true })
  })

  it('refuses an empty list unless it is explicitly confirmed', () => {
    expect(buildComponentsBody([], 4)).toEqual({ ok: false, reason: 'confirm_empty', error: EMPTY_CONFIRM })
    expect(buildComponentsBody([], 4, { confirmEmpty: false }).ok).toBe(false)
    expect(buildComponentsBody([], 4, { confirmEmpty: true })).toEqual({ ok: true, body: { expected_revision: 4, components: [] } })
    const removedAll = base().reduce((l, c) => removeComponent(l, c.key), base())
    expect(buildComponentsBody(removedAll, 4).ok).toBe(false)
  })

  it('refuses a list the database would reject, with the first message', () => {
    const r = buildComponentsBody(updateComponent(base(), U(10), { slot_label: '' }), 1)
    expect(r).toEqual({ ok: false, reason: 'invalid', error: 'Give this package item a name.' })
    expect(buildComponentsBody(updateComponent(base(), U(10), { quantity: '0' }), 1).ok).toBe(false)
  })

  it('saves a draft that is not ready to submit (warnings do not block a save)', () => {
    expect(buildComponentsBody(addComponent(base(), 'n1').map(c => (c.key === 'n1' ? { ...c, slot_label: 'Empty' } : c)), 1).ok).toBe(true)
  })

  it('refuses a revision the server would reject', () => {
    expect(buildComponentsBody(base(), 0).ok).toBe(false)
  })
})

describe('summarizeChanges', () => {
  it('says "No changes" for an untouched list, including a copy of it', () => {
    expect(summarizeChanges(base(), base())).toMatchObject({ hasChanges: false, text: 'No changes' })
    expect(summarizeChanges(base(), cloneComponents(base())).hasChanges).toBe(false)
  })
  it('counts added, removed and changed components', () => {
    let cur = addComponent(base(), 'n1')
    cur = removeComponent(cur, U(11))
    cur = updateComponent(cur, U(10), { quantity: '5' })
    const s = summarizeChanges(base(), cur)
    expect(s).toMatchObject({ addedComponents: 1, removedComponents: 1, changedComponents: 1, reordered: false, hasChanges: true })
    expect(s.text).toBe('1 added, 1 removed, 1 changed')
  })
  it('does not count whitespace or number formatting as a change', () => {
    const cur = updateComponent(updateComponent(base(), U(10), { slot_label: ' Cake ', quantity: '02' }), U(11), { notes: '   ' })
    expect(summarizeChanges(base(), cur).hasChanges).toBe(false)
  })
  it('sees a reorder on its own, and counts option changes', () => {
    expect(summarizeChanges(base(), moveComponent(base(), U(11), 'up'))).toMatchObject({ reordered: true, changedComponents: 0, text: 'order changed' })
    let cur = addOption(base(), U(11), 'o1', choice())
    cur = removeOption(cur, U(10), U(21))
    const s = summarizeChanges(base(), cur)
    expect(s).toMatchObject({ optionsAdded: 1, optionsRemoved: 1 })
    expect(s.text).toBe('2 changed, 1 item and vendor added, 1 item and vendor removed')
  })
  it('a changed default or vendor counts as a change to that component', () => {
    expect(summarizeChanges(base(), setDefaultOption(base(), U(10), U(21))).changedComponents).toBe(1)
    expect(summarizeChanges(base(), changeOption(base(), U(10), U(20), choice({ service_id: SVC2 }))).changedComponents).toBe(1)
  })
})

describe('conflicts', () => {
  it('writes the unsaved list as plain text, with the vendor or its absence and the default', () => {
    expect(componentsAsText(base())).toBe([
      '1. Cake (Required, ×2)',
      '   Notes: Two tiers',
      '   - Vanilla cake · Bakery A (default)',
      '   - Chocolate cake · No vendor chosen yet',
      '2. Music (Optional, on by default)',
    ].join('\n'))
    expect(componentsAsText([])).toBe('(no package items)')
  })

  it('Keep mine drops ids the server no longer has, and keeps the ones it still has', () => {
    const mine = base()
    // The other person deleted Music and the chocolate option, and added Photos.
    const theirs = componentsFromResponse([
      { ...raw[0], options: [raw[0].options![0]] },
      { id: U(12), slot_label: 'Photos', requirement: 'required', quantity: 1, notes: null, options: [] },
    ])
    const rebased = rebaseMine(mine, theirs)
    expect(rebased.map(c => c.id)).toEqual([U(10), null])
    expect(rebased[0].options.map(o => o.id)).toEqual([U(20), null])
    expect(rebased[1].options).toEqual([])
    // Sent against the new revision, it carries only ids the server knows, so it is not rejected as foreign.
    const r = buildComponentsBody(rebased, 9)
    expect(r.ok && r.body.components.map(c => c.id)).toEqual([U(10), undefined])
    // The input list was not modified.
    expect(mine[1].id).toBe(U(11))
  })

  it('Use theirs hands back an independent copy of the server list', () => {
    const theirs = base()
    const taken = takeTheirs(theirs)
    taken[0].options[0].is_default = false
    expect(theirs[0].options[0].is_default).toBe(true)
  })
})

describe('componentsError', () => {
  it('maps each status to fixed text', () => {
    expect(componentsError(409, { error: 'PGSECRET' })).toBe(COMPONENTS_CONFLICT)
    expect(componentsError(403, null)).toContain('permission')
    expect(componentsError(404, null)).toBe('This draft no longer exists.')
    expect(componentsError(null, null)).toBe('Network error. Try again.')
  })
  it('shows a short server message on 400 only', () => {
    expect(componentsError(400, { error: 'a component does not belong to this version' })).toBe('a component does not belong to this version')
    expect(componentsError(400, { error: 'x'.repeat(201) })).toBe(COMPONENTS_GENERIC)
    expect(componentsError(500, { error: 'PGSECRET' })).toBe(COMPONENTS_GENERIC)
  })
})

describe('module boundaries', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'lib/admin-package-components.ts'), 'utf8')
  it('never mentions the text-and-pricing save path, in code or comments', () => {
    expect(src).not.toMatch(/meta/i)
    expect(src).not.toMatch(/pricing_terms|PackageMeta|diffMeta|admin-package-editor/)
  })
  it('does no I/O and has no React', () => {
    expect(src).not.toMatch(/\bfetch\s*\(|from 'react'|from "react"|next\//)
  })
  it('the only request body it builds has the two keys', () => {
    expect(src).toContain('const body: ComponentsBody = { expected_revision: revision, components }')
  })
})

describe('comparing with the server', () => {
  it('a list equals itself and its copy, and ignores spacing, number format and display fields', () => {
    const b = base()
    expect(sameComponents(b, cloneComponents(b))).toBe(true)
    const cosmetic = updateComponent(b, U(10), { slot_label: ' Cake ', quantity: '02' })
      .map(c => ({ ...c, key: `x-${c.key}`, options: c.options.map(o => ({ ...o, item_name: 'Renamed', service_status: 'inactive' })) }))
    expect(sameComponents(b, cosmetic)).toBe(true)
  })

  it('differs on ids, order, values, options, vendors and defaults', () => {
    const b = base()
    const variants: ComponentForm[][] = [
      moveComponent(b, U(11), 'up'),
      updateComponent(b, U(10), { quantity: '3' }),
      updateComponent(b, U(10), { notes: 'other' }),
      updateComponent(b, U(11), { requirement: 'optional_off' }),
      setDefaultOption(b, U(10), U(21)),
      changeOption(b, U(10), U(20), choice({ service_id: SVC2 })),
      removeOption(b, U(10), U(21)),
      addComponent(b, 'n1'),
      b.map(c => (c.id === U(11) ? { ...c, id: U(99) } : c)),
    ]
    for (const v of variants) expect(sameComponents(b, v)).toBe(false)
    expect(componentsKey(b)).not.toBe(componentsKey(variants[0]))
  })

  it('after a refetch: unchanged, replace, or conflict', () => {
    const b = base()
    const edited = updateComponent(b, U(10), { quantity: '5' })
    const serverChanged = removeComponent(b, U(11))
    expect(componentsAfterRefetch(b, edited, cloneComponents(b))).toBe('unchanged')
    expect(componentsAfterRefetch(b, b, serverChanged)).toBe('replace')
    expect(componentsAfterRefetch(b, edited, serverChanged)).toBe('conflict')
  })

  it('replace, not conflict, when the server already holds exactly the list shown here', () => {
    const b = base()
    const edited = updateComponent(b, U(10), { quantity: '5' })
    // Someone saved the same change (or our own save landed before the 409 was seen): the server equals the current list.
    const serverSame = cloneComponents(edited).map(c => ({ ...c, key: `srv-${c.key}` }))
    expect(sameComponents(serverSame, b)).toBe(false)
    expect(componentsAfterRefetch(b, edited, serverSame)).toBe('replace')
  })
})
