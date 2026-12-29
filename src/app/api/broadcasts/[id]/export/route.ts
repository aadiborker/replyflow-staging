import { after, NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import {
  createSignedExportUrl,
  runBroadcastRecipientExport,
  type BroadcastExportFilters,
} from '@/lib/broadcasts/export-job';
import type { RecipientFilter } from '@/lib/broadcasts/recipients-query';

export const maxDuration = 300;

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const RECIPIENT_FILTERS = new Set([
  'all',
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
  'undelivered',
]);

function parseFilters(body: unknown): BroadcastExportFilters {
  const raw = (body ?? {}) as Record<string, unknown>;
  const status =
    typeof raw.statusFilter === 'string' && RECIPIENT_FILTERS.has(raw.statusFilter)
      ? (raw.statusFilter as RecipientFilter)
      : 'all';
  return {
    statusFilter: status,
    errorCodeFilter:
      typeof raw.errorCodeFilter === 'string' && raw.errorCodeFilter
        ? raw.errorCodeFilter
        : null,
    buttonFilter:
      typeof raw.buttonFilter === 'string' && raw.buttonFilter
        ? raw.buttonFilter
        : null,
  };
}

/**
 * POST — start an async broadcast recipient CSV export.
 * GET  — poll job status; when ready returns a short-lived signed download URL.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: broadcastId } = await params;
    if (!uuidPattern.test(broadcastId)) {
      return NextResponse.json({ error: 'Invalid broadcast id' }, { status: 400 });
    }

    const { supabase, accountId, userId } = await requireRole('agent');
    const body = await request.json().catch(() => ({}));
    const filters = parseFilters(body);

    const { data: broadcast, error: bcError } = await supabase
      .from('broadcasts')
      .select('id, name, account_id')
      .eq('id', broadcastId)
      .eq('account_id', accountId)
      .maybeSingle();
    if (bcError) throw bcError;
    if (!broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const { data: job, error: jobError } = await supabase
      .from('data_exports')
      .insert({
        account_id: accountId,
        user_id: userId,
        kind: 'broadcast_recipients',
        ref_id: broadcastId,
        status: 'pending',
      })
      .select('id')
      .single();
    if (jobError || !job) {
      throw new Error(jobError?.message || 'Failed to create export job');
    }

    const admin = supabaseAdmin();
    after(() =>
      runBroadcastRecipientExport({
        admin,
        jobId: job.id,
        accountId,
        broadcastId,
        broadcastName: broadcast.name as string,
        filters,
      }),
    );

    return NextResponse.json({ jobId: job.id, status: 'pending' });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: broadcastId } = await params;
    if (!uuidPattern.test(broadcastId)) {
      return NextResponse.json({ error: 'Invalid broadcast id' }, { status: 400 });
    }

    const { supabase, accountId } = await requireRole('agent');
    const jobId = new URL(request.url).searchParams.get('jobId')?.trim() ?? '';
    if (!uuidPattern.test(jobId)) {
      return NextResponse.json({ error: 'Invalid job id' }, { status: 400 });
    }

    const { data: job, error } = await supabase
      .from('data_exports')
      .select(
        'id, status, file_name, storage_path, error_message, row_count, ref_id, account_id',
      )
      .eq('id', jobId)
      .eq('account_id', accountId)
      .maybeSingle();
    if (error) throw error;
    if (!job || job.ref_id !== broadcastId) {
      return NextResponse.json({ error: 'Export job not found' }, { status: 404 });
    }

    if (job.status === 'ready' && job.storage_path) {
      const url = await createSignedExportUrl(
        supabaseAdmin(),
        job.storage_path as string,
      );
      return NextResponse.json({
        jobId: job.id,
        status: job.status,
        fileName: job.file_name,
        rowCount: job.row_count,
        downloadUrl: url,
      });
    }

    return NextResponse.json({
      jobId: job.id,
      status: job.status,
      fileName: job.file_name,
      rowCount: job.row_count,
      error: job.error_message,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
