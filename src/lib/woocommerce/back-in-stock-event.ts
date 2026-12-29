import crypto from 'crypto';

/** Distinguish separate mail-sent webhook deliveries on the same day. */
export function backInStockEventKey(params: {
  deliveryId: string;
  email: string;
  phone: string;
  productId: string;
  variationId: string;
  subscribedDate: string;
}): string {
  return crypto.createHash('sha256')
    .update(JSON.stringify([
      params.deliveryId,
      params.email.toLowerCase(),
      params.phone,
      params.productId,
      params.variationId,
      params.subscribedDate,
    ]))
    .digest('hex');
}
