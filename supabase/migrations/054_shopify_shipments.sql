-- ============================================================
-- 054_shopify_shipments.sql — Name + tracking from Shopify
-- fulfillments, for the Orders / Shipments dashboard menu.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS shopify_shipments (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  shop_domain             text NOT NULL,
  shopify_order_id        text NOT NULL,
  shopify_fulfillment_id  text,
  dedupe_key              text NOT NULL,
  order_number            text,
  customer_name           text,
  customer_phone          text,
  tracking_number         text,
  tracking_url            text,
  carrier                 text,
  conversation_id         uuid REFERENCES conversations(id) ON DELETE SET NULL,
  contact_id              uuid REFERENCES contacts(id) ON DELETE SET NULL,
  whatsapp_sent_at        timestamptz,
  source                  text NOT NULL DEFAULT 'webhook'
    CHECK (source IN ('webhook', 'sync')),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shopify_shipments_dedupe UNIQUE (account_id, shop_domain, dedupe_key)
);

CREATE INDEX IF NOT EXISTS shopify_shipments_account_created_idx
  ON shopify_shipments (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS shopify_shipments_account_order_idx
  ON shopify_shipments (account_id, order_number);

ALTER TABLE shopify_shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shopify_shipments_select ON shopify_shipments;
CREATE POLICY shopify_shipments_select ON shopify_shipments FOR SELECT
  USING (is_account_member(account_id));

COMMENT ON TABLE shopify_shipments IS
  'Customer name + shipping / tracking IDs from Shopify fulfillments.';
