CREATE TABLE public.woocommerce_order_statuses (
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  store_url text NOT NULL,
  order_id text NOT NULL,
  status text NOT NULL,
  modified_at timestamptz NOT NULL,
  transition_id uuid,
  PRIMARY KEY (account_id, store_url, order_id)
);

ALTER TABLE public.woocommerce_order_statuses ENABLE ROW LEVEL SECURITY;

-- The first snapshot establishes a baseline. A later order.created delivery
-- must never overwrite a snapshot already seen through order.updated.
CREATE FUNCTION public.observe_woocommerce_order_status(
  p_account_id uuid, p_store_url text, p_order_id text,
  p_status text, p_modified_at timestamptz, p_is_update boolean
)
RETURNS uuid
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.woocommerce_order_statuses AS current_order
    (account_id, store_url, order_id, status, modified_at)
  VALUES (p_account_id, p_store_url, p_order_id, p_status, p_modified_at)
  ON CONFLICT (account_id, store_url, order_id) DO UPDATE
    SET status = EXCLUDED.status,
        modified_at = EXCLUDED.modified_at,
        transition_id = CASE WHEN current_order.status <> EXCLUDED.status
                             THEN gen_random_uuid() END
    WHERE p_is_update AND current_order.modified_at <= EXCLUDED.modified_at
  RETURNING transition_id;
$$;

REVOKE ALL ON FUNCTION public.observe_woocommerce_order_status(uuid, text, text, text, timestamptz, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.observe_woocommerce_order_status(uuid, text, text, text, timestamptz, boolean)
  TO service_role;
