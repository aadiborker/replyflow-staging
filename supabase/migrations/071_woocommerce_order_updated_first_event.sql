-- Treat the first order.updated delivery as a status transition. This lets
-- WooCommerce push updates without requiring a separate order.created hook.
CREATE OR REPLACE FUNCTION public.observe_woocommerce_order_status(
  p_account_id uuid, p_store_url text, p_order_id text,
  p_status text, p_modified_at timestamptz, p_is_update boolean
)
RETURNS uuid
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.woocommerce_order_statuses AS current_order
    (account_id, store_url, order_id, status, modified_at, transition_id)
  VALUES (
    p_account_id,
    p_store_url,
    p_order_id,
    p_status,
    p_modified_at,
    CASE WHEN p_is_update THEN gen_random_uuid() END
  )
  ON CONFLICT (account_id, store_url, order_id) DO UPDATE
    SET status = EXCLUDED.status,
        modified_at = EXCLUDED.modified_at,
        transition_id = CASE WHEN current_order.status <> EXCLUDED.status
                             THEN gen_random_uuid() END
    WHERE p_is_update AND current_order.modified_at <= EXCLUDED.modified_at
  RETURNING transition_id;
$$;
