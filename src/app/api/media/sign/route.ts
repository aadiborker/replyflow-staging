import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import {
  CHAT_MEDIA_BUCKET,
  CHAT_MEDIA_SIGNED_TTL_SECONDS,
  chatMediaObjectPath,
} from '@/lib/storage/chat-media';

/**
 * Mint a short-lived signed URL for a private chat-media object the
 * caller’s account owns. Used by the inbox UI after migration 086.
 *
 * GET /api/media/sign?path=account-<uuid>/file.jpg
 * GET /api/media/sign?url=<legacy public or signed URL>
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const raw =
      searchParams.get('path')?.trim() ||
      searchParams.get('url')?.trim() ||
      '';
    const path = chatMediaObjectPath(raw) ?? (raw.includes('/') ? raw : null);
    if (!path || !path.startsWith('account-')) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('account_id')
      .eq('user_id', user.id)
      .maybeSingle();
    const accountId = profile?.account_id as string | undefined;
    if (!accountId || !path.startsWith(`account-${accountId}/`)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data, error } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .createSignedUrl(path, CHAT_MEDIA_SIGNED_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return NextResponse.json(
        { error: error?.message || 'Could not sign URL' },
        { status: 500 },
      );
    }

    return NextResponse.json({
      signedUrl: data.signedUrl,
      path,
      expiresIn: CHAT_MEDIA_SIGNED_TTL_SECONDS,
    });
  } catch (err) {
    console.error('[media/sign]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
