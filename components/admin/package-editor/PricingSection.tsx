'use client'

import { useId } from 'react'
import { pricingFromForm, type PricingForm, type PricingMode } from '@/lib/admin-package-editor'
import { buildPricing } from '@/lib/theme-package-pricing'
import { TextField } from './Field'
import { BTN_OUTLINE, CARD, ERR, H2, HINT, RADIO } from './fields'
import { BODY, TAP } from '@/components/admin/requests/ui'

interface Props {
  pricing: PricingForm
  error?: string
  disabled: boolean
  onChange: (next: PricingForm) => void
}

const MODES: { value: PricingMode; label: string; hint: string }[] = [
  { value: 'none', label: 'No pricing', hint: 'Customers see no price for this package.' },
  { value: 'structured', label: 'Set price', hint: 'A base price, a deposit and optional extras. Customers can reserve online.' },
  { value: 'free_text', label: 'Free text', hint: 'Describe the price in words, for example “Contact us for a quote”.' },
]
const MAX_NOTES = 12

export function PricingSection({ pricing, error, disabled, onChange }: Props) {
  const group = useId()
  const set = (patch: Partial<PricingForm>) => onChange({ ...pricing, ...patch })

  // The same text customers will read, built from what is typed now. Nothing shows while the block is invalid.
  const result = pricingFromForm(pricing)
  const preview = result.ok && result.value ? buildPricing(result.value) : null

  return (
    <section className={`${CARD} space-y-4`} aria-label="Pricing">
      <h2 className={H2}>Pricing</h2>

      <fieldset className="space-y-1" disabled={disabled}>
        <legend className={`${BODY} font-medium text-white`}>How is this package priced?</legend>
        {MODES.map(m => (
          <label key={m.value} className={`flex ${TAP} items-start gap-3 py-2 ${BODY} text-white`}>
            <input
              type="radio" name={group} value={m.value} checked={pricing.mode === m.value}
              onChange={() => set({ mode: m.value })} className={RADIO}
            />
            <span className="min-w-0">
              <span className="block break-words">{m.label}</span>
              <span className={`block ${HINT}`}>{m.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {pricing.mode === 'structured' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField label="Base price ($)" value={pricing.base_price} onChange={v => set({ base_price: v })} inputMode="decimal" disabled={disabled} />
          <TextField label="Included guests" value={pricing.included_guests} onChange={v => set({ included_guests: v })} inputMode="numeric" disabled={disabled} />
          <TextField label="Extra guest price ($, optional)" value={pricing.extra_guest_price} onChange={v => set({ extra_guest_price: v })} inputMode="decimal" disabled={disabled} />
          <TextField label="Service charge percent (optional)" value={pricing.service_charge_pct} onChange={v => set({ service_charge_pct: v })} inputMode="decimal" disabled={disabled} />
          <TextField label="Service charge name (optional)" value={pricing.service_charge_label} onChange={v => set({ service_charge_label: v })} maxLength={80} disabled={disabled} />
          <TextField label="Deposit ($)" value={pricing.deposit_amount} onChange={v => set({ deposit_amount: v })} inputMode="decimal" disabled={disabled} />
          <TextField
            label="Balance due, days before the event (optional)" value={pricing.balance_due_days}
            onChange={v => set({ balance_due_days: v })} inputMode="numeric" disabled={disabled}
            hint="Leave empty or 0 for the day of the event."
          />
        </div>
      )}

      {pricing.mode === 'free_text' && (
        <TextField
          label="Price description" value={pricing.free_text} onChange={v => set({ free_text: v })} maxLength={2000}
          multiline rows={4} disabled={disabled}
        />
      )}

      {pricing.mode !== 'none' && (
        <div className="space-y-3">
          <h3 className={`${BODY} font-medium text-white`}>Pricing notes (optional)</h3>
          {pricing.notes.map((n, i) => (
            <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <TextField
                  label={`Note ${i + 1}`} value={n} maxLength={200} disabled={disabled}
                  onChange={v => set({ notes: pricing.notes.map((x, j) => (j === i ? v : x)) })}
                />
              </div>
              <button
                type="button" className={BTN_OUTLINE} disabled={disabled}
                onClick={() => set({ notes: pricing.notes.filter((_, j) => j !== i) })}
                aria-label={`Remove note ${i + 1}`}
              >
                Remove
              </button>
            </div>
          ))}
          {pricing.notes.length < MAX_NOTES && (
            <button type="button" className={BTN_OUTLINE} disabled={disabled} onClick={() => set({ notes: [...pricing.notes, ''] })}>
              Add a note
            </button>
          )}
        </div>
      )}

      <div aria-live="polite">{error && <p className={ERR}>{error}</p>}</div>

      {preview && (
        <div className="rounded-lg border border-white/10 bg-[#121113] p-4">
          <h3 className={`${BODY} font-medium text-white`}>How customers will read it</h3>
          <ul className={`mt-2 space-y-1 ${BODY} break-words text-white`}>
            {preview.mode === 'free_text' && preview.free_text && <li className="whitespace-pre-wrap">{preview.free_text}</li>}
            {preview.lines.map(l => <li key={l}>{l}</li>)}
            {preview.notes.map((n, i) => <li key={`${i}-${n}`} className="text-white/80">{n}</li>)}
          </ul>
        </div>
      )}
    </section>
  )
}
