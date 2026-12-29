ALTER TABLE public.flow_registrations
  ADD COLUMN flow_id uuid REFERENCES public.flows(id) ON DELETE SET NULL;

-- Older entries recorded only a campaign key. Assign them when exactly
-- one flow in the account uses that campaign.
WITH candidates AS (
  SELECT f.account_id, n.config->'registration'->>'campaign' AS campaign,
         (array_agg(DISTINCT f.id))[1] AS flow_id
  FROM public.flows f
  JOIN public.flow_nodes n ON n.flow_id = f.id
  WHERE n.node_type = 'send_message' AND n.config->'registration'->>'campaign' IS NOT NULL
  GROUP BY f.account_id, n.config->'registration'->>'campaign'
  HAVING count(DISTINCT f.id) = 1
)
UPDATE public.flow_registrations r
SET flow_id = c.flow_id
FROM candidates c
WHERE r.account_id = c.account_id AND r.campaign = c.campaign;

ALTER TABLE public.flow_registrations
  DROP CONSTRAINT flow_registrations_pkey,
  ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ADD UNIQUE (account_id, flow_id, campaign, phone);

CREATE INDEX flow_registrations_listing_idx
  ON public.flow_registrations (account_id, flow_id, id DESC);
