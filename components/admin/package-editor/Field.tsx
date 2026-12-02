'use client'

import { useId } from 'react'
import { AREA, ERR, FIELD, HINT, LABEL } from './fields'

interface Props {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: string
  disabled?: boolean
  maxLength?: number
  inputMode?: 'text' | 'numeric' | 'url' | 'decimal'
  placeholder?: string
  multiline?: boolean
  rows?: number
}

// One labelled field. The error sits under the field and is announced politely.
export function TextField({ label, value, onChange, error, hint, disabled, maxLength, inputMode, placeholder, multiline, rows }: Props) {
  const id = useId()
  const hintId = `${id}-hint`
  const errId = `${id}-err`
  const describedBy = [hint ? hintId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined

  return (
    <div className="space-y-2">
      <label htmlFor={id} className={LABEL}>{label}</label>
      {multiline ? (
        <textarea
          id={id} value={value} onChange={e => onChange(e.target.value)} rows={rows ?? 5} maxLength={maxLength}
          disabled={disabled} placeholder={placeholder} aria-invalid={error ? true : undefined}
          aria-describedby={describedBy} className={AREA}
        />
      ) : (
        <input
          id={id} value={value} onChange={e => onChange(e.target.value)} maxLength={maxLength} inputMode={inputMode}
          disabled={disabled} placeholder={placeholder} aria-invalid={error ? true : undefined}
          aria-describedby={describedBy} autoComplete="off" className={FIELD}
        />
      )}
      {hint && <p id={hintId} className={HINT}>{hint}</p>}
      <div aria-live="polite">{error && <p id={errId} className={ERR}>{error}</p>}</div>
    </div>
  )
}
