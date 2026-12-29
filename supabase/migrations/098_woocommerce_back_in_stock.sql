ALTER TABLE public.woocommerce_connections
  ADD COLUMN back_in_stock_template_name text,
  ADD COLUMN back_in_stock_template_language text NOT NULL DEFAULT 'en';
