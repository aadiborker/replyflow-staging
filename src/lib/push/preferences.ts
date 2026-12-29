export const defaults = {
  sound: true,
  preview: false,
  assigned: true,
  unassigned: true,
  others: false,
  active_chat: false,
  paused: false,
};
export type Preferences = typeof defaults;
export function parsePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null;
  const result = { ...defaults };
  for (const key of Object.keys(result) as (keyof Preferences)[]) {
    const flag = (value as Record<string, unknown>)[key];
    if (typeof flag !== 'boolean') return null;
    result[key] = flag;
  }
  return result;
}
