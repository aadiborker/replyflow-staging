// GET  /api/account/shopify/shipments — list stored name + tracking IDs
// POST /api/account/shopify/shipments — sync recent fulfillments from Shopify

import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { syncShipmentsFromShopify } from '@/lib/shopify/shipments';
import { decrypt } from '@/lib/whatsapp/encryption';

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim();
    const limit = Math.min(
      Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1),
      200,
    );

    let query = ctx.supabase
      .from('shopify_shipments')
      .select(
        'id, shop_domain, shopify_order_id, order_number, customer_name, customer_phone, tracking_number, tracking_url, carrier, conversation_id, whatsapp_sent_at, source, created_at, updated_at',
      )
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (q) {
      // ilike across common columns — PostgREST or() filter
      const safe = q.replace(/[%(),]/g, '');
      query = query.or(
        `customer_name.ilike.%${safe}%,order_number.ilike.%${safe}%,tracking_number.ilike.%${safe}%,customer_phone.ilike.%${safe}%`,
      );
    }

    const { data, error } = await query;
    if (error) {
      console.error('[GET /api/account/shopify/shipments]', error);
      return NextResponse.json(
        { error: 'Failed to load shipments' },
        { status: 500 },
      );
    }

    return NextResponse.json({ shipments: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST() {
  try {
    await requireRole('admin');
    const ctx = await getCurrentAccount();
    const db = supabaseAdmin();

    const { data: connection, error: connErr } = await db
      .from('shopify_connections')
      .select('shop_domain, access_token')
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (connErr || !connection?.shop_domain || !connection.access_token) {
      return NextResponse.json(
        { error: 'Shopify is not connected' },
        { status: 400 },
      );
    }

    let accessToken: string;
    try {
      accessToken = decrypt(connection.access_token as string);
    } catch {
      return NextResponse.json(
        { error: 'Could not decrypt Shopify token' },
        { status: 500 },
      );
    }

    const result = await syncShipmentsFromShopify(db, {
      accountId: ctx.accountId,
      shopDomain: connection.shop_domain as string,
      accessToken,
      limit: 50,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return toErrorResponse(err);
  }
}
