-- ============================================================
-- 052_woocommerce_connections.sql — WooCommerce store ↔ ReplyFlow
--
-- API-key connect (consumer key/secret) + webhook secret for HMAC.
-- Order lifecycle → WhatsApp (confirm / shipped / delivered /
-- cancelled / payment failed). No abandoned-cart in v1.
--
-- Secrets are AES-256-GCM-encrypted (same ENCRYPTION_KEY as Shopify).
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS woocommerce_connections (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id               uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  store_url                text NOT NULL, -- normalized https origin, no trailing slash
  consumer_key             text NOT NULL, -- AES-256-GCM ciphertext
  consumer_secret          text NOT NULL, -- AES-256-GCM ciphertext
  webhook_secret           text NOT NULL, -- AES-256-GCM ciphertext (HMAC for inbound)
  order_template_name      text,
  order_template_language  text NOT NULL DEFAULT 'en',
  shipped_template_name    text,
  out_for_delivery_template_name text,
  delivered_template_name  text,
  cancelled_template_name  text,
  payment_failed_template_name text,
  webhook_ids              text[], -- WC REST webhook ids we registered
  installed_by             uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT woocommerce_connections_store_url_unique UNIQUE (store_url),
  CONSTRAINT woocommerce_connections_account_id_unique UNIQUE (account_id)
);

CREATE INDEX IF NOT EXISTS woocommerce_connections_account_id_idx
  ON woocommerce_connections (account_id);

ALTER TABLE woocommerce_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS woocommerce_connections_select ON woocommerce_connections;
CREATE POLICY woocommerce_connections_select ON woocommerce_connections FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS woocommerce_connections_insert ON woocommerce_connections;
CREATE POLICY woocommerce_connections_insert ON woocommerce_connections FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS woocommerce_connections_update ON woocommerce_connections;
CREATE POLICY woocommerce_connections_update ON woocommerce_connections FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS woocommerce_connections_delete ON woocommerce_connections;
CREATE POLICY woocommerce_connections_delete ON woocommerce_connections FOR DELETE
  USING (is_account_member(account_id, 'admin'));

COMMENT ON TABLE woocommerce_connections IS
  'Maps a WooCommerce store_url to a ReplyFlow account for order → WhatsApp.';

CREATE TABLE IF NOT EXISTS woocommerce_order_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  store_url         text NOT NULL,
  order_event_key   text NOT NULL,
  topic             text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT woocommerce_order_events_unique UNIQUE (store_url, order_event_key, topic)
);

CREATE INDEX IF NOT EXISTS woocommerce_order_events_account_id_idx
  ON woocommerce_order_events (account_id);

ALTER TABLE woocommerce_order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS woocommerce_order_events_select ON woocommerce_order_events;
CREATE POLICY woocommerce_order_events_select ON woocommerce_order_events FOR SELECT
  USING (is_account_member(account_id));

COMMENT ON TABLE woocommerce_order_events IS
  'Idempotency log: one WhatsApp send per WooCommerce order/topic.';
