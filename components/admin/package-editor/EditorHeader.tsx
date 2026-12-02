'use client'

import Link from 'next/link'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'
import { BTN_OUTLINE, CARD } from './fields'
import { EDITOR_EXPLAINER, statusLabel } from './doc'

interface Props {
  pkgKey: string
  occasion: string
  themeName: string | null
  versionNumber: number
  status: string
}

export function EditorHeader({ pkgKey, occasion, themeName, versionNumber, status }: Props) {
  return (
    <div className="space-y-4">
      <Link href="/admin/packages" className={`${BTN_OUTLINE} inline-flex items-center`}>← Back to packages</Link>

      <div className="space-y-2">
        <h1 className="break-all text-3xl font-slab-serif font-bold text-white">{pkgKey || 'Package'}</h1>
        <p className={`${BODY} break-words text-[#7DD8E8]`}>
          Version {versionNumber}
          {occasion ? ` · ${occasion}` : ''}
          {themeName ? ` · Theme: ${themeName}` : ''}
        </p>
        <span className={`inline-block rounded-full border border-white/40 px-2.5 py-0.5 ${SECONDARY} font-medium text-white`}>
          {statusLabel(status)}
        </span>
      </div>

      <div className={`${CARD} ${CARD_BORDER}`}>
        <p className={`${SECONDARY} max-w-prose break-words text-[#7DD8E8]`}>{EDITOR_EXPLAINER}</p>
      </div>
    </div>
  )
}
