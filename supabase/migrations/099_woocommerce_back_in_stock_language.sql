-- Correct databases that already applied migration 098 with en_US.
ALTER TABLE public.woocommerce_connections
  ALTER COLUMN back_in_stock_template_language SET DEFAULT 'en';

UPDATE public.woocommerce_connections
SET back_in_stock_template_language = 'en'
WHERE back_in_stock_template_language = 'en_US'
  AND back_in_stock_template_name IS NULL;
