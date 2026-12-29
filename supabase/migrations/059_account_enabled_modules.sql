-- ============================================================
-- 059_account_enabled_modules.sql
--
-- Per-company feature packs. Admin+ toggles these in Settings →
-- Company. Column default is the full module set so existing tenants
-- keep today's product until they opt out. An explicit empty array
-- means all optional modules are off.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS enabled_modules TEXT[] NOT NULL DEFAULT ARRAY[
    'flows',
    'commerce',
    'broadcasts',
    'pipelines',
    'automations',
    'ai_agents',
    'reports_usage'
  ]::TEXT[];

COMMENT ON COLUMN accounts.enabled_modules IS
  'Optional product modules for this account. Default = full set; [] = none.';
