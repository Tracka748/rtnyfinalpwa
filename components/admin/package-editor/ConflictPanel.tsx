'use client'

import { FIELD_LABELS, type FieldKey, type FormState } from '@/lib/admin-package-editor'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { BTN_OUTLINE, BTN_PRIMARY } from './fields'
import { fieldText } from './doc'

interface Props {
  clashes: FieldKey[]
  mine: FormState
  theirs: FormState
  onKeepMine: (k: FieldKey) => void
  onUseTheirs: (k: FieldKey) => void
}

// Shown only when someone else changed the same field you changed. Everything else was merged already.
// Your typed text is never dropped: "Keep mine" is the default for every field listed here.
export function ConflictPanel({ clashes, mine, theirs, onKeepMine, onUseTheirs }: Props) {
  return (
    <section className="space-y-4 rounded-xl border border-yellow-300/60 bg-[#1a1a1a] p-4 sm:p-6" aria-label="Changes made elsewhere">
      <h2 className="text-xl font-semibold text-yellow-300">This draft was changed somewhere else</h2>
      <p className={`${BODY} max-w-prose text-white`}>
        Your other edits were kept. For the {clashes.length === 1 ? 'field' : 'fields'} below, you and someone else
        both made a change. Choose which one to keep.
      </p>
      <ul className="space-y-4">
        {clashes.map(k => (
          <li key={k} className={`space-y-3 rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
            <h3 className={`${BODY} font-semibold text-white`}>{FIELD_LABELS[k]}</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="min-w-0">
                <p className={`${SECONDARY} text-[#7DD8E8]`}>Yours</p>
                <p className={`whitespace-pre-wrap break-words ${BODY} text-white`}>{fieldText(mine, k)}</p>
              </div>
              <div className="min-w-0">
                <p className={`${SECONDARY} text-[#7DD8E8]`}>Theirs</p>
                <p className={`whitespace-pre-wrap break-words ${BODY} text-white`}>{fieldText(theirs, k)}</p>
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <button type="button" className={BTN_PRIMARY} onClick={() => onKeepMine(k)}>Keep mine</button>
              <button type="button" className={BTN_OUTLINE} onClick={() => onUseTheirs(k)}>Use theirs</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
