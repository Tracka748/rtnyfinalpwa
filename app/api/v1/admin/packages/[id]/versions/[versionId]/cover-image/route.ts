import { randomUUID } from 'crypto'
import { NextRequest } from 'next/server'
import { CAPABILITIES, requireCapability } from '@/lib/authz'
import { createSupabaseAdmin } from '@/lib/supabase'
import { fail, mapDbError, ok } from '@/lib/catalog-api'
import { isUuid } from '@/lib/catalog-validation'
import { IMAGE_MESSAGES, PACKAGE_IMAGE_BUCKET, checkPackageImage, packageImagePath, precheckPackageImage } from '@/lib/package-image'

const EDITABLE = ['draft', 'needs_changes']
const SNIFF_BYTES = 16

// Uploads one cover image for a draft and returns its public address. It never writes to the draft: the editor
// puts the address in the cover field and the normal draft save stores it.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const auth = await requireCapability(request, CAPABILITIES.PACKAGES_MANAGE, 'allow')
  if (auth.error) return auth.response

  try {
    const { id, versionId } = await params
    if (!isUuid(id) || !isUuid(versionId)) return fail(400, 'Invalid id')

    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return fail(400, IMAGE_MESSAGES.missing)
    }
    const file = form.get('file')
    if (!(file instanceof File)) return fail(400, IMAGE_MESSAGES.missing)

    // Size and the browser's type first, so a bad file is refused before it is read; then the real type from
    // the file's leading bytes. The stored type and extension come only from the bytes.
    const first = precheckPackageImage(file)
    if (first) return fail(400, first)
    const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer())
    const checked = checkPackageImage(file, head)
    if (!checked.ok) return fail(400, checked.error)

    const supabase = createSupabaseAdmin()
    const { data: version, error: verErr } = await supabase
      .from('theme_package_versions').select('id, status').eq('id', versionId).eq('package_id', id).maybeSingle()
    if (verErr) return mapDbError(verErr, 'cover-image POST version')
    if (!version) return fail(404, 'Package version not found')
    if (!EDITABLE.includes((version as { status: string }).status)) return fail(409, IMAGE_MESSAGES.notEditable)

    const path = packageImagePath(id, versionId, randomUUID(), checked.extension)
    const bytes = Buffer.from(await file.arrayBuffer())
    const { error: upErr } = await supabase.storage
      .from(PACKAGE_IMAGE_BUCKET)
      .upload(path, bytes, { contentType: checked.type, cacheControl: '31536000', upsert: false })
    if (upErr) {
      console.error('[packages] cover-image POST storage:', (upErr as { statusCode?: string }).statusCode ?? '', upErr.message ?? '')
      return fail(500, IMAGE_MESSAGES.failed)
    }

    const { data } = supabase.storage.from(PACKAGE_IMAGE_BUCKET).getPublicUrl(path)
    return ok({ url: data.publicUrl }, 201)
  } catch (err) {
    console.error('[packages] cover-image POST:', err instanceof Error ? err.message : String(err))
    return fail(500, IMAGE_MESSAGES.failed)
  }
}
