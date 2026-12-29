import type { SupabaseClient } from '@supabase/supabase-js';
import {
  type RecipientFilter,
  fetchAllRecipientsForExport,
} from '@/lib/broadcasts/recipients-query';

const EXPORT_BUCKET = 'account-exports';

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\n');
}

export type BroadcastExportFilters = {
  statusFilter: RecipientFilter;
  errorCodeFilter: string | null;
  buttonFilter: string | null;
};

/**
 * Build recipient CSV server-side, upload to private storage, mark job ready.
 * Uses the service-role client so RLS/storage policies don't block the worker.
 */
export async function runBroadcastRecipientExport(args: {
  admin: SupabaseClient;
  jobId: string;
  accountId: string;
  broadcastId: string;
  broadcastName: string;
  filters: BroadcastExportFilters;
}): Promise<void> {
  const { admin, jobId, accountId, broadcastId, broadcastName, filters } = args;

  await admin
    .from('data_exports')
    .update({ status: 'processing' })
    .eq('id', jobId);

  try {
    const recipients = await fetchAllRecipientsForExport(admin, broadcastId, filters);
    const header = [
      'Contact',
      'Phone',
      'Status',
      'Sent',
      'Delivered',
      'Read',
      'Button',
      'Error',
    ];
    const rows = recipients.map((r) => [
      r.contact?.name ?? '',
      r.contact?.phone ?? '',
      r.status,
      r.sent_at ?? '',
      r.delivered_at ?? '',
      r.read_at ?? '',
      r.tapped_button ?? '',
      r.error_message ?? '',
    ]);
    const csv = toCsv([header, ...rows]);
    const safeName = broadcastName.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'broadcast';
    const fileName = `broadcast-${safeName}-${broadcastId.slice(0, 8)}.csv`;
    const storagePath = `account-${accountId}/exports/${jobId}.csv`;

    const { error: uploadError } = await admin.storage
      .from(EXPORT_BUCKET)
      .upload(storagePath, Buffer.from(csv, 'utf8'), {
        contentType: 'text/csv;charset=utf-8',
        upsert: true,
      });
    if (uploadError) throw new Error(uploadError.message);

    await admin
      .from('data_exports')
      .update({
        status: 'ready',
        file_name: fileName,
        storage_path: storagePath,
        row_count: recipients.length,
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq('id', jobId);
  } catch (err) {
    await admin
      .from('data_exports')
      .update({
        status: 'failed',
        error_message: err instanceof Error ? err.message : 'Export failed',
        completed_at: new Date().toISOString(),
      })
      .eq('id', jobId);
  }
}

export async function createSignedExportUrl(
  admin: SupabaseClient,
  storagePath: string,
  expiresInSeconds = 60 * 15,
): Promise<string> {
  const { data, error } = await admin.storage
    .from(EXPORT_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Failed to create download URL');
  }
  return data.signedUrl;
}
