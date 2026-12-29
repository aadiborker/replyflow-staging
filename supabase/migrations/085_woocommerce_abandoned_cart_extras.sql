-- Store cart_total + coupon_code from Cart Abandonment Recovery webhooks.
ALTER TABLE public.woocommerce_abandoned_carts
  ADD COLUMN IF NOT EXISTS cart_total text,
  ADD COLUMN IF NOT EXISTS coupon_code text;
