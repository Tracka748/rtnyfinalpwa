'use client'

import { BODY, CARD_BORDER, PROSE, SECONDARY } from '@/components/admin/requests/ui'
import { CARD, H2 } from './fields'
import { actionLabel, statusLabel, type EventView } from './doc'

interface Props {
  status: string
  reviewNote: string | null
  events: EventView[]
}

// The reviewer's note (when changes were requested) and the history of this version, newest first.
export function ReviewNote({ status, reviewNote, events }: Props) {
  return (
    <section className={`${CARD} space-y-4`} aria-label="Review and history">
      <h2 className={H2}>Review and history</h2>

      {reviewNote && (
        <div className="rounded-lg border border-yellow-300/60 bg-[#121113] p-4">
          <p className={`${BODY} font-medium text-yellow-300`}>
            {status === 'needs_changes' ? 'Changes were requested' : 'Reviewer note'}
          </p>
          <p className={`mt-2 ${PROSE} whitespace-pre-wrap break-words ${BODY} text-white`}>{reviewNote}</p>
        </div>
      )}

      {events.length === 0 ? (
        <p className={`${BODY} text-[#7DD8E8]`}>No history yet.</p>
      ) : (
        <ol className="space-y-4">
          {events.map(e => (
            <li key={e.id} className={`border-l-2 ${CARD_BORDER} pl-4`}>
              <p className={`break-words ${BODY} font-medium text-white`}>
                {actionLabel(e.action)}
                {e.to_status && <span className="font-normal text-[#7DD8E8]"> · {statusLabel(e.to_status)}</span>}
              </p>
              <time className={`block ${SECONDARY} text-[#7DD8E8]`} dateTime={e.created_at}>
                {new Date(e.created_at).toLocaleString()}
              </time>
              {e.note && <p className={`mt-1 ${PROSE} whitespace-pre-wrap break-words ${BODY} text-white/80`}>{e.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
