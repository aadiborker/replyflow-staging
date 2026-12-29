CREATE TABLE public.campco_website_catalogue (
  site text PRIMARY KEY CHECK (site = 'campcocart.com'),
  products jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(products) = 'array'),
  synced_at timestamptz,
  next_attempt_at timestamptz NOT NULL,
  last_error text
);

ALTER TABLE public.campco_website_catalogue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.campco_website_catalogue FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.campco_website_catalogue TO service_role;
