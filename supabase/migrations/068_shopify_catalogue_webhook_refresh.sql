ALTER TABLE public.shopify_connections
  ADD COLUMN IF NOT EXISTS catalogue_refresh_revision bigint NOT NULL DEFAULT 0;

ALTER TABLE public.shopify_catalogues
  ADD COLUMN IF NOT EXISTS refresh_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS refreshed_revision bigint;

CREATE OR REPLACE FUNCTION public.request_shopify_catalogue_refresh(target_shop text)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  UPDATE public.shopify_connections
  SET catalogue_refresh_revision = catalogue_refresh_revision + 1
  WHERE shop_domain = target_shop;
$$;

REVOKE ALL ON FUNCTION public.request_shopify_catalogue_refresh(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_shopify_catalogue_refresh(text) TO service_role;
