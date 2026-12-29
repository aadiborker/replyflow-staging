ALTER TABLE public.message_templates
  ADD COLUMN availability text NOT NULL DEFAULT 'enabled'
  CHECK (availability IN ('enabled', 'disabled', 'archived'));
