ALTER TABLE public.woocommerce_connections
  ADD COLUMN IF NOT EXISTS read_only_polling boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS polled_through timestamptz;
