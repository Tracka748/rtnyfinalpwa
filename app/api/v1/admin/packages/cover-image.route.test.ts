import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  requireCapability: vi.fn(),
  requireUser: vi.fn(),
  createSupabaseAdmin: vi.fn(),
}))

vi.mock('@/lib/authz', async () => {
  const actual = await vi.importActual<typeof import('@/lib/authz')>('@/lib/authz')
  return { ...actual, requireAdmin: h.requireAdmin, requireCapability: h.requireCapability, requireUser: h.requireUser }
})
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ createSupabaseAdmin: h.createSupabaseAdmin }))

import { CAPABILITIES } from '@/lib/authz'
import { IMAGE_MESSAGES, PACKAGE_IMAGE_MAX_BYTES } from '@/lib/package-image'
import { fakeSupabase, type Recorded } from '@/lib/test-support/fake-supabase'
import { POST } from './[id]/versions/[versionId]/cover-image/route'

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const PKG = '11111111-1111-1111-1111-111111111111'
const VER = '22222222-2222-2222-2222-222222222222'
const PUBLIC_BASE = 'https://proj.supabase.co/storage/v1/object/public'

const ascii = (s: string) => [...s].map(c => c.charCodeAt(0))
const pad = (xs: number[]) => new Uint8Array([...xs, ...new Array(64).fill(0)])
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0])
const WEBP = pad([...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBP')])
const TEXT = new Uint8Array(ascii('<?php system($_GET["c"]); ?>'))

interface Upload { bucket: string; path: string; size: number; opts: Record<string, unknown> }

function setup(opts: { version?: { status: string } | null; versionError?: unknown; uploadError?: unknown } = {}) {
  const { version = { status: 'draft' }, versionError = null, uploadError = null } = opts
  const f = fakeSupabase({
    respond: (_q: Recorded) => (versionError ? { data: null, error: versionError } : { data: version ? { id: VER, ...version } : null, error: null }),
  })
  const uploads: Upload[] = []
  const client = {
    ...(f.client as object),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: Uint8Array, o: Record<string, unknown>) => {
          uploads.push({ bucket, path, size: body.length, opts: o })
          return { data: uploadError ? null : { path }, error: uploadError }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `${PUBLIC_BASE}/${bucket}/${path}` } }),
      }),
    },
  }
  h.createSupabaseAdmin.mockReturnValue(client)
  return { f, uploads }
}

const fileOf = (bytes: Uint8Array, type: string, name = 'photo.png') => new File([bytes as unknown as BlobPart], name, { type })

function post(file?: File | string, params = { id: PKG, versionId: VER }) {
  const body = new FormData()
  if (file !== undefined) body.append('file', file)
  return POST(
    new Request('http://localhost/api/test', { method: 'POST', body }) as unknown as NextRequest,
    { params: Promise.resolve(params) }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.requireCapability.mockResolvedValue({ error: false, response: null, userId: SESSION })
})

describe('POST cover-image: success', () => {
  it('uploads to package-images under package/version/random-id and returns the public address', async () => {
    const { uploads } = setup()
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(201)
    const json = await res.json()
    expect(uploads).toHaveLength(1)
    const [u] = uploads
    expect(u.bucket).toBe('package-images')
    expect(u.path).toMatch(new RegExp(`^${PKG}/${VER}/[0-9a-f-]{36}\\.png$`))
    expect(u.opts).toEqual({ contentType: 'image/png', cacheControl: '31536000', upsert: false })
    expect(u.size).toBe(PNG.length)
    expect(json).toEqual({ success: true, data: { url: `${PUBLIC_BASE}/package-images/${u.path}` } })
  })

  it('accepts JPEG and WebP too, each stored with its own extension', async () => {
    for (const [bytes, type, ext] of [[JPEG, 'image/jpeg', 'jpg'], [WEBP, 'image/webp', 'webp']] as const) {
      const { uploads } = setup()
      expect((await post(fileOf(bytes, type))).status).toBe(201)
      expect(uploads[0].path.endsWith(`.${ext}`)).toBe(true)
      expect(uploads[0].opts.contentType).toBe(type)
    }
  })

  it('takes the extension and stored type from the bytes, never from the file name or the browser type', async () => {
    const { uploads } = setup()
    expect((await post(fileOf(PNG, 'image/jpeg', 'evil.php.jpg'))).status).toBe(201)
    expect(uploads[0].path).toMatch(/\.png$/)
    expect(uploads[0].path).not.toMatch(/evil|php|jpg/)
    expect(uploads[0].opts.contentType).toBe('image/png')
  })

  it('works for a version with changes requested', async () => {
    setup({ version: { status: 'needs_changes' } })
    expect((await post(fileOf(PNG, 'image/png'))).status).toBe(201)
  })

  it('never writes to the draft: one read of the version, no insert, update or rpc', async () => {
    const { f } = setup()
    await post(fileOf(PNG, 'image/png'))
    expect(f.calls).toHaveLength(1)
    expect(f.calls[0]).toMatchObject({ table: 'theme_package_versions', op: 'select', eq: { id: VER, package_id: PKG } })
    expect(f.rpcCalls).toEqual([])
  })
})

describe('POST cover-image: refused files (nothing uploaded)', () => {
  it('rejects a missing file', async () => {
    const { uploads } = setup()
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ success: false, error: IMAGE_MESSAGES.missing })
    expect(uploads).toHaveLength(0)
    expect(h.createSupabaseAdmin).not.toHaveBeenCalled()
  })

  it('rejects a text field instead of a file', async () => {
    setup()
    const res = await post('not a file')
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(IMAGE_MESSAGES.missing)
  })

  it('rejects a body that is not a file upload', async () => {
    setup()
    const res = await POST(
      new Request('http://localhost/api/test', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }) as unknown as NextRequest,
      { params: Promise.resolve({ id: PKG, versionId: VER }) }
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(IMAGE_MESSAGES.missing)
  })

  it('rejects an empty file', async () => {
    const { uploads } = setup()
    const res = await post(fileOf(new Uint8Array([]), 'image/png'))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(IMAGE_MESSAGES.empty)
    expect(uploads).toHaveLength(0)
  })

  it('rejects a file one byte over 4 MB', async () => {
    const { uploads } = setup()
    expect(PACKAGE_IMAGE_MAX_BYTES).toBe(4194304)
    const big = new Uint8Array(4194305)
    big.set(PNG.subarray(0, 8))
    const res = await post(fileOf(big, 'image/png'))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(IMAGE_MESSAGES.tooLarge)
    expect(uploads).toHaveLength(0)
    expect(h.createSupabaseAdmin).not.toHaveBeenCalled()
  })

  it('accepts a file of exactly 4 MB (the boundary)', async () => {
    const { uploads } = setup()
    const edge = new Uint8Array(4194304)
    edge.set(PNG.subarray(0, 8))
    const res = await post(fileOf(edge, 'image/png'))
    expect(res.status).toBe(201)
    expect(uploads).toHaveLength(1)
    expect(uploads[0].size).toBe(4194304)
  })

  it('rejects a type that is not jpeg, png or webp', async () => {
    const { uploads } = setup()
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', '']) {
      const res = await post(fileOf(PNG, type))
      expect(res.status, type).toBe(400)
      expect((await res.json()).error).toBe(IMAGE_MESSAGES.wrongType)
    }
    expect(uploads).toHaveLength(0)
  })

  it('rejects a spoofed type whose bytes are not an image', async () => {
    const { uploads } = setup()
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      const res = await post(fileOf(TEXT, type, 'cover.png'))
      expect(res.status, type).toBe(400)
      expect((await res.json()).error).toBe(IMAGE_MESSAGES.wrongType)
    }
    expect(uploads).toHaveLength(0)
    expect(h.createSupabaseAdmin).not.toHaveBeenCalled()
  })

  it('rejects ids that are not uuids before reading the body', async () => {
    const { uploads } = setup()
    const res = await post(fileOf(PNG, 'image/png'), { id: 'nope', versionId: VER })
    expect(res.status).toBe(400)
    expect(uploads).toHaveLength(0)
  })
})

describe('POST cover-image: the version', () => {
  it('404 when the version is not in this package', async () => {
    const { uploads } = setup({ version: null })
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(404)
    expect(uploads).toHaveLength(0)
  })

  it.each(['in_review', 'approved', 'superseded'])('409 when the version is %s (not editable)', async status => {
    const { uploads } = setup({ version: { status } })
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(IMAGE_MESSAGES.notEditable)
    expect(uploads).toHaveLength(0)
  })
})

describe('POST cover-image: errors never leak', () => {
  it('a storage error returns the plain message, not the storage text', async () => {
    setup({ uploadError: { statusCode: '500', message: 'bucket package-images: internal secret detail' } })
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ success: false, error: IMAGE_MESSAGES.failed })
    expect(text).not.toContain('secret')
  })

  it('a database error on the version read returns a generic message, not the Postgres text', async () => {
    const { uploads } = setup({ versionError: { code: 'XX000', message: 'relation "theme_package_versions" secret' } })
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('secret')
    expect(uploads).toHaveLength(0)
  })
})

describe('POST cover-image: guard', () => {
  it('checks requireCapability(PACKAGES_MANAGE, allow) once, and no admin-only gate', async () => {
    setup()
    await post(fileOf(PNG, 'image/png'))
    expect(h.requireCapability).toHaveBeenCalledTimes(1)
    expect(h.requireCapability).toHaveBeenCalledWith(expect.anything(), CAPABILITIES.PACKAGES_MANAGE, 'allow')
    expect(h.requireAdmin).not.toHaveBeenCalled()
  })

  it('a denied caller gets the guard response and nothing is read or uploaded', async () => {
    const { uploads } = setup()
    h.requireCapability.mockResolvedValue({
      error: true, userId: null,
      response: new Response(JSON.stringify({ success: false, error: 'Forbidden' }), { status: 403 }),
    })
    const res = await post(fileOf(PNG, 'image/png'))
    expect(res.status).toBe(403)
    expect(h.createSupabaseAdmin).not.toHaveBeenCalled()
    expect(uploads).toHaveLength(0)
  })
})
