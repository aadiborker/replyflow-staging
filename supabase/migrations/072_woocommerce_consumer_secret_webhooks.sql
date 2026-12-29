-- Disable the legacy polling mode; order updates now arrive by webhook only.
UPDATE public.woocommerce_connections
SET read_only_polling = false,
    updated_at = now();
