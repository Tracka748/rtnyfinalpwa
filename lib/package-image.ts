// Package cover image uploads: the shared limits, the file check and the messages. Pure: no I/O, no Next imports.
// The server decides the type from the file's leading bytes; the browser's type is only a first filter.

export const PACKAGE_IMAGE_BUCKET = 'package-images'
// 4 MB (4194304 bytes): Vercel refuses request bodies over about 4.5 MB before the route runs, so the limit sits
// below that. The package-images bucket's own 5 MB limit stays as a backstop.
export const PACKAGE_IMAGE_MAX_BYTES = 4 * 1024 * 1024
export const PACKAGE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type PackageImageType = (typeof PACKAGE_IMAGE_TYPES)[number]

/** The stored file's extension, always from the checked type. */
export const PACKAGE_IMAGE_EXTENSION: Record<PackageImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** For the file picker. */
export const PACKAGE_IMAGE_ACCEPT = PACKAGE_IMAGE_TYPES.join(',')

export const PACKAGE_IMAGE_HINT = 'JPEG, PNG or WebP, up to 4 MB. 1200×800 or larger, subject centered.'

export const IMAGE_MESSAGES = {
  missing: 'Choose an image to upload.',
  empty: 'That file is empty. Choose another image.',
  tooLarge: 'That image is larger than 4 MB. Choose a smaller one.',
  wrongType: 'That file is not a JPEG, PNG or WebP image. Choose another one.',
  failed: 'The image could not be uploaded. Try again.',
  network: 'The image could not be uploaded. Check your connection and try again.',
  forbidden: 'You do not have permission to change this package.',
  notFound: 'This version was not found. Reload the page.',
  notEditable: 'This version can no longer be edited, so the image was not added. Reload the page.',
} as const

const isAllowedType = (t: string): t is PackageImageType => (PACKAGE_IMAGE_TYPES as readonly string[]).includes(t)

/** The image type from the file's leading bytes, or null when they are not a JPEG, PNG or WebP image. */
export function sniffImageType(bytes: Uint8Array): PackageImageType | null {
  const at = (i: number) => bytes[i]
  const ascii = (from: number, s: string) => [...s].every((ch, i) => at(from + i) === ch.charCodeAt(0))
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b)) return 'image/png'
  if (bytes.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  return null
}

export type ImageCheck =
  | { ok: true; type: PackageImageType; extension: string }
  | { ok: false; error: string }

/**
 * The first check, in the browser before uploading and on the server before reading the file: the size and the
 * browser-supplied type. It is never enough on its own; the server also checks the bytes (checkPackageImage).
 */
export function precheckPackageImage(file: { type: string; size: number }): string | null {
  if (file.size <= 0) return IMAGE_MESSAGES.empty
  if (file.size > PACKAGE_IMAGE_MAX_BYTES) return IMAGE_MESSAGES.tooLarge
  if (!isAllowedType(file.type)) return IMAGE_MESSAGES.wrongType
  return null
}

/**
 * The full server-side check: the first check, then the real type from the file's leading bytes (`head`).
 * The stored type and extension always come from the bytes, never from the browser or the file name.
 */
export function checkPackageImage(file: { type: string; size: number }, head: Uint8Array): ImageCheck {
  const first = precheckPackageImage(file)
  if (first) return { ok: false, error: first }
  const type = sniffImageType(head)
  if (!type) return { ok: false, error: IMAGE_MESSAGES.wrongType }
  return { ok: true, type, extension: PACKAGE_IMAGE_EXTENSION[type] }
}

/** The storage path: the package and version, then a random id. The uploaded file name is never used. */
export function packageImagePath(packageId: string, versionId: string, randomId: string, extension: string): string {
  return `${packageId.toLowerCase()}/${versionId.toLowerCase()}/${randomId.toLowerCase()}.${extension}`
}

const KNOWN_MESSAGES = new Set<string>(Object.values(IMAGE_MESSAGES))

/** The upload route's answer: the new image's address, or a plain message to show. */
export function readUploadResponse(status: number | null, json: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (status === null) return { ok: false, error: IMAGE_MESSAGES.network }
  const body = (typeof json === 'object' && json !== null ? json : {}) as { success?: unknown; data?: unknown; error?: unknown }
  if (status >= 200 && status < 300 && body.success === true) {
    const url = (body.data as { url?: unknown } | null)?.url
    return typeof url === 'string' && url.startsWith('https://') ? { ok: true, url } : { ok: false, error: IMAGE_MESSAGES.failed }
  }
  if (status === 413) return { ok: false, error: IMAGE_MESSAGES.tooLarge }
  if (status === 401 || status === 403) return { ok: false, error: IMAGE_MESSAGES.forbidden }
  if (status === 404) return { ok: false, error: IMAGE_MESSAGES.notFound }
  if (status === 409) return { ok: false, error: IMAGE_MESSAGES.notEditable }
  // Only the route's own plain messages are shown; anything else becomes the generic one.
  if (status === 400 && typeof body.error === 'string' && KNOWN_MESSAGES.has(body.error)) return { ok: false, error: body.error }
  return { ok: false, error: IMAGE_MESSAGES.failed }
}
