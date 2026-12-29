CREATE TABLE public.shopify_catalogues (
  connection_id uuid NOT NULL REFERENCES public.shopify_connections(id) ON DELETE CASCADE,
  shop_domain text NOT NULL,
  products jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at timestamptz,
  next_attempt_at timestamptz NOT NULL,
  last_error text,
  PRIMARY KEY (connection_id, shop_domain),
  CHECK (jsonb_typeof(products) = 'array')
);

ALTER TABLE public.shopify_catalogues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shopify_catalogues FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shopify_catalogues TO service_role;
