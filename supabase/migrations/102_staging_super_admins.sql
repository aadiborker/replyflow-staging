-- Platform admins are separate from customer account roles.
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;
grant select, insert, delete on public.platform_admins to service_role;

-- Every account member needs to know which features are available;
-- only service-role billing code may change subscription rows.
drop policy if exists account_subscriptions_read on public.account_subscriptions;
create policy account_subscriptions_read on public.account_subscriptions
  for select to authenticated using (public.is_account_member(account_id));
drop policy if exists account_addons_read on public.account_addons;
create policy account_addons_read on public.account_addons
  for select to authenticated using (public.is_account_member(account_id));
notify pgrst, 'reload schema';
