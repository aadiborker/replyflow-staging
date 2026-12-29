-- ============================================================
-- 080_woocommerce_abandoned_carts.sql
-- Cart Abandonment Recovery (CartFlows) plugin → WhatsApp.
-- Plugin already waits for cut-off; default extra delay is 0.
-- ============================================================

ALTER TABLE public.woocommerce_connections
  ADD COLUMN IF NOT EXISTS abandoned_template_name text,
  ADD COLUMN IF NOT EXISTS abandoned_template_language text NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS abandoned_delay_hours integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'woocommerce_connections_abandoned_delay_hours_check'
      AND conrelid = 'public.woocommerce_connections'::regclass
  ) THEN
    ALTER TABLE public.woocommerce_connections
      ADD CONSTRAINT woocommerce_connections_abandoned_delay_hours_check
      CHECK (abandoned_delay_hours >= 0 AND abandoned_delay_hours <= 168);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.woocommerce_abandoned_carts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  store_url            text NOT NULL,
  external_cart_id     text NOT NULL,
  phone                text,
  customer_name        text,
  checkout_url         text,
  email                text,
  item_count           integer,
  status               text NOT NULL DEFAULT 'pending',
  remind_at            timestamptz NOT NULL,
  sent_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT woocommerce_abandoned_carts_unique
    UNIQUE (store_url, external_cart_id),
  CONSTRAINT woocommerce_abandoned_carts_status_check
    CHECK (status IN ('pending', 'sent', 'cancelled', 'skipped'))
);

CREATE INDEX IF NOT EXISTS woocommerce_abandoned_carts_due_idx
  ON public.woocommerce_abandoned_carts (status, remind_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS woocommerce_abandoned_carts_account_id_idx
  ON public.woocommerce_abandoned_carts (account_id);

ALTER TABLE public.woocommerce_abandoned_carts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS woocommerce_abandoned_carts_select
  ON public.woocommerce_abandoned_carts;
CREATE POLICY woocommerce_abandoned_carts_select
  ON public.woocommerce_abandoned_carts
  FOR SELECT USING (public.is_account_member(account_id));

COMMENT ON TABLE public.woocommerce_abandoned_carts IS
  'Pending/sent abandoned-cart WhatsApp reminders from Cart Abandonment Recovery plugin webhooks.';
