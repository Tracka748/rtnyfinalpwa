'use client'

import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { CARD, H2 } from './fields'
import type { ComponentView } from './doc'

const REQUIREMENT: Record<string, string> = {
  required: 'Required',
  optional_on: 'Optional, on by default',
  optional_off: 'Optional, off by default',
}

// Read only: shown only when the version cannot be edited. The editable list is ComponentsEditor.
export function ComponentsSummary({ components }: { components: ComponentView[] }) {
  return (
    <section className={`${CARD} space-y-4`} aria-label="What is included">
      <h2 className={H2}>What is included</h2>
      <p className={`${SECONDARY} max-w-prose text-[#7DD8E8]`}>
        This version is read only, so its list is shown as it was saved. It can be changed only while the version is a draft.
      </p>
      {components.length === 0 ? (
        <p className={`${BODY} text-[#7DD8E8]`}>Nothing is included yet.</p>
      ) : (
        <ul className="space-y-3">
          {components.map(c => (
            <li key={c.id} className={`rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
              <p className={`break-words ${BODY} font-medium text-white`}>
                {c.slot_label || 'Untitled slot'}
                {c.quantity > 1 ? ` × ${c.quantity}` : ''}
              </p>
              <p className={`${SECONDARY} text-[#7DD8E8]`}>{REQUIREMENT[c.requirement] ?? c.requirement}</p>
              {c.notes && <p className={`mt-1 whitespace-pre-wrap break-words ${SECONDARY} text-white/80`}>{c.notes}</p>}
              {c.options.length > 0 && (
                <ul className={`mt-2 space-y-1 ${SECONDARY} text-white`}>
                  {c.options.map(o => (
                    <li key={o.id} className="break-words">
                      {o.name}{o.service ? ` (${o.service})` : ''}{o.is_default ? ' · default' : ''}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
