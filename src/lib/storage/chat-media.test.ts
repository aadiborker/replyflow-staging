import { describe, expect, it } from 'vitest';

import { chatMediaObjectPath, isChatMediaStorageUrl } from './chat-media';

describe('chatMediaObjectPath', () => {
  it('accepts raw account paths', () => {
    expect(chatMediaObjectPath('account-abc/1-photo.jpg')).toBe(
      'account-abc/1-photo.jpg',
    );
  });

  it('parses legacy public URLs', () => {
    expect(
      chatMediaObjectPath(
        'https://x.supabase.co/storage/v1/object/public/chat-media/account-abc/1-photo.jpg',
      ),
    ).toBe('account-abc/1-photo.jpg');
  });

  it('detects chat-media storage URLs', () => {
    expect(
      isChatMediaStorageUrl(
        'https://x.supabase.co/storage/v1/object/public/chat-media/account-abc/1-photo.jpg',
      ),
    ).toBe(true);
    expect(isChatMediaStorageUrl('/api/whatsapp/media/123')).toBe(false);
  });
});
