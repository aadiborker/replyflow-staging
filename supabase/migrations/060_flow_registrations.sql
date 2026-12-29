CREATE TABLE IF NOT EXISTS public.flow_registrations (
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  campaign text NOT NULL CHECK (btrim(campaign) <> ''),
  phone text NOT NULL CHECK (phone ~ '^[1-9][0-9]{6,14}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  registered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, campaign, phone)
);

ALTER TABLE public.flow_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.flow_registrations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.flow_registrations TO service_role;
