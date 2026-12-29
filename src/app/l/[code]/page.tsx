import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { TrackLanding } from '@/components/tracking/track-landing';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  recordTrackedLinkClick,
  shouldShowTrackLandingPage,
} from '@/lib/tracking/tracked-links';

/**
 * Public tracked CTA: GET /l/{code}
 * - order_shipped with a tracking ID → copy landing page, then Open tracker
 * - everything else → log click and 302 to destination (unchanged)
 */
export default async function TrackedLinkPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: raw } = await params;
  const code = (raw ?? '').trim();
  if (!code || !/^[A-Za-z0-9_-]{6,32}$/.test(code)) {
    redirect('/');
  }

  const headerStore = await headers();
  const result = await recordTrackedLinkClick(supabaseAdmin(), {
    code,
    userAgent: headerStore.get('user-agent'),
    referer: headerStore.get('referer'),
  });

  if (!result?.destinationUrl) {
    redirect('/');
  }

  if (
    shouldShowTrackLandingPage({
      sourceKind: result.sourceKind,
      displayCode: result.displayCode,
    }) &&
    result.displayCode
  ) {
    return (
      <TrackLanding
        trackingNumber={result.displayCode}
        destinationUrl={result.destinationUrl}
        title="Track your order"
      />
    );
  }

  redirect(result.destinationUrl);
}
