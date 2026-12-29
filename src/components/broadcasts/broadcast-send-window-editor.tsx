'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  defaultSendWindowFormValue,
  SendWindowFields,
  type SendWindowFormValue,
} from '@/components/broadcasts/send-window-fields';
import { isValidSendWindowRange } from '@/lib/broadcasts/send-window';

export interface SavedSendWindow {
  send_window_enabled: boolean;
  send_window_start: string | null;
  send_window_end: string | null;
  send_window_timezone?: string;
}

interface BroadcastSendWindowEditorProps {
  broadcastId: string;
  enabled: boolean;
  start: string | null | undefined;
  end: string | null | undefined;
  disabled?: boolean;
  /** Lightweight sync — do not reload all recipients here. */
  onSaved: (saved: SavedSendWindow) => void;
}

/**
 * Owns send-window form state locally so toggling the checkbox does not
 * re-render the parent broadcast detail page (which may have ~10k rows).
 */
export function BroadcastSendWindowEditor({
  broadcastId,
  enabled,
  start,
  end,
  disabled,
  onSaved,
}: BroadcastSendWindowEditorProps) {
  const t = useTranslations('Broadcasts.detail');
  const [form, setForm] = useState<SendWindowFormValue>(() =>
    defaultSendWindowFormValue({
      enabled,
      start: (start ?? '09:00').slice(0, 5),
      end: (end ?? '18:00').slice(0, 5),
    }),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(
      defaultSendWindowFormValue({
        enabled,
        start: (start ?? '09:00').slice(0, 5),
        end: (end ?? '18:00').slice(0, 5),
      }),
    );
  }, [broadcastId, enabled, start, end]);

  const invalid =
    form.enabled && !isValidSendWindowRange(form.start, form.end);

  async function handleSave() {
    if (invalid) {
      toast.error(t('sendWindow.invalidRange'));
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/broadcasts/${broadcastId}/send-window`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: form.enabled,
          start: form.start,
          end: form.end,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || t('sendWindow.saveFailed'));
      }
      const saved = result?.broadcast as SavedSendWindow | undefined;
      toast.success(t('sendWindow.saved'));
      if (saved) {
        onSaved({
          send_window_enabled: Boolean(saved.send_window_enabled),
          send_window_start: saved.send_window_start ?? null,
          send_window_end: saved.send_window_end ?? null,
          send_window_timezone: saved.send_window_timezone,
        });
      } else {
        onSaved({
          send_window_enabled: form.enabled,
          send_window_start: form.enabled ? form.start : null,
          send_window_end: form.enabled ? form.end : null,
        });
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t('sendWindow.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <SendWindowFields
        value={form}
        onChange={setForm}
        disabled={disabled || saving}
        labels={{
          enable: t('sendWindow.enable'),
          hint: t('sendWindow.hint'),
          start: t('sendWindow.start'),
          end: t('sendWindow.end'),
          invalidRange: t('sendWindow.invalidRange'),
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || saving || invalid}
          onClick={() => void handleSave()}
          className="border-border text-muted-foreground"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          {saving ? t('sendWindow.saving') : t('sendWindow.save')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('sendWindow.editHint')}</p>
      </div>
    </div>
  );
}
