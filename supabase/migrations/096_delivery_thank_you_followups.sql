ALTER TABLE public.shopify_connections
  ADD COLUMN thank_you_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN thank_you_template_name text,
  ADD COLUMN thank_you_delay_hours integer NOT NULL DEFAULT 24
    CHECK (thank_you_delay_hours BETWEEN 1 AND 720);

ALTER TABLE public.woocommerce_connections
  ADD COLUMN thank_you_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN thank_you_template_name text,
  ADD COLUMN thank_you_delay_hours integer NOT NULL DEFAULT 24
    CHECK (thank_you_delay_hours BETWEEN 1 AND 720);

CREATE TABLE public.delivery_thank_you_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('shopify', 'woocommerce')),
  order_id text NOT NULL,
  delivery_message_id text NOT NULL,
  phone text NOT NULL,
  customer_name text,
  template_name text NOT NULL,
  template_language text NOT NULL,
  delay_hours integer NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_delivery'
    CHECK (status IN ('awaiting_delivery', 'pending', 'sending', 'sent', 'failed', 'cancelled')),
  delivered_at timestamptz,
  run_at timestamptz,
  sent_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, platform, order_id),
  UNIQUE (account_id, delivery_message_id)
);

CREATE INDEX delivery_thank_you_due_idx
  ON public.delivery_thank_you_followups (run_at)
  WHERE status = 'pending';

ALTER TABLE public.delivery_thank_you_followups ENABLE ROW LEVEL SECURITY;
