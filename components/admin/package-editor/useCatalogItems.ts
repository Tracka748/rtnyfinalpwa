'use client'

// Loads every active catalog item once (all pages, capped at MAX_ITEM_PAGES) and keeps the list for as long as the
// component that owns this hook stays mounted. Only GET requests, only to the items route.

import { useCallback, useEffect, useState } from 'react'
import { MAX_ITEM_PAGES, parseItemsPage, type PickerItem } from '@/lib/admin-catalog-pickers'

export type ItemsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; items: PickerItem[] }

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** All active items, page by page. Null if any page fails or has an unexpected shape. */
export async function loadAllActiveItems(fetchImpl: FetchLike, signal?: AbortSignal): Promise<PickerItem[] | null> {
  const items: PickerItem[] = []
  let offset = 0
  for (let page = 0; page < MAX_ITEM_PAGES; page++) {
    const qs = offset > 0 ? `&offset=${offset}` : ''
    const res = await fetchImpl(`/api/v1/admin/catalog/items?status=active${qs}`, { cache: 'no-store', signal })
    if (!res.ok) return null
    const parsed = parseItemsPage(await res.json().catch(() => null))
    if (!parsed) return null
    items.push(...parsed.items)
    if (parsed.nextOffset === null) return items
    offset = parsed.nextOffset
  }
  return items
}

/**
 * `active` is true while the picker is open. The first time it opens, the items load; after that the cached list
 * is reused. A failed load is retried with `retry()`, or by opening the picker again.
 */
export function useCatalogItems(active: boolean): { state: ItemsState; retry: () => void } {
  const [state, setState] = useState<ItemsState>({ kind: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const loaded = state.kind === 'ready'

  useEffect(() => {
    if (!active || loaded) return
    const ctrl = new AbortController()
    setState({ kind: 'loading' })
    loadAllActiveItems(fetch, ctrl.signal)
      .then(items => { if (!ctrl.signal.aborted) setState(items ? { kind: 'ready', items } : { kind: 'error' }) })
      .catch(() => { if (!ctrl.signal.aborted) setState({ kind: 'error' }) })
    return () => ctrl.abort()
  }, [active, loaded, attempt])

  const retry = useCallback(() => setAttempt(a => a + 1), [])
  return { state, retry }
}
