'use client'

// What still stands between this draft and review, from findIssues. Display only.
// stage 'submit': what blocks Submit, then what will block Approve. stage 'approve': everything the approval
// would be refused for.

import { readinessMessages, type Issue } from '@/lib/admin-package-components'
import { BODY, CARD_BORDER, SECONDARY } from '@/components/admin/requests/ui'

interface Props {
  items: Issue[]
  stage: 'submit' | 'approve'
}

export function ReadinessList({ items, stage }: Props) {
  const submit = stage === 'submit' ? readinessMessages(items.filter(i => i.blocks === 'submit')) : []
  const approve = stage === 'submit' ? readinessMessages(items.filter(i => i.blocks === 'approve')) : readinessMessages(items)

  if (submit.length === 0 && approve.length === 0) {
    return (
      <p className={`${BODY} break-words text-[#59FFA0]`}>
        {stage === 'submit' ? 'What is included is ready for review.' : 'What is included is ready for approval.'}
      </p>
    )
  }

  return (
    <div className={`space-y-3 rounded-lg border ${CARD_BORDER} bg-[#121113] p-4`}>
      {submit.length > 0 && (
        <div className="space-y-1">
          <h3 className={`${BODY} font-semibold text-yellow-300`}>Before this can be submitted</h3>
          <ul className={`list-disc space-y-1 pl-5 ${SECONDARY} text-white`}>
            {submit.map(m => <li key={m} className="break-words">{m}</li>)}
          </ul>
        </div>
      )}
      {approve.length > 0 && (
        <div className="space-y-1">
          <h3 className={`${BODY} font-semibold text-yellow-300`}>
            {stage === 'submit' ? 'Submit works, but approval will be refused until these are fixed' : 'Approval will be refused until these are fixed'}
          </h3>
          <ul className={`list-disc space-y-1 pl-5 ${SECONDARY} text-white`}>
            {approve.map(m => <li key={m} className="break-words">{m}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
