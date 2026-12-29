import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePreferences, defaults } from './preferences';
import { notifyInbound, parseSubscription } from './send';

const { rpc, sendNotification } = vi.hoisted(() => ({
  rpc: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({ rpc }) }));
vi.mock('web-push', () => ({ sendNotification }));
const device = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/example',
  auth: 'x'.repeat(22),
  p256dh: 'B'.repeat(87),
  id: 'device',
  sound: true,
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
describe('desktop notifications', () => {
  it('rejects non-provider URLs and malformed keys', () => {
    const sub = { endpoint: device.endpoint, keys: device };
    expect(parseSubscription(sub)?.endpoint).toBe(device.endpoint);
    for (const endpoint of [
      'https://fcm.googleapis.com.example.org',
      'https://notpush.apple.com',
      'http://fcm.googleapis.com',
      'https://localhost',
      'https://fcm.googleapis.com:8080',
    ]) {
      expect(parseSubscription({ ...sub, endpoint })).toBeNull();
    }
    expect(parseSubscription({ ...sub, keys: {} })).toBeNull();
  });
  it('limits preferences to known boolean flags', () => {
    expect(parsePreferences({ ...defaults, preview: 'true' })).toBeNull();
    expect(parsePreferences({ ...defaults, user_id: 'someone' })).toEqual(
      defaults
    );
    expect(defaults.preview).toBe(false);
    expect(defaults.others).toBe(false);
  });
  it('does not query recipients without keys', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    await notifyInbound('workspace', 'chat', 'Alex', 'Secret');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('omits private content by default and respects preview and sound preferences', async () => {
    for (const key of ['PUBLIC_KEY', 'PRIVATE_KEY', 'SUBJECT'])
      vi.stubEnv('VAPID_' + key, 'test');
    rpc.mockResolvedValue({
      data: [device, { ...device, preview: true, sound: false }],
    });
    sendNotification.mockResolvedValue({});
    await notifyInbound('workspace', 'chat', 'Alex', 'Secret');
    expect(rpc).toHaveBeenCalledWith('desktop_recipients', {
      p_account: 'workspace',
      p_chat: 'chat',
    });
    const payloads = sendNotification.mock.calls.map((call) =>
      JSON.parse(call[1])
    );
    expect(payloads[0]).not.toHaveProperty('name');
    expect(payloads[0]).not.toHaveProperty('text');
    expect(payloads[1]).toMatchObject({
      chat: 'chat',
      name: 'Alex',
      text: 'Secret',
      sound: false,
    });
  });
});
