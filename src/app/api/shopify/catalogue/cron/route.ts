import { timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { syncDueCampcoWebsiteCatalogue, syncDueShopifyCatalogue } from '@/lib/shopify/catalogue-sync';
import { getShopifyCatalogueShop } from '@/lib/shopify/config';

export const maxDuration = 240;

export async function GET(request: Request) {
  const secret = process.env.AUTOMATION_CRON_SECRET;
  if (!secret) return Response.json({ error: 'cron not configured' }, { status: 503 });

  const expected = Buffer.from(secret);
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (new URL(request.url).searchParams.get('source') === 'campco-website') {
      return Response.json(await syncDueCampcoWebsiteCatalogue(supabaseAdmin()));
    }
    const shop = getShopifyCatalogueShop();
    if (!shop) return Response.json({ status: 'disabled' });
    const result = await syncDueShopifyCatalogue(supabaseAdmin(), shop);
    return Response.json(result, { status: result.status === 'shop_not_connected' ? 503 : 200 });
  } catch (error) {
    console.error('[shopify/catalogue/cron]', error);
    return Response.json({ error: 'Catalogue sync failed' }, { status: 500 });
  }
}
