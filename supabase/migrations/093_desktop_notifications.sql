-- Private tables. Only authenticated server routes and the inbound worker use them.
create table if not exists public.desktop_preferences (
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  sound boolean not null default true,
  preview boolean not null default false,
  assigned boolean not null default true,
  unassigned boolean not null default true,
  others boolean not null default false,
  active_chat boolean not null default false,
  paused boolean not null default false,
  primary key (account_id,user_id)
);
create table if not exists public.desktop_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  user_id uuid not null,
  session_id uuid not null,
  endpoint text not null unique check (length(endpoint) <= 1800),
  p256dh text not null,
  auth text not null,
  focused_chat uuid,
  focused_until timestamptz,
  foreign key (account_id,user_id) references public.desktop_preferences(account_id,user_id) on delete cascade
);
create index if not exists desktop_subscriptions_member on public.desktop_subscriptions(account_id,user_id);
alter table public.desktop_preferences enable row level security;
alter table public.desktop_subscriptions enable row level security;
revoke all on public.desktop_preferences, public.desktop_subscriptions from public, anon, authenticated;
grant select,insert,update,delete on public.desktop_preferences, public.desktop_subscriptions to service_role;

-- Recheck current membership, assignment and session at dispatch time.
create or replace function public.desktop_recipients(p_account uuid,p_chat uuid)
returns table(id uuid, endpoint text, p256dh text, auth text, sound boolean, preview boolean)
language sql stable security definer set search_path = '' as $$
  select s.id,s.endpoint,s.p256dh,s.auth,p.sound,p.preview
  from public.desktop_subscriptions s
  join public.desktop_preferences p using(account_id,user_id)
  join public.profiles m on m.user_id=s.user_id and m.account_id=s.account_id
  join auth.sessions a on a.id=s.session_id and a.user_id=s.user_id
  join public.conversations c on c.id=p_chat and c.account_id=s.account_id
  where s.account_id=p_account and m.account_role in ('agent','admin','owner')
    and (a.not_after is null or a.not_after>now())
    and not p.paused
    and (p.active_chat or s.focused_chat is distinct from p_chat or coalesce(s.focused_until<=now(),true))
    and case when c.assigned_agent_id is null then p.unassigned
             when c.assigned_agent_id=s.user_id then p.assigned else p.others end;
$$;
revoke all on function public.desktop_recipients(uuid,uuid) from public,anon,authenticated;
grant execute on function public.desktop_recipients(uuid,uuid) to service_role;
notify pgrst,'reload schema';
