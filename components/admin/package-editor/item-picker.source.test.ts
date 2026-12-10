// vitest here is node-only with no JSX transform, so the item picker and its loader are checked by scanning
// source, and the loader's paging function is tested directly with a fake fetch.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { loadAllActiveItems } from './useCatalogItems'

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8')
const PICKER = 'components/admin/package-editor/ItemPicker.tsx'
const HOOK = 'components/admin/package-editor/useCatalogItems.ts'
const picker = read(PICKER)
const hook = read(HOOK)
const both = [picker, hook]
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('reads only, from the two catalog routes', () => {
  it('the only API addresses are the active items list and one item\'s services', () => {
    const urls = both.flatMap(src => [...stripComments(src).matchAll(/[`'"]\/api\/[^`'"]*[`'"]/g)].map(m => m[0]))
    expect(urls.sort()).toEqual([
      '`/api/v1/admin/catalog/items/${encodeURIComponent(id)}/services`',
      '`/api/v1/admin/catalog/items?status=active${qs}`',
    ])
  })

  it('makes exactly one fetch call in each file, and sends nothing', () => {
    expect(picker.match(/\bfetch\(/g)).toHaveLength(1)
    expect(picker).toContain("fetch(servicesUrl(item.id), { cache: 'no-store' })")
    expect(hook.match(/\bfetchImpl\(/g)).toHaveLength(1)
    for (const src of both) {
      const code = stripComments(src)
      expect(code).not.toMatch(/method\s*:/)
      expect(code).not.toMatch(/JSON\.stringify/)
      expect(code).not.toMatch(/\bbody\s*:/)
    }
  })

  it('never changes the option list itself: it only hands a choice to onChoose', () => {
    expect(picker).not.toMatch(/\b(addOption|changeOption|removeOption|setDefaultOption|addComponent|buildComponentsBody)\b/)
    expect(picker).toContain('onChoose(choiceFor(item, s))')
    expect(picker).toContain('onChoose(choiceFor(item, null))')
  })

  it('is mounted only in ComponentsEditor.tsx, never in the page or another editor file', () => {
    const dir = 'components/admin/package-editor'
    const files = [
      'app/admin/packages/[id]/versions/[versionId]/page.tsx',
      ...fs.readdirSync(path.join(process.cwd(), dir)).filter(f => f.endsWith('.tsx') && f !== 'ItemPicker.tsx').map(f => `${dir}/${f}`),
    ]
    const mounting = files.filter(f => /<ItemPicker\b/.test(read(f)))
    expect(mounting).toEqual([`${dir}/ComponentsEditor.tsx`])
    expect(read('app/admin/packages/[id]/versions/[versionId]/page.tsx')).not.toContain('ItemPicker')
  })
})

describe('items: loaded once, all pages, cached', () => {
  it('pages through with next_offset, up to MAX_ITEM_PAGES, and reuses the list once loaded', () => {
    expect(hook).toContain('for (let page = 0; page < MAX_ITEM_PAGES; page++)')
    expect(hook).toContain('if (!active || loaded) return')
  })

  it('loadAllActiveItems follows next_offset and stops at the last page', async () => {
    const calls: string[] = []
    const pages: Record<string, unknown> = {
      '/api/v1/admin/catalog/items?status=active': { success: true, data: { items: [{ id: 'a', name: 'A', status: 'active' }], next_offset: 200 } },
      '/api/v1/admin/catalog/items?status=active&offset=200': { success: true, data: { items: [{ id: 'b', name: 'B', status: 'active' }], next_offset: null } },
    }
    const fake = async (url: string, init?: RequestInit) => {
      calls.push(url)
      expect(init?.method).toBeUndefined() // GET
      return new Response(JSON.stringify(pages[url]), { status: 200 })
    }
    const items = await loadAllActiveItems(fake)
    expect(items?.map(i => i.id)).toEqual(['a', 'b'])
    expect(calls).toEqual(Object.keys(pages))
  })

  it('loadAllActiveItems gives null when a page fails or has the wrong shape', async () => {
    expect(await loadAllActiveItems(async () => new Response('{}', { status: 500 }))).toBeNull()
    expect(await loadAllActiveItems(async () => new Response(JSON.stringify({ success: true, data: {} }), { status: 200 }))).toBeNull()
  })

  it('loadAllActiveItems never asks for more than MAX_ITEM_PAGES pages', async () => {
    let n = 0
    const endless = async () => { n++; return new Response(JSON.stringify({ success: true, data: { items: [], next_offset: 200 * n } }), { status: 200 }) }
    await loadAllActiveItems(endless)
    expect(n).toBe(50)
  })
})

describe('services: fetched each time, late answers ignored', () => {
  it('numbers each request and drops a stale answer (Back, another item, or closing)', () => {
    expect(picker).toContain('const id = ++reqRef.current')
    expect(picker.match(/if \(id !== reqRef\.current\) return/g)).toHaveLength(2)
    expect(picker).toMatch(/function back\(\) \{\s*reqRef\.current\+\+/)
    expect(picker).toContain('useEffect(() => () => { reqRef.current++ }, [])')
  })
})

describe('what the sheets show', () => {
  it('item step: search, type chips, loading, failed with Try again, no active items, no match', () => {
    expect(picker).toContain('type="search"')
    expect(picker).toContain('Object.entries(ITEM_TYPE_LABEL).map')
    expect(picker).toContain('flex flex-wrap gap-2') // chips wrap instead of scrolling sideways
    expect(picker).toContain('Catalog items could not be loaded.')
    expect(picker).toContain('onClick={retryItems}>Try again')
    expect(picker).toContain('There are no active catalog items yet.')
    expect(picker).toContain('No items match')
    expect(picker).toContain('No approved vendor yet')
  })

  it('service step: names the item, Back, eligible services with serviceLine, the unusable line', () => {
    expect(picker).toContain('`Choose a vendor for ${step.item.name}`')
    expect(picker).toContain('← Back to items')
    expect(picker).toContain('eligibleServices(services.list)')
    expect(picker).toContain('{serviceLine(s)}')
    expect(picker).toContain('unusableCount(services.list)')
  })

  it('"No vendor chosen yet" is always the last row, with NO_VENDOR_MESSAGE, and stays usable when vendors fail', () => {
    const step = picker.slice(picker.indexOf('function ServiceStep'))
    const last = step.indexOf('>No vendor chosen yet<')
    expect(last).toBeGreaterThan(step.indexOf('eligible.map'))
    expect(last).toBeGreaterThan(step.indexOf("services.kind === 'error'"))
    expect(step.slice(last)).toContain('{NO_VENDOR_MESSAGE}')
    // Not inside any services.kind condition: rendered whatever the load state.
    const before = step.slice(step.lastIndexOf('</div>', last), last)
    expect(before).not.toMatch(/services\.kind/)
    expect(picker).toContain("import { NO_VENDOR_MESSAGE, type OptionChoice } from '@/lib/admin-package-components'")
  })
})

describe('readability', () => {
  it('no toasts, nothing under 14px, no table, nothing that scrolls sideways', () => {
    for (const src of both) {
      expect(src).not.toMatch(/sonner|toast\(/)
      expect(src).not.toMatch(/\btext-xs\b|text-\[(?:[0-9]|1[0-3])px\]/)
      expect(src).not.toMatch(/<table\b|overflow-x-auto|overflow-x-scroll|whitespace-nowrap/)
    }
    expect(picker).toContain('overflow-y-auto overflow-x-hidden')
  })

  it('every button and input uses the shared control classes (TAP and FOCUS_RING come with them)', () => {
    const buttons = (picker.match(/<button\b/g) ?? []).length
    const styled = (picker.match(/<button\s+type="button"\s+className=\{(?:BTN_OUTLINE|`\$\{BTN_OUTLINE\}[^`]*`)\}/g) ?? []).length
    expect(buttons).toBeGreaterThan(0)
    expect(styled).toBe(buttons)
    const inputs = (picker.match(/<(?:input|select|textarea)\b/g) ?? []).length
    expect((picker.match(/className=\{FIELD\}/g) ?? []).length).toBe(inputs)
    expect(picker).toMatch(/<label htmlFor=\{searchId\}/)
  })

  it('long names wrap', () => {
    expect(picker).toContain('break-words ${BODY} font-medium text-white`}>{item.name}')
  })
})
