import { describe, expect, it } from 'vitest'
import {
  IMAGE_MESSAGES, PACKAGE_IMAGE_ACCEPT, PACKAGE_IMAGE_EXTENSION, PACKAGE_IMAGE_HINT, PACKAGE_IMAGE_MAX_BYTES,
  checkPackageImage, packageImagePath, precheckPackageImage, readUploadResponse, sniffImageType,
} from '@/lib/package-image'

const bytes = (...xs: number[]) => new Uint8Array([...xs, ...new Array(16).fill(0)])
const ascii = (s: string) => [...s].map(c => c.charCodeAt(0))
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const WEBP = bytes(...ascii('RIFF'), 0x24, 0x00, 0x00, 0x00, ...ascii('WEBP'))
const GIF = bytes(...ascii('GIF89a'))
const TEXT = new Uint8Array(ascii('<?php echo 1; ?>'))

describe('sniffImageType', () => {
  it('recognises JPEG, PNG and WebP from their leading bytes', () => {
    expect(sniffImageType(JPEG)).toBe('image/jpeg')
    expect(sniffImageType(PNG)).toBe('image/png')
    expect(sniffImageType(WEBP)).toBe('image/webp')
  })

  it('refuses anything else, including GIF, text, a RIFF file that is not WebP, and too few bytes', () => {
    expect(sniffImageType(GIF)).toBeNull()
    expect(sniffImageType(TEXT)).toBeNull()
    expect(sniffImageType(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')))).toBeNull()
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull()
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
    expect(sniffImageType(new Uint8Array([]))).toBeNull()
  })
})

describe('precheckPackageImage (size and the browser type)', () => {
  it('the limit is 4 MB (4194304 bytes)', () => {
    expect(PACKAGE_IMAGE_MAX_BYTES).toBe(4194304)
  })

  it('accepts jpeg, png and webp up to exactly 4 MB', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(precheckPackageImage({ type, size: 4194304 })).toBeNull()
    }
  })

  it('refuses an empty file, one byte over 4 MB, and other types', () => {
    expect(precheckPackageImage({ type: 'image/png', size: 0 })).toBe(IMAGE_MESSAGES.empty)
    expect(precheckPackageImage({ type: 'image/png', size: 4194305 })).toBe(IMAGE_MESSAGES.tooLarge)
    expect(IMAGE_MESSAGES.tooLarge).toBe('That image is larger than 4 MB. Choose a smaller one.')
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'text/html', '']) {
      expect(precheckPackageImage({ type, size: 10 }), type).toBe(IMAGE_MESSAGES.wrongType)
    }
  })
})

describe('checkPackageImage (the full server check)', () => {
  it('takes the type and the extension from the bytes, never from the browser', () => {
    expect(checkPackageImage({ type: 'image/jpeg', size: 100 }, PNG)).toEqual({ ok: true, type: 'image/png', extension: 'png' })
    expect(checkPackageImage({ type: 'image/png', size: 100 }, JPEG)).toEqual({ ok: true, type: 'image/jpeg', extension: 'jpg' })
    expect(checkPackageImage({ type: 'image/webp', size: 100 }, WEBP)).toEqual({ ok: true, type: 'image/webp', extension: 'webp' })
  })

  it('refuses a spoofed type whose bytes are not an image', () => {
    expect(checkPackageImage({ type: 'image/png', size: 100 }, TEXT)).toEqual({ ok: false, error: IMAGE_MESSAGES.wrongType })
    expect(checkPackageImage({ type: 'image/jpeg', size: 100 }, GIF)).toEqual({ ok: false, error: IMAGE_MESSAGES.wrongType })
  })

  it('refuses on size or browser type before looking at the bytes', () => {
    expect(checkPackageImage({ type: 'image/png', size: 4194304 }, PNG)).toEqual({ ok: true, type: 'image/png', extension: 'png' })
    expect(checkPackageImage({ type: 'image/png', size: 4194305 }, PNG)).toEqual({ ok: false, error: IMAGE_MESSAGES.tooLarge })
    expect(checkPackageImage({ type: 'image/gif', size: 100 }, PNG)).toEqual({ ok: false, error: IMAGE_MESSAGES.wrongType })
    expect(checkPackageImage({ type: 'image/png', size: 0 }, PNG)).toEqual({ ok: false, error: IMAGE_MESSAGES.empty })
  })

  it('the extension map covers exactly the three allowed types', () => {
    expect(PACKAGE_IMAGE_EXTENSION).toEqual({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })
    expect(PACKAGE_IMAGE_ACCEPT).toBe('image/jpeg,image/png,image/webp')
  })
})

describe('packageImagePath', () => {
  it('is package/version/random-id.extension, lowercased, with no part of the uploaded file name', () => {
    expect(packageImagePath('AAAA', 'BBBB', 'CcCc', 'png')).toBe('aaaa/bbbb/cccc.png')
  })
})

describe('readUploadResponse', () => {
  const URL_OK = 'https://proj.supabase.co/storage/v1/object/public/package-images/a/b/c.png'

  it('returns the address from a successful answer', () => {
    expect(readUploadResponse(201, { success: true, data: { url: URL_OK } })).toEqual({ ok: true, url: URL_OK })
  })

  it('refuses a successful answer without an https address', () => {
    for (const data of [{}, { url: 'http://x/a.png' }, { url: 'javascript:alert(1)' }, null]) {
      expect(readUploadResponse(201, { success: true, data })).toEqual({ ok: false, error: IMAGE_MESSAGES.failed })
    }
  })

  it('a 413 with no body (as the platform sends before the route runs) says too large', () => {
    expect(readUploadResponse(413, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.tooLarge })
    expect(readUploadResponse(413, 'Request Entity Too Large')).toEqual({ ok: false, error: IMAGE_MESSAGES.tooLarge })
  })

  it('a failed fetch, or an error status with no readable body, says the upload failed', () => {
    expect(readUploadResponse(null, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.network })
    expect(IMAGE_MESSAGES.network).toBe('The image could not be uploaded. Check your connection and try again.')
    for (const status of [500, 502, 504]) expect(readUploadResponse(status, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.failed })
    expect(readUploadResponse(200, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.failed })
  })

  it('maps statuses to plain messages', () => {
    expect(readUploadResponse(null, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.network })
    expect(readUploadResponse(413, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.tooLarge })
    expect(readUploadResponse(401, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.forbidden })
    expect(readUploadResponse(403, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.forbidden })
    expect(readUploadResponse(404, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.notFound })
    expect(readUploadResponse(409, null)).toEqual({ ok: false, error: IMAGE_MESSAGES.notEditable })
    expect(readUploadResponse(500, { success: false, error: 'Something went wrong' })).toEqual({ ok: false, error: IMAGE_MESSAGES.failed })
  })

  it('shows a 400 message only when it is one of the route\'s own plain messages', () => {
    expect(readUploadResponse(400, { success: false, error: IMAGE_MESSAGES.tooLarge })).toEqual({ ok: false, error: IMAGE_MESSAGES.tooLarge })
    expect(readUploadResponse(400, { success: false, error: IMAGE_MESSAGES.wrongType })).toEqual({ ok: false, error: IMAGE_MESSAGES.wrongType })
    expect(readUploadResponse(400, { success: false, error: 'relation "x" does not exist' })).toEqual({ ok: false, error: IMAGE_MESSAGES.failed })
  })
})

describe('wording', () => {
  it('the hint is exact, and no message says URL or link', () => {
    expect(PACKAGE_IMAGE_HINT).toBe('JPEG, PNG or WebP, up to 4 MB. 1200×800 or larger, subject centered.')
    for (const m of [PACKAGE_IMAGE_HINT, ...Object.values(IMAGE_MESSAGES)]) {
      expect(m).not.toMatch(/\bURL\b|\blinks?\b/i)
    }
  })
})
