-- ============================================================
-- 088_campco_website_leaf_no_welcome.sql
--
-- "Open full website" was looping back to welcome (start menu)
-- via next_node_key. Make those send_message nodes leaves so
-- only the website text is sent.
-- Idempotent.
-- ============================================================

UPDATE public.flow_nodes
SET config = config - 'next_node_key'
WHERE node_type = 'send_message'
  AND node_key = 'website'
  AND config->>'next_node_key' = 'welcome'
  AND coalesce(config->>'text', '') ILIKE '%campcocart.com%';
