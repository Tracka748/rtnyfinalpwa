// The cover image upload on the draft editor. This repo's tests run in node with no JSX transform, so the
// screen is checked by scanning its source.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8')
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const DIR = 'components/admin/package-editor'
const PAGE = 'app/admin/packages/[id]/versions/[versionId]/page.tsx'
const section = read(`${DIR}/ContentSection.tsx`)
const field = read(`${DIR}/CoverImageField.tsx`)
const fields = read(`${DIR}/fields.ts`)
const page = read(PAGE)

describe('the cover is an upload, not a typed link', () => {
  it('ContentSection has no text field for the cover, and mounts the upload control once', () => {
    const textFields = section.split('<TextField').slice(1)
    for (const block of textFields) expect(block.slice(0, block.indexOf('/>'))).not.toContain('cover_image_url')
    expect(section).not.toContain('Cover image link')
    expect(section.match(/<CoverImageField\b/g)).toHaveLength(1)
    expect(section).toContain('onChange={v => onChange({ cover_image_url: v })}')
  })

  it('the control is a real file input that accepts only jpeg, png and webp', () => {
    expect(field).toContain('type="file"')
    expect(field).toContain('accept={PACKAGE_IMAGE_ACCEPT}')
    expect(field.match(/<input\b/g)).toHaveLength(1)
  })

  it('uses the upload route for this version, sending the file as multipart form data', () => {
    expect(page).toContain('coverUploadPath={`${base}/cover-image`}')
    expect(field).toContain("body.append('file', file)")
    expect(field).toContain("fetch(uploadPath, { method: 'POST', body })")
    expect(field).toContain('readUploadResponse(res.status, json)')
  })

  it('never saves by itself: no draft call, no PUT, no JSON body', () => {
    const code = stripComments(field)
    expect(code).not.toMatch(/\/draft|method: 'PUT'|JSON\.stringify|requestSave|saveReducer/)
    expect(code.match(/\bfetch\s*\(/g)).toHaveLength(1)
  })

  it('puts the uploaded image in the field, and Remove empties it, through the normal draft change path', () => {
    expect(field).toContain('onChange(result.url)')
    expect(field).toContain("onChange('')")
    expect(page).toContain('const onContent = (patch: Partial<FormState>) => edit({ ...sRef.current.form, ...patch })')
    expect(page).toMatch(/<ContentSection\s+form=\{s\.form\} held=\{s\.held\} disabled=\{locked\} onChange=\{onContent\}/)
  })

  it('checks size and type before uploading, and does not add the image if the editor locked meanwhile', () => {
    expect(field.indexOf('precheckPackageImage(file)')).toBeLessThan(field.indexOf('await fetch('))
    expect(field).toContain('if (disabledRef.current) {')
    expect(field.indexOf('if (disabledRef.current) {')).toBeLessThan(field.indexOf('onChange(result.url)'))
  })
})

describe('Save and Submit for review wait while an image uploads', () => {
  it('the save handler returns early while uploading (autosave goes through it too)', () => {
    const save = page.slice(page.indexOf('const save = useCallback'), page.indexOf('const saveRef'))
    expect(save).toContain('if (coverUploadingRef.current) return')
    expect(save.indexOf('if (coverUploadingRef.current) return')).toBeLessThan(save.indexOf('applyStep(requestSave('))
  })

  it('autosave is not scheduled while uploading, and is scheduled again when the upload ends', () => {
    expect(page).toContain("if (s.status !== 'dirty' || !editable || coverUploading) return")
    expect(page).toContain('}, [s.status, s.lastEditAt, editable, coverUploading])')
  })

  it('Save now and Submit for review are disabled with the reason shown', () => {
    expect(page).toContain('const saveNowGate = canSaveNow && !coverUploading')
    expect(page).toContain('canSaveNow={saveNowGate}')
    expect(page).toContain('const submitGate = coverUploading ? { ok: false, reason: COVER_UPLOADING_TEXT } : submit')
    expect(page).toContain('canSubmit={submitGate}')
    expect(page).toContain('text={coverUploading ? COVER_UPLOADING_TEXT')
  })

  it('a submit press is refused while uploading, and leaving the page warns', () => {
    const transition = page.slice(page.indexOf('async function transition('), page.indexOf('setBusy(kind)'))
    expect(transition).toContain("if (kind === 'submit' && coverUploadingRef.current) return")
    expect(page).toContain('if (!unsavedText && !unsavedList && !coverUploading) return')
  })

  it('the uploading flag lives in a ref and in state, and the control clears it when it unmounts', () => {
    expect(page).toContain('coverUploadingRef.current = next')
    expect(page).toContain('onCoverUploadingChange={setCoverUploading}')
    expect(field).toContain('useEffect(() => () => uploadingChangeRef.current(false), [])')
  })
})

describe('the control: states, wording and readability', () => {
  it('Choose image, or Replace image when one is set, and Remove image only when one is set', () => {
    expect(field).toContain("{value ? 'Replace image' : 'Choose image'}")
    expect(field).toMatch(/\{value && \(\s*<button type="button" className=\{BTN_OUTLINE\} disabled=\{off\} onClick=\{remove\}>\s*Remove image/)
  })

  it('every control is disabled while locked or uploading', () => {
    expect(field).toContain('const off = disabled || uploading')
    expect(field).toMatch(/<input[\s\S]*?disabled=\{off\}/)
    expect(section).toMatch(/<CoverImageField[\s\S]*?disabled=\{disabled\}/)
  })

  it('the preview uses the safe link check, and an old link that cannot be saved is explained', () => {
    expect(field).toContain('const preview = safeExternalUrl(value)')
    expect(field).toContain('The current image cannot be saved. Choose a new image or remove it.')
    expect(section).toContain("problem={heldMessage(held, 'cover_image_url') !== undefined}")
  })

  it('shows the hint, Uploading…, success and errors inline in a polite live region, with no toasts', () => {
    expect(field).toContain('{PACKAGE_IMAGE_HINT}')
    expect(field).not.toMatch(/\d\s?MB/) // the size limit and its wording come only from lib/package-image.ts
    expect(field).toContain('aria-live="polite"')
    expect(field).toMatch(/aria-describedby=\{`\$\{hintId\} \$\{statusId\}`\}/)
    expect(field).not.toMatch(/sonner|toast/)
    expect(field).toContain("export const COVER_UPLOADING_TEXT = 'Uploading…")
  })

  it('visible words say image, never URL or link', () => {
    const code = stripComments(field).split('\n').filter(l => !l.startsWith('import ')).join('\n')
    const strings =[...code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|>([^<>{}\n]+)</g)].map(m => (m[1] ?? m[2] ?? m[3] ?? '').trim()).filter(Boolean)
    for (const s of strings) expect(s).not.toMatch(/\bURL\b|\blinks?\b/i)
  })

  it('text is 16px: the control uses the BODY token and no small text classes', () => {
    expect(field).toContain('const NOTE = `${BODY}')
    expect(field).toContain('const PROBLEM = `${BODY}')
    expect(field).not.toMatch(/\btext-(?:xs|sm)\b|SECONDARY|\bHINT\b|\bERR\b/)
  })

  it('the file input stays reachable by keyboard and its label is a button with TAP and the focus ring', () => {
    expect(field).toContain('className={FILE_INPUT}')
    expect(field).toContain('<label htmlFor={inputId} className={FILE_PICK}>')
    expect(field).not.toMatch(/tabIndex=\{-1\}|aria-hidden/)
    expect(fields).toContain("export const FILE_INPUT = 'peer sr-only'")
    const pick = fields.split('\n').find(l => l.startsWith('export const FILE_PICK =')) ?? ''
    expect(pick).toContain('${BTN_OUTLINE}') // BTN carries TAP and FOCUS_RING
    expect(pick).toContain('peer-focus-visible:ring-2')
    expect(pick).toContain('peer-disabled:opacity-60')
  })

  it('nothing forces a sideways scroll: the preview fits its column and buttons wrap', () => {
    expect(field).toContain('w-full max-w-md')
    expect(field).toContain('flex flex-wrap gap-3')
    expect(field).toContain('<fieldset className="min-w-0')
  })
})
