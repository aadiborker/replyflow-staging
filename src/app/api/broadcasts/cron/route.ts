import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/automations/admin-client';
import { drainBroadcasts } from '@/lib/broadcasts/drain';

export const maxDuration = 300;

/**
 * Drain due scheduled broadcasts + paused/sending windowed campaigns.
 * Prefer piggybacking via `/api/automations/cron` (already scheduled);
 * this endpoint remains for direct pingers.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }
  const supplied = request.headers.get('x-cron-secret') ?? '';
  const suppliedBuf = Buffer.from(supplied);
  const expectedBuf = Buffer.from(expected);
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await drainBroadcasts(supabaseAdmin());
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'drain failed';
    console.error('[broadcasts/cron]', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
