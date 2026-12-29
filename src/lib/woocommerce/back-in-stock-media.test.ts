import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/webhooks/ssrf', () => ({ isDeliverableUrl: vi.fn(async () => true) }));
vi.mock('@/lib/whatsapp/meta-api', () => ({ uploadWhatsAppImage: vi.fn(async () => 'media-123') }));

import { uploadWhatsAppImage } from '@/lib/whatsapp/meta-api';
import { uploadBackInStockImage } from './back-in-stock-media';

describe('uploadBackInStockImage', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it('uploads the product bytes and returns Meta media id', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'image/jpeg' },
    }));
    const id = await uploadBackInStockImage({
      imageUrl: 'https://gramarajya.com/product.jpg',
      phoneNumberId: '123',
      accessToken: 'token',
    });
    expect(id).toBe('media-123');
    expect(uploadWhatsAppImage).toHaveBeenCalledWith(expect.objectContaining({
      phoneNumberId: '123',
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([1, 2, 3]),
    }));
  });

  it('rejects non-image responses before upload', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('<html></html>', {
      headers: { 'content-type': 'text/html' },
    }));
    await expect(uploadBackInStockImage({
      imageUrl: 'https://gramarajya.com/product.jpg',
      phoneNumberId: '123',
      accessToken: 'token',
    })).rejects.toThrow('must be JPEG or PNG');
  });

  it('follows one public image redirect', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: '/uploads/product.jpg' },
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array([4, 5]), {
        headers: { 'content-type': 'image/jpeg' },
      }));
    await uploadBackInStockImage({
      imageUrl: 'https://gramarajya.com/product-image',
      phoneNumberId: '123',
      accessToken: 'token',
    });
    expect(fetch).toHaveBeenNthCalledWith(2, 'https://gramarajya.com/uploads/product.jpg', expect.any(Object));
  });
});
