'use client'

// Shown when someone else saved a different list while this one had unsaved changes. Use theirs is the default.
// Keep mine needs a second, explicit confirm, and even then only hands the choice to the page: the page rebases
// the list, and nothing is saved until the admin presses Save components.

import { useEffect, useId, useRef, useState } from 'react'
import {
  COMPONENTS_CONFLICT, KEEP_MINE_WARNING, USE_THEIRS_NOTE, componentsAsText, type ComponentForm,
} from '@/lib/admin-package-components'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { AREA, BTN_OUTLINE, BTN_PRIMARY, HINT, LABEL } from './fields'

interface Props {
  /** Your unsaved list. */
  list: ComponentForm[]
  /** The list the server holds now. */
  theirs: ComponentForm[]
  onUseTheirs: () => void
  /** Called only after the overwrite warning is confirmed. */
  onKeepMine: () => void
}

export function ComponentsConflictPanel({ list, theirs, onUseTheirs, onKeepMine }: Props) {
  const mineId = useId()
  // Focus moves to the heading when the panel appears, so keyboard and screen reader users land on the choice.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { headingRef.current?.focus() }, [])
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const mineText = componentsAsText(list)
  const theirText = componentsAsText(theirs)

  async function copy() {
    try {
      await navigator.clipboard.writeText(mineText)
      setCopied('Copied.')
    } catch {
      setCopied('Copying did not work. Select the text above and copy it.')
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-yellow-300/60 bg-[#1a1a1a] p-4 sm:p-6" aria-label="What is included was changed elsewhere">
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-yellow-300">What is included was changed somewhere else</h2>
      <p className={`${BODY} max-w-prose break-words text-white`}>{COMPONENTS_CONFLICT}</p>

      <div className={`space-y-2 rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
        <p className={`${SECONDARY} text-[#7DD8E8]`}>Theirs, as saved now</p>
        <p className={`whitespace-pre-wrap break-words ${BODY} text-white`}>{theirText}</p>
      </div>

      <div className="space-y-2">
        <label htmlFor={mineId} className={LABEL}>Your unsaved list</label>
        <textarea
          id={mineId} value={mineText} readOnly rows={Math.min(12, mineText.split('\n').length + 1)}
          onFocus={e => e.currentTarget.select()} className={AREA}
        />
        <button type="button" className={BTN_OUTLINE} onClick={() => void copy()}>Copy your list</button>
        <div aria-live="polite">{copied && <p className={HINT}>{copied}</p>}</div>
      </div>

      <div className="space-y-2">
        <button type="button" className={BTN_PRIMARY} onClick={onUseTheirs}>Use theirs</button>
        <p className={HINT}>{USE_THEIRS_NOTE}</p>
      </div>

      {confirming ? (
        <div className="space-y-3">
          <p className={`${BODY} max-w-prose break-words text-yellow-300`}>{KEEP_MINE_WARNING}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_OUTLINE} onClick={() => { setConfirming(false); onKeepMine() }}>
              Replace their list with mine
            </button>
            <button type="button" className={BTN_OUTLINE} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className={BTN_OUTLINE} onClick={() => setConfirming(true)}>Keep mine</button>
      )}
    </section>
  )
}
