// Shared classes for the draft editor, built from the admin readability tokens.
import { BODY, CARD_BORDER, CONTROL_BORDER, FOCUS_RING, SECONDARY, TAP } from '@/components/admin/requests/ui'
import type { FieldKey } from '@/lib/admin-package-editor'
import type { HeldField } from '@/lib/admin-package-editor'

/** Text inputs and selects: 16px text, tall tap target. */
export const FIELD = `${TAP} w-full rounded-md border ${CONTROL_BORDER} bg-[#121113] px-3 ${BODY} text-white placeholder:text-white/50 disabled:opacity-60 ${FOCUS_RING}`
export const AREA = `w-full rounded-md border ${CONTROL_BORDER} bg-[#121113] px-3 py-2 ${BODY} text-white placeholder:text-white/50 disabled:opacity-60 ${FOCUS_RING}`
export const RADIO = `h-5 w-5 shrink-0 accent-[#59FFA0] ${FOCUS_RING}`
export const BTN = `${TAP} touch-manipulation rounded-lg px-4 ${BODY} font-medium ${FOCUS_RING}`
export const BTN_PRIMARY = `${BTN} bg-[#59FFA0] text-[#121113] disabled:opacity-60`
export const BTN_OUTLINE = `${BTN} border ${CONTROL_BORDER} text-white hover:bg-white/10 disabled:opacity-60`
/**
 * A file picker: the input is visually hidden but keeps its place in the tab order, and its <label> (FILE_PICK,
 * placed right after it) is drawn as an outline button that shows the focus ring and the disabled look.
 */
export const FILE_INPUT = 'peer sr-only'
export const FILE_PICK = `${BTN_OUTLINE} inline-flex cursor-pointer items-center peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-[#59FFA0] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#121113] peer-disabled:cursor-not-allowed peer-disabled:opacity-60`
export const CARD = `rounded-xl border ${CARD_BORDER} bg-[#1a1a1a] p-4 sm:p-6`
export const LABEL = `block ${BODY} font-medium text-white`
export const HINT = `${SECONDARY} break-words text-[#7DD8E8]`
export const ERR = `${SECONDARY} break-words text-red-300`
export const H2 = 'text-xl font-semibold text-white'

/** The message for one held field, if any. */
export const heldMessage = (held: readonly HeldField[], field: FieldKey): string | undefined =>
  held.find(h => h.field === field)?.message
