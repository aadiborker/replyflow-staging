-- ============================================================
-- 050_tracked_outbound_links.sql — click tracking for WhatsApp CTAs
--
-- Meta does not webhook URL / carousel CTA taps. We wrap destination
-- URLs (with UTMs) behind a short /l/{code} redirect on our host,
-- log each hit, then 302 to the Shopify/product URL.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS tracked_outbound_links (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code             text NOT NULL,
  label            text,
  destination_url  text NOT NULL,
  utm_source       text,
  utm_medium       text,
  utm_campaign     text,
  utm_content      text,
  source_kind      text NOT NULL DEFAULT 'flow_carousel',
  flow_id          uuid REFERENCES flows(id) ON DELETE SET NULL,
  click_count      integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tracked_outbound_links_code_unique UNIQUE (code),
  CONSTRAINT tracked_outbound_links_click_count_nonneg CHECK (click_count >= 0)
);

CREATE INDEX IF NOT EXISTS tracked_outbound_links_account_id_idx
  ON tracked_outbound_links (account_id);

CREATE INDEX IF NOT EXISTS tracked_outbound_links_flow_id_idx
  ON tracked_outbound_links (flow_id);

CREATE TABLE IF NOT EXISTS tracked_outbound_link_clicks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id     uuid NOT NULL REFERENCES tracked_outbound_links(id) ON DELETE CASCADE,
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  clicked_at  timestamptz NOT NULL DEFAULT now(),
  user_agent  text,
  referer     text
);

CREATE INDEX IF NOT EXISTS tracked_outbound_link_clicks_link_id_idx
  ON tracked_outbound_link_clicks (link_id);

CREATE INDEX IF NOT EXISTS tracked_outbound_link_clicks_account_clicked_idx
  ON tracked_outbound_link_clicks (account_id, clicked_at DESC);

ALTER TABLE tracked_outbound_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE tracked_outbound_link_clicks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tracked_outbound_links_select ON tracked_outbound_links;
CREATE POLICY tracked_outbound_links_select ON tracked_outbound_links FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS tracked_outbound_link_clicks_select ON tracked_outbound_link_clicks;
CREATE POLICY tracked_outbound_link_clicks_select ON tracked_outbound_link_clicks FOR SELECT
  USING (is_account_member(account_id));

-- Writes go through the service-role client (redirect + clone paths).
