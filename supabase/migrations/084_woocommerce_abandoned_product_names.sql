-- Store product_names from Cart Abandonment Recovery for WhatsApp {{2}}.
ALTER TABLE public.woocommerce_abandoned_carts
  ADD COLUMN IF NOT EXISTS product_names text;
