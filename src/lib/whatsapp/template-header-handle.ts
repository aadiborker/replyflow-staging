import type { SupabaseClient } from '@supabase/supabase-js'
import { uploadResumableMedia } from '@/lib/whatsapp/meta-api'
import type { TemplatePayload } from '@/lib/whatsapp/template-validators'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'

/**
 * Meta requires an `example.header_handle` (from the Resumable Upload
 * API) to create/edit a template with an IMAGE, VIDEO, or DOCUMENT
 * header — a plain public URL is often rejected at creation time.
 * This helper turns the template's `header_media_url` into a handle.
 *
 * No-op unless the header is image/video/document with a URL but no
 * handle yet.
 */

const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const VIDEO_MAX_BYTES = 16 * 1024 * 1024
/** Template sample PDFs; keep under Meta’s document send limit. */
const DOCUMENT_MAX_BYTES = 100 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/3gpp'] as const
const ALLOWED_DOCUMENT_TYPES = [
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
] as const

type MediaKind = 'image' | 'video' | 'document'

function mediaKind(
  headerType: TemplatePayload['header_type'],
): MediaKind | null {
  if (
    headerType === 'image' ||
    headerType === 'video' ||
    headerType === 'document'
  ) {
    return headerType
  }
  return null
}

function kindLabel(kind: MediaKind): string {
  if (kind === 'image') return 'image'
  if (kind === 'video') return 'video'
  return 'document'
}

/**
 * @deprecated Prefer {@link ensureHeaderMediaHandle}. Kept as an alias so
 * existing imports/tests keep working.
 */
export async function ensureImageHeaderHandle(
  payload: TemplatePayload,
  accessToken: string,
): Promise<void> {
  return ensureHeaderMediaHandle(payload, accessToken)
}

/**
 * Reuse a Meta header_handle already stored for this (user, name, language)
 * when the media URL is unchanged — skips a slow re-download + re-upload on retry.
 */
export async function reuseStoredHeaderHandle(
  supabase: SupabaseClient,
  userId: string,
  payload: TemplatePayload,
): Promise<boolean> {
  if (payload.header_handle) return true
  const kind = mediaKind(payload.header_type)
  if (!kind || !payload.header_media_url) return false

  const { data } = await supabase
    .from('message_templates')
    .select('header_handle, header_media_url')
    .eq('user_id', userId)
    .eq('name', payload.name)
    .eq('language', payload.language)
    .maybeSingle()

  if (
    data?.header_handle &&
    data.header_media_url === payload.header_media_url
  ) {
    payload.header_handle = data.header_handle
    return true
  }
  return false
}

export async function ensureHeaderMediaHandle(
  payload: TemplatePayload,
  accessToken: string,
): Promise<void> {
  const kind = mediaKind(payload.header_type)
  if (!kind) return
  if (payload.header_handle) {
    console.info(
      `[template-header] reusing existing handle for ${payload.name}`,
    )
    return
  }
  if (!payload.header_media_url) {
    throw new Error(
      `DOCUMENT/IMAGE/VIDEO headers need a public sample URL before submit. Paste an HTTPS link Meta can fetch.`,
    )
  }

  const started = Date.now()
  const label = `header ${kindLabel(kind)}`

  const appId = process.env.META_APP_ID
  if (!appId) {
    throw new Error(
      `${kindLabel(kind)}-header templates need META_APP_ID set (used for Meta’s Resumable Upload). Add it to your environment, or remove the ${kind} header.`,
    )
  }

  if (!(await isDeliverableUrl(payload.header_media_url))) {
    throw new Error(
      `Could not fetch the ${label} URL. Make sure it is publicly reachable.`,
    )
  }

  let res: Response
  try {
    // Do not auto-follow redirects (SSRF). Allow one hop only after
    // re-checking the Location URL with isDeliverableUrl.
    res = await fetch(payload.header_media_url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(
        kind === 'video' || kind === 'document' ? 30_000 : 10_000,
      ),
    })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) {
        throw new Error(
          `Could not fetch the ${label} URL (redirect without Location).`,
        )
      }
      const nextUrl = new URL(location, payload.header_media_url).toString()
      if (!(await isDeliverableUrl(nextUrl))) {
        throw new Error(
          `Could not fetch the ${label} URL (redirect target not publicly reachable).`,
        )
      }
      res = await fetch(nextUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(
          kind === 'video' || kind === 'document' ? 30_000 : 10_000,
        ),
      })
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes(label)) throw err
    throw new Error(
      `Could not fetch the ${label} URL. Make sure it is publicly reachable.`,
    )
  }
  if (!res.ok) {
    throw new Error(
      `${label} URL returned ${res.status}. It must be publicly reachable.`,
    )
  }

  const contentType = (res.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase()

  const allowed =
    kind === 'image'
      ? ALLOWED_IMAGE_TYPES
      : kind === 'video'
        ? ALLOWED_VIDEO_TYPES
        : ALLOWED_DOCUMENT_TYPES
  const maxBytes =
    kind === 'image'
      ? IMAGE_MAX_BYTES
      : kind === 'video'
        ? VIDEO_MAX_BYTES
        : DOCUMENT_MAX_BYTES

  // Some hosts omit or mis-report content-type for PDFs — infer from URL.
  const urlPath = payload.header_media_url.split('?')[0].toLowerCase()
  const inferredPdf = urlPath.endsWith('.pdf')
  const effectiveType =
    contentType ||
    (kind === 'document' && inferredPdf ? 'application/pdf' : '')

  if (
    effectiveType &&
    !(allowed as readonly string[]).includes(effectiveType) &&
    !(kind === 'document' && inferredPdf)
  ) {
    throw new Error(
      kind === 'image'
        ? `Header image must be JPEG or PNG (got ${effectiveType || 'unknown'}).`
        : kind === 'video'
          ? `Header video must be MP4 or 3GPP (got ${effectiveType || 'unknown'}).`
          : `Header document must be a PDF (or Office doc). Got ${effectiveType || 'unknown'}.`,
    )
  }

  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.byteLength === 0) {
    throw new Error(`${label} is empty.`)
  }
  if (bytes.byteLength > maxBytes) {
    const limitMb =
      kind === 'image' ? 5 : kind === 'video' ? 16 : 100
    throw new Error(
      `Header ${kind} is ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB — Meta's limit is ${limitMb} MB.`,
    )
  }

  let mimeType: string
  let fileName: string
  if (kind === 'image') {
    mimeType =
      effectiveType === 'image/png' ? 'image/png' : 'image/jpeg'
    fileName = mimeType === 'image/png' ? 'header.png' : 'header.jpg'
  } else if (kind === 'video') {
    mimeType =
      effectiveType === 'video/3gpp' ? 'video/3gpp' : 'video/mp4'
    fileName = mimeType === 'video/3gpp' ? 'header.3gp' : 'header.mp4'
  } else {
    mimeType =
      effectiveType &&
      (ALLOWED_DOCUMENT_TYPES as readonly string[]).includes(effectiveType)
        ? effectiveType
        : 'application/pdf'
    fileName =
      mimeType === 'application/pdf'
        ? 'header.pdf'
        : mimeType.includes('word')
          ? 'header.doc'
          : mimeType.includes('sheet') || mimeType.includes('excel')
            ? 'header.xls'
            : 'header.bin'
  }

  const { handle } = await uploadResumableMedia({
    appId,
    accessToken,
    fileName,
    mimeType,
    bytes,
  })
  payload.header_handle = handle
  console.info(
    `[template-header] uploaded ${kind} for ${payload.name} (${bytes.byteLength} bytes) in ${Date.now() - started}ms`,
  )
}
