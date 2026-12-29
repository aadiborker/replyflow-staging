'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DEFAULT_SEND_WINDOW_END,
  DEFAULT_SEND_WINDOW_START,
  isValidSendWindowRange,
} from '@/lib/broadcasts/send-window';

export interface SendWindowFormValue {
  enabled: boolean;
  start: string;
  end: string;
}

interface SendWindowFieldsProps {
  value: SendWindowFormValue;
  onChange: (value: SendWindowFormValue) => void;
  disabled?: boolean;
  labels: {
    enable: string;
    hint: string;
    start: string;
    end: string;
    invalidRange: string;
  };
}

export function defaultSendWindowFormValue(
  overrides?: Partial<SendWindowFormValue>,
): SendWindowFormValue {
  return {
    enabled: false,
    start: DEFAULT_SEND_WINDOW_START,
    end: DEFAULT_SEND_WINDOW_END,
    ...overrides,
  };
}

export function SendWindowFields({
  value,
  onChange,
  disabled,
  labels,
}: SendWindowFieldsProps) {
  const rangeInvalid =
    value.enabled && !isValidSendWindowRange(value.start, value.end);

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card/50 p-4">
      <label className="flex items-start gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.enabled}
          disabled={disabled}
          onChange={(e) =>
            onChange({
              ...value,
              enabled: e.target.checked,
              start: value.start || DEFAULT_SEND_WINDOW_START,
              end: value.end || DEFAULT_SEND_WINDOW_END,
            })
          }
        />
        <span>
          <span className="font-medium">{labels.enable}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {labels.hint}
          </span>
        </span>
      </label>

      {value.enabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="send-window-start" className="text-xs text-muted-foreground">
              {labels.start}
            </Label>
            <Input
              id="send-window-start"
              type="time"
              value={value.start}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, start: e.target.value })}
              className="border-border bg-muted text-foreground max-w-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="send-window-end" className="text-xs text-muted-foreground">
              {labels.end}
            </Label>
            <Input
              id="send-window-end"
              type="time"
              value={value.end}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, end: e.target.value })}
              className="border-border bg-muted text-foreground max-w-xs"
            />
          </div>
          {rangeInvalid && (
            <p className="text-xs text-red-700 sm:col-span-2">{labels.invalidRange}</p>
          )}
        </div>
      )}
    </div>
  );
}
