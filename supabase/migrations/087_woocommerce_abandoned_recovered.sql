-- ============================================================
-- 087_woocommerce_abandoned_recovered.sql
-- Track carts that completed purchase after abandoned-cart recovery.
-- ============================================================

ALTER TABLE public.woocommerce_abandoned_carts
  DROP CONSTRAINT IF EXISTS woocommerce_abandoned_carts_status_check;

ALTER TABLE public.woocommerce_abandoned_carts
  ADD CONSTRAINT woocommerce_abandoned_carts_status_check
  CHECK (status IN ('pending', 'sent', 'cancelled', 'skipped', 'recovered'));

ALTER TABLE public.woocommerce_abandoned_carts
  ADD COLUMN IF NOT EXISTS recovered_at timestamptz,
  ADD COLUMN IF NOT EXISTS recovered_total numeric(14, 2),
  ADD COLUMN IF NOT EXISTS recovered_product_names text;

CREATE INDEX IF NOT EXISTS woocommerce_abandoned_carts_recovered_idx
  ON public.woocommerce_abandoned_carts (account_id, recovered_at DESC)
  WHERE status = 'recovered';

COMMENT ON COLUMN public.woocommerce_abandoned_carts.recovered_at IS
  'When Cart Abandonment Recovery posted order_status=completed for this cart.';
COMMENT ON COLUMN public.woocommerce_abandoned_carts.recovered_total IS
  'Order/cart total from the completed webhook payload.';
