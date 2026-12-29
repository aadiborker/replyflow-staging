import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getFlowTemplate } from '@/lib/flows/templates';
import { resolveFallbackPolicy } from '@/lib/flows/fallback';
import { rewriteFlowNodesWithTrackedLinks } from '@/lib/tracking/tracked-links';

/**
 * POST /api/flows/[id]/from-template
 * Replace the flow's node graph from a built-in template (e.g. campco_shop),
 * rewriting carousel Buy URLs to tracked /l/{code} links with UTMs.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole('agent');
  } catch (err) {
    return toErrorResponse(err);
  }

  const { id: flowId } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    template_slug?: string;
  } | null;
  const templateSlug = body?.template_slug?.trim() || 'campco_shop';
  const template = getFlowTemplate(templateSlug);
  if (!template) {
    return NextResponse.json(
      { error: `Unknown template_slug "${templateSlug}"` },
      { status: 400 },
    );
  }

  const { data: flow, error: flowErr } = await supabase
    .from('flows')
    .select('id, account_id, name, fallback_policy')
    .eq('id', flowId)
    .maybeSingle();
  if (flowErr || !flow) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const accountId = flow.account_id as string;
  const admin = supabaseAdmin();

  const nodes = await rewriteFlowNodesWithTrackedLinks(admin, {
    accountId,
    flowId,
    nodes: template.nodes.map((n) => ({
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config,
    })),
  });

  const { error: delErr } = await admin
    .from('flow_nodes')
    .delete()
    .eq('flow_id', flowId);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  if (nodes.length > 0) {
    const { error: insErr } = await admin.from('flow_nodes').insert(
      nodes.map((n) => ({
        flow_id: flowId,
        node_key: n.node_key,
        node_type: n.node_type,
        config: n.config,
      })),
    );
    if (insErr) {
      return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
  }

  const now = new Date().toISOString();
  await admin
    .from('flows')
    .update({
      description: template.description,
      trigger_type: template.trigger_type,
      trigger_config: template.trigger_config,
      ...(template.fallback_policy && {
        fallback_policy: resolveFallbackPolicy({
          ...resolveFallbackPolicy(flow.fallback_policy),
          ...template.fallback_policy,
        }),
      }),
      entry_node_id: template.entry_node_id,
      updated_at: now,
    })
    .eq('id', flowId);

  return NextResponse.json({
    ok: true,
    flow_id: flowId,
    template_slug: templateSlug,
    node_count: nodes.length,
  });
}
