-- ============================================================
-- 057_attributed_orders.sql — UTM order attribution for Reports
--
-- Shopify/Woo order creates persist total + UTM (from landing_site
-- / Woo attribution meta) so Reports can show clicks → conversions
-- by campaign (Flows + template CTAs).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS attributed_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id         uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  platform           text NOT NULL
                       CHECK (platform IN ('shopify', 'woocommerce')),
  store_key          text NOT NULL,
  external_order_id  text NOT NULL,
  order_number       text,
  currency           text,
  total_price        numeric(14, 2) NOT NULL DEFAULT 0,
  utm_source         text,
  utm_medium         text,
  utm_campaign       text,
  utm_content        text,
  landing_site       text,
  customer_phone     text,
  customer_email     text,
  ordered_at         timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attributed_orders_unique
    UNIQUE (account_id, platform, store_key, external_order_id)
);

CREATE INDEX IF NOT EXISTS attributed_orders_account_ordered_idx
  ON attributed_orders (account_id, ordered_at DESC);

CREATE INDEX IF NOT EXISTS attributed_orders_account_campaign_idx
  ON attributed_orders (account_id, utm_campaign);

ALTER TABLE attributed_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS attributed_orders_select ON attributed_orders;
CREATE POLICY attributed_orders_select ON attributed_orders FOR SELECT
  USING (is_account_member(account_id));

-- Writes go through the service-role webhook path.

COMMENT ON TABLE attributed_orders IS
  'Orders with UTM params for WhatsApp conversion reporting.';
