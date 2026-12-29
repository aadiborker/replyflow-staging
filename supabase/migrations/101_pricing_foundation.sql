-- Billing state is account-scoped. All mutations are server-owned; customer
-- sessions can only read their own subscription and add-on status.
create table if not exists public.account_subscriptions (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  plan text not null check (plan in ('basic', 'pro', 'premium')),
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  status text not null check (status in ('active', 'past_due', 'cancelled', 'expired')),
  paid_until timestamptz,
  razorpay_subscription_id text unique,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now(),
  check (status <> 'active' or paid_until is not null)
);

create table if not exists public.account_addons (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  addon text not null check (addon in ('visual_flows', 'ai_agent', 'extra_agent')),
  quantity integer not null default 1 check (quantity > 0),
  paid_until timestamptz not null,
  cancel_at_period_end boolean not null default false,
  razorpay_subscription_id text unique,
  updated_at timestamptz not null default now(),
  unique (account_id, addon)
);

create table if not exists public.billing_events (
  provider_event_id text primary key,
  account_id uuid references public.accounts(id) on delete set null,
  event_type text not null,
  received_at timestamptz not null default now()
);

create table if not exists public.billing_audit (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists billing_audit_account_created on public.billing_audit(account_id, created_at desc);

alter table public.account_subscriptions enable row level security;
alter table public.account_addons enable row level security;
alter table public.billing_events enable row level security;
alter table public.billing_audit enable row level security;

revoke all on public.account_subscriptions, public.account_addons, public.billing_events, public.billing_audit from public, anon, authenticated;
grant select on public.account_subscriptions, public.account_addons to authenticated;
grant select, insert, update, delete on public.account_subscriptions, public.account_addons, public.billing_events, public.billing_audit to service_role;

create policy account_subscriptions_read on public.account_subscriptions for select to authenticated using (public.is_account_member(account_id, 'admin'));
create policy account_addons_read on public.account_addons for select to authenticated using (public.is_account_member(account_id, 'admin'));

notify pgrst, 'reload schema';
