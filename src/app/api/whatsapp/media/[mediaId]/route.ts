import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getMediaUrl, downloadMedia } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { WHATSAPP_CONFIG_SEND_SELECT } from '@/lib/whatsapp/config-select'

/** Meta hands back short-lived CDN URLs on these hosts only. */
function isAllowedMetaMediaHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return (
    host === 'lookaside.fbsbx.com' ||
    host.endsWith('.fbsbx.com') ||
    host.endsWith('.fbcdn.net') ||
    host.endsWith('.facebook.com') ||
    host.endsWith('.whatsapp.net')
  )
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ mediaId: string }> }
) {
  try {
    const { mediaId } = await params

    if (!mediaId || !/^[A-Za-z0-9_-]+$/.test(mediaId)) {
      return NextResponse.json(
        { error: 'Media ID is required' },
        { status: 400 }
      )
    }

    const supabase = await createClient()

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('account_id')
      .eq('user_id', user.id)
      .maybeSingle()
    const accountId = profile?.account_id as string | undefined
    if (!accountId) {
      return NextResponse.json(
        { error: 'Your profile is not linked to an account.' },
        { status: 403 },
      )
    }

    // Bind mediaId to a message this account already stored. Prevents
    // authenticated users from fetching arbitrary Meta media IDs with
    // the business token.
    const mediaPath = `/api/whatsapp/media/${mediaId}`
    const { data: owned, error: ownedErr } = await supabase
      .from('messages')
      .select('id, conversations!inner(account_id)')
      .eq('conversations.account_id', accountId)
      .eq('media_url', mediaPath)
      .limit(1)
      .maybeSingle()

    if (ownedErr || !owned) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    const { data: config, error: configError } = await supabase
      .from('whatsapp_config')
      .select(WHATSAPP_CONFIG_SEND_SELECT)
      .eq('account_id', accountId)
      .single()

    if (configError || !config) {
      return NextResponse.json(
        { error: 'WhatsApp not configured' },
        { status: 400 }
      )
    }

    const accessToken = decrypt(config.access_token)

    const mediaInfo = await getMediaUrl({ mediaId, accessToken })

    let downloadHost: string
    try {
      downloadHost = new URL(mediaInfo.url).hostname
    } catch {
      return NextResponse.json({ error: 'Invalid media URL' }, { status: 502 })
    }
    if (!isAllowedMetaMediaHost(downloadHost)) {
      console.error(
        '[whatsapp/media] blocked non-Meta download host:',
        downloadHost,
      )
      return NextResponse.json({ error: 'Invalid media URL' }, { status: 502 })
    }

    const { buffer, contentType } = await downloadMedia({
      downloadUrl: mediaInfo.url,
      accessToken,
    })

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType || mediaInfo.mimeType || 'application/octet-stream',
        // Private: must not land in shared CDN/proxy caches without a session.
        'Cache-Control': 'private, max-age=86400',
      },
    })
  } catch (error) {
    console.error('Error in WhatsApp media GET:', error)
    return NextResponse.json(
      { error: 'Failed to fetch media' },
      { status: 500 }
    )
  }
}
