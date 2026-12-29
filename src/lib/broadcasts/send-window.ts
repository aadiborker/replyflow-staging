/** Fixed product timezone for broadcast send windows. */
export const BROADCAST_SEND_WINDOW_TIMEZONE = 'Asia/Kolkata';

export const DEFAULT_SEND_WINDOW_START = '09:00';
export const DEFAULT_SEND_WINDOW_END = '18:00';

export interface SendWindowConfig {
  enabled: boolean;
  /** `HH:MM` or `HH:MM:SS` */
  start: string;
  /** `HH:MM` or `HH:MM:SS` */
  end: string;
  timezone?: string;
}

export interface BroadcastSendWindowFields {
  send_window_enabled: boolean;
  send_window_start: string | null;
  send_window_end: string | null;
  send_window_timezone: string;
}

/** Parse `HH:MM` / `HH:MM:SS` into minutes from midnight. */
export function parseTimeToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return hour * 60 + minute;
}

export function formatMinutesAsTime(totalMinutes: number): string {
  const mins = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Wall-clock minutes since midnight in the given IANA timezone. */
export function getZonedMinutes(
  now: Date,
  timeZone: string = BROADCAST_SEND_WINDOW_TIMEZONE,
): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    throw new Error(`Could not resolve local time for ${timeZone}`);
  }
  // Some engines emit 24:00 at midnight; normalize to 0.
  const normalizedHour = hour === 24 ? 0 : hour;
  return normalizedHour * 60 + minute;
}

export function isValidSendWindowRange(start: string, end: string): boolean {
  const startMins = parseTimeToMinutes(start);
  const endMins = parseTimeToMinutes(end);
  if (startMins == null || endMins == null) return false;
  return startMins < endMins;
}

/**
 * Inclusive start, exclusive end in local wall clock.
 * Overnight windows (end <= start) are not supported in v1.
 */
export function isWithinSendWindow(
  now: Date,
  config: Pick<SendWindowConfig, 'enabled' | 'start' | 'end' | 'timezone'>,
): boolean {
  if (!config.enabled) return true;
  const startMins = parseTimeToMinutes(config.start);
  const endMins = parseTimeToMinutes(config.end);
  if (startMins == null || endMins == null || startMins >= endMins) {
    return false;
  }
  const nowMins = getZonedMinutes(
    now,
    config.timezone || BROADCAST_SEND_WINDOW_TIMEZONE,
  );
  return nowMins >= startMins && nowMins < endMins;
}

/**
 * Approximate next window open as a UTC Date for UI copy.
 * Uses IST fixed offset (+05:30) — product timezone is Asia/Kolkata only.
 */
export function nextSendWindowOpenAt(
  now: Date,
  config: Pick<SendWindowConfig, 'enabled' | 'start' | 'end' | 'timezone'>,
): Date | null {
  if (!config.enabled) return null;
  if (isWithinSendWindow(now, config)) return now;

  const startMins = parseTimeToMinutes(config.start);
  const endMins = parseTimeToMinutes(config.end);
  if (startMins == null || endMins == null || startMins >= endMins) {
    return null;
  }

  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const localMs = now.getTime() + IST_OFFSET_MS;
  const dayStartUtc = Math.floor(localMs / 86_400_000) * 86_400_000 - IST_OFFSET_MS;
  const localMinutes = getZonedMinutes(now, BROADCAST_SEND_WINDOW_TIMEZONE);

  const openTodayUtc = dayStartUtc + startMins * 60_000;
  if (localMinutes < startMins) {
    return new Date(openTodayUtc);
  }
  // Already past today's window — next open is tomorrow at start.
  return new Date(openTodayUtc + 86_400_000);
}

export function normalizeSendWindowInput(input: {
  enabled: boolean;
  start?: string | null;
  end?: string | null;
}): SendWindowConfig | null {
  if (!input.enabled) {
    return {
      enabled: false,
      start: DEFAULT_SEND_WINDOW_START,
      end: DEFAULT_SEND_WINDOW_END,
      timezone: BROADCAST_SEND_WINDOW_TIMEZONE,
    };
  }
  const start = (input.start ?? DEFAULT_SEND_WINDOW_START).slice(0, 5);
  const end = (input.end ?? DEFAULT_SEND_WINDOW_END).slice(0, 5);
  if (!isValidSendWindowRange(start, end)) return null;
  return {
    enabled: true,
    start,
    end,
    timezone: BROADCAST_SEND_WINDOW_TIMEZONE,
  };
}

export function toBroadcastSendWindowFields(
  config: SendWindowConfig,
): BroadcastSendWindowFields {
  if (!config.enabled) {
    return {
      send_window_enabled: false,
      send_window_start: null,
      send_window_end: null,
      send_window_timezone: BROADCAST_SEND_WINDOW_TIMEZONE,
    };
  }
  return {
    send_window_enabled: true,
    send_window_start: config.start,
    send_window_end: config.end,
    send_window_timezone: BROADCAST_SEND_WINDOW_TIMEZONE,
  };
}

export function sendWindowFromBroadcast(row: {
  send_window_enabled?: boolean | null;
  send_window_start?: string | null;
  send_window_end?: string | null;
  send_window_timezone?: string | null;
}): SendWindowConfig {
  const enabled = Boolean(row.send_window_enabled);
  return {
    enabled,
    start: (row.send_window_start ?? DEFAULT_SEND_WINDOW_START).slice(0, 5),
    end: (row.send_window_end ?? DEFAULT_SEND_WINDOW_END).slice(0, 5),
    timezone: row.send_window_timezone || BROADCAST_SEND_WINDOW_TIMEZONE,
  };
}
