import { isDeliverableUrl } from '@/lib/webhooks/ssrf';
import { uploadWhatsAppImage } from '@/lib/whatsapp/meta-api';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export async function uploadBackInStockImage(args: {
  imageUrl: string;
  phoneNumberId: string;
  accessToken: string;
}): Promise<string> {
  if (!(await isDeliverableUrl(args.imageUrl))) {
    throw new Error('Product image URL is not publicly reachable');
  }
  let response = await fetch(args.imageUrl, {
    redirect: 'manual',
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (!location) throw new Error('Product image redirected without a destination');
    const redirectedUrl = new URL(location, args.imageUrl).href;
    if (!(await isDeliverableUrl(redirectedUrl))) {
      throw new Error('Product image redirect is not publicly reachable');
    }
    response = await fetch(redirectedUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
  }
  if (!response.ok) throw new Error(`Product image returned HTTP ${response.status}`);
  const rawType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (rawType !== 'image/jpeg' && rawType !== 'image/png') {
    throw new Error(`Product image must be JPEG or PNG (got ${rawType ?? 'unknown'})`);
  }
  const declaredSize = Number(response.headers.get('content-length'));
  if (declaredSize > MAX_IMAGE_BYTES) throw new Error('Product image exceeds 5 MB');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Product image is empty or exceeds 5 MB');
  }
  return uploadWhatsAppImage({
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    bytes,
    mimeType: rawType,
  });
}
