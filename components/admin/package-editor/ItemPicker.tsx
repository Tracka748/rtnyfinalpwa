'use client'

// Two-step picker in one sheet: choose a catalog item, then one of its approved vendor services, or
// "No vendor chosen yet". It only reads (GET) and hands the choice to onChoose; it never edits the list itself.

import { useEffect, useId, useRef, useState } from 'react'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SheetDialogContent } from '@/components/custom/packages/SheetDialogContent'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import {
  ITEM_TYPE_LABEL, choiceFor, eligibleServices, filterItems, parseItemServices, serviceLine, unusableCount,
  type PickerItem, type PickerService,
} from '@/lib/admin-catalog-pickers'
import { NO_VENDOR_MESSAGE, type OptionChoice } from '@/lib/admin-package-components'
import { BODY, SECONDARY } from '@/components/admin/requests/ui'
import { BTN_OUTLINE, ERR, FIELD, HINT, LABEL } from './fields'
import { useCatalogItems, type ItemsState } from './useCatalogItems'

interface Props {
  open: boolean
  /** e.g. "Add an option to Cake". */
  title: string
  onClose: () => void
  /** The chosen item and vendor (or no vendor). The parent adds it and closes the picker. */
  onChoose: (choice: OptionChoice) => void
}

const servicesUrl = (id: string) => `/api/v1/admin/catalog/items/${encodeURIComponent(id)}/services`

const ROW = 'w-full justify-start py-3 text-left'
const SKELETON = (
  <div className="space-y-2" aria-hidden="true">
    {[0, 1, 2].map(i => <div key={i} className="h-14 animate-pulse rounded-lg bg-white/5" />)}
  </div>
)

export function ItemPicker({ open, title, onClose, onChoose }: Props) {
  // The items list lives here, outside the sheet body, so it stays cached between openings.
  const items = useCatalogItems(open)
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose() }}>
      {open && <PickerBody title={title} items={items.state} retryItems={items.retry} onChoose={onChoose} />}
    </Dialog>
  )
}

type Services = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; list: PickerService[] }
type Step = { kind: 'items' } | { kind: 'services'; item: PickerItem }

function PickerBody({ title, items, retryItems, onChoose }: {
  title: string; items: ItemsState; retryItems: () => void; onChoose: (choice: OptionChoice) => void
}) {
  const searchId = useId()
  const kb = useKeyboardInset(true)
  const [query, setQuery] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [step, setStep] = useState<Step>({ kind: 'items' })
  const [services, setServices] = useState<Services>({ kind: 'loading' })
  // Each services request gets a number. Going Back, choosing another item or closing makes older answers stale.
  const reqRef = useRef(0)
  useEffect(() => () => { reqRef.current++ }, [])

  async function chooseItem(item: PickerItem) {
    const id = ++reqRef.current
    setStep({ kind: 'services', item })
    setServices({ kind: 'loading' })
    try {
      const res = await fetch(servicesUrl(item.id), { cache: 'no-store' })
      const list = res.ok ? parseItemServices(await res.json().catch(() => null)) : null
      if (id !== reqRef.current) return
      setServices(list ? { kind: 'ready', list } : { kind: 'error' })
    } catch {
      if (id !== reqRef.current) return
      setServices({ kind: 'error' })
    }
  }

  function back() {
    reqRef.current++
    setStep({ kind: 'items' })
  }

  const activeCount = items.kind === 'ready' ? filterItems(items.items, '', null).length : 0
  const shown = items.kind === 'ready' ? filterItems(items.items, query, type) : []
  const noMatch = query.trim() ? `No items match “${query.trim()}”.` : 'No items of this type.'

  return (
    <SheetDialogContent style={kb ? { bottom: kb.bottom, maxHeight: kb.maxHeight } : undefined}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-5 pb-5 pt-5">
        <div className="pr-12">
          <DialogTitle className="font-header text-xl font-bold text-white break-words">
            {step.kind === 'items' ? title : `Choose a vendor for ${step.item.name}`}
          </DialogTitle>
          <DialogDescription className={`mt-1 ${SECONDARY} text-[#7DD8E8]`}>
            {step.kind === 'items'
              ? 'Choose an item from the catalog. Next you choose who provides it.'
              : 'Only vendors an admin approved for this item are listed.'}
          </DialogDescription>
        </div>

        {step.kind === 'items' ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor={searchId} className={LABEL}>Search items</label>
              <input
                id={searchId} type="search" value={query} onChange={e => setQuery(e.target.value)}
                autoComplete="off" placeholder="For example: balloon arch" className={FIELD}
              />
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Item type">
              <button type="button" className={`${BTN_OUTLINE} ${type === null ? 'bg-white/15' : ''}`} aria-pressed={type === null} onClick={() => setType(null)}>
                All
              </button>
              {Object.entries(ITEM_TYPE_LABEL).map(([value, label]) => (
                <button
                  type="button" className={`${BTN_OUTLINE} ${type === value ? 'bg-white/15' : ''}`} key={value}
                  aria-pressed={type === value} onClick={() => setType(type === value ? null : value)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div aria-live="polite">
              {(items.kind === 'loading' || items.kind === 'idle') && SKELETON}

              {items.kind === 'error' && (
                <div className="space-y-3">
                  <p className={ERR}>Catalog items could not be loaded.</p>
                  <button type="button" className={BTN_OUTLINE} onClick={retryItems}>Try again</button>
                </div>
              )}

              {items.kind === 'ready' && activeCount === 0 && (
                <p className={`${BODY} text-[#7DD8E8]`}>
                  There are no active catalog items yet. Items are added and activated in the catalog.
                </p>
              )}

              {items.kind === 'ready' && activeCount > 0 && shown.length === 0 && (
                <p className={`${BODY} break-words text-[#7DD8E8]`}>{noMatch}</p>
              )}

              {shown.length > 0 && (
                <ul className="space-y-2">
                  {shown.map(item => (
                    <li key={item.id}>
                      <button type="button" className={`${BTN_OUTLINE} ${ROW}`} onClick={() => void chooseItem(item)}>
                        <span className="block min-w-0">
                          <span className={`block break-words ${BODY} font-medium text-white`}>{item.name}</span>
                          <span className={`block ${SECONDARY} font-normal text-[#7DD8E8]`}>{ITEM_TYPE_LABEL[item.item_type] ?? 'Other'}</span>
                          {item.approved_link_count === 0 && (
                            <span className={`block ${SECONDARY} font-normal text-yellow-300`}>No approved vendor yet</span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <ServiceStep item={step.item} services={services} onBack={back} onRetry={() => void chooseItem(step.item)} onChoose={onChoose} />
        )}
      </div>
    </SheetDialogContent>
  )
}

function ServiceStep({ item, services, onBack, onRetry, onChoose }: {
  item: PickerItem
  services: Services
  onBack: () => void
  onRetry: () => void
  onChoose: (choice: OptionChoice) => void
}) {
  const eligible = services.kind === 'ready' ? eligibleServices(services.list) : []
  const unusable = services.kind === 'ready' ? unusableCount(services.list) : 0

  return (
    <div className="space-y-4">
      <button type="button" className={BTN_OUTLINE} onClick={onBack}>← Back to items</button>

      <div aria-live="polite" className="space-y-3">
        {services.kind === 'loading' && SKELETON}

        {services.kind === 'error' && (
          <div className="space-y-3">
            <p className={ERR}>Vendors for this item could not be loaded. You can try again, or add it with no vendor chosen.</p>
            <button type="button" className={BTN_OUTLINE} onClick={onRetry}>Try again</button>
          </div>
        )}

        {services.kind === 'ready' && eligible.length === 0 && (
          <p className={`${BODY} text-[#7DD8E8]`}>This item has no approved vendor yet. You can still add it with no vendor chosen.</p>
        )}

        {eligible.length > 0 && (
          <ul className="space-y-2">
            {eligible.map(s => (
              <li key={s.link_id}>
                <button type="button" className={`${BTN_OUTLINE} ${ROW}`} onClick={() => onChoose(choiceFor(item, s))}>
                  <span className={`block min-w-0 break-words ${BODY} text-white`}>{serviceLine(s)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {unusable > 0 && (
          <p className={HINT}>
            {unusable === 1 ? '1 more vendor link is' : `${unusable} more vendor links are`} pending, rejected, inactive or promotional, so {unusable === 1 ? 'it is' : 'they are'} not listed.
          </p>
        )}
      </div>

      {/* Always offered, last, and usable even when vendors failed to load. */}
      <button type="button" className={`${BTN_OUTLINE} ${ROW}`} onClick={() => onChoose(choiceFor(item, null))}>
        <span className="block min-w-0">
          <span className={`block ${BODY} font-medium text-white`}>No vendor chosen yet</span>
          <span className={`block break-words ${SECONDARY} font-normal text-yellow-300`}>{NO_VENDOR_MESSAGE}</span>
        </span>
      </button>
    </div>
  )
}
