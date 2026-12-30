-- Staging Razorpay subscriptions are mapped before Checkout; only verified
-- webhook events may advance paid access. This function is service-role only.
create or replace function public.require_monthly_billing() returns trigger
language plpgsql as $$
begin
  if new.billing_interval <> 'monthly' then raise exception 'Only monthly billing is supported'; end if;
  return new;
end;
$$;
create trigger account_subscriptions_monthly_only before insert or update of billing_interval
  on public.account_subscriptions for each row execute function public.require_monthly_billing();

create table public.billing_checkout_intents (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  item_type text not null check (item_type in ('plan', 'addon')),
  item_code text not null,
  quantity integer not null default 1 check (quantity > 0),
  razorpay_plan_id text not null,
  razorpay_subscription_id text unique,
  state text not null default 'pending' check (state in ('pending', 'ready', 'paid', 'cancelled', 'failed')),
  created_at timestamptz not null default now(),
  check ((item_type = 'plan' and item_code in ('basic', 'pro', 'premium')) or
         (item_type = 'addon' and item_code in ('visual_flows', 'ai_agent', 'extra_agent')))
);
create unique index billing_checkout_pending_plan on public.billing_checkout_intents(account_id)
  where item_type = 'plan' and state in ('pending', 'ready');
create unique index billing_checkout_pending_addon on public.billing_checkout_intents(account_id, item_code)
  where item_type = 'addon' and state in ('pending', 'ready');
alter table public.billing_checkout_intents enable row level security;
revoke all on public.billing_checkout_intents from public, anon, authenticated;
grant select, insert, update on public.billing_checkout_intents to service_role;

create or replace function public.apply_razorpay_billing_event(
  p_event_id text, p_subscription_id text, p_event_type text, p_paid_until timestamptz default null
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  intent public.billing_checkout_intents%rowtype;
  existing_id text;
  existing_until timestamptz;
begin
  select * into intent from public.billing_checkout_intents
    where razorpay_subscription_id = p_subscription_id for update;
  if not found then raise exception 'unknown Razorpay subscription'; end if;

  insert into public.billing_events(provider_event_id, account_id, event_type)
    values (p_event_id, intent.account_id, p_event_type)
    on conflict do nothing;
  if not found then return false; end if;

  if p_event_type = 'subscription.charged' then
    if p_paid_until is null or p_paid_until <= now() then
      raise exception 'charged event has no future paid period';
    end if;
    if intent.item_type = 'plan' then
      select razorpay_subscription_id, paid_until into existing_id, existing_until
        from public.account_subscriptions where account_id = intent.account_id for update;
      if existing_id is not null and existing_id <> p_subscription_id and existing_until > now() then
        raise exception 'another paid plan is active';
      end if;
      insert into public.account_subscriptions
        (account_id, plan, billing_interval, status, paid_until, razorpay_subscription_id)
        values (intent.account_id, intent.item_code, 'monthly',
          case when intent.state = 'cancelled' then 'cancelled' else 'active' end,
          p_paid_until, p_subscription_id)
        on conflict (account_id) do update set
          plan = excluded.plan, billing_interval = 'monthly', status = excluded.status,
          paid_until = greatest(coalesce(public.account_subscriptions.paid_until, '-infinity'::timestamptz), excluded.paid_until),
          cancel_at_period_end = intent.state = 'cancelled' or
            (public.account_subscriptions.razorpay_subscription_id = p_subscription_id and public.account_subscriptions.cancel_at_period_end),
          razorpay_subscription_id = excluded.razorpay_subscription_id, updated_at = now();
    else
      select razorpay_subscription_id, paid_until into existing_id, existing_until
        from public.account_addons where account_id = intent.account_id and addon = intent.item_code for update;
      if existing_id is not null and existing_id <> p_subscription_id and existing_until > now() then
        raise exception 'another paid add-on is active';
      end if;
      insert into public.account_addons
        (account_id, addon, quantity, paid_until, razorpay_subscription_id, cancel_at_period_end)
        values (intent.account_id, intent.item_code, intent.quantity, p_paid_until, p_subscription_id, intent.state = 'cancelled')
        on conflict (account_id, addon) do update set
          quantity = excluded.quantity,
          paid_until = greatest(public.account_addons.paid_until, excluded.paid_until),
          cancel_at_period_end = intent.state = 'cancelled' or
            (public.account_addons.razorpay_subscription_id = p_subscription_id and public.account_addons.cancel_at_period_end),
          razorpay_subscription_id = excluded.razorpay_subscription_id, updated_at = now();
    end if;
    update public.billing_checkout_intents set state = case when intent.state = 'cancelled' then 'cancelled' else 'paid' end where id = intent.id;
  elsif p_event_type in ('subscription.pending', 'subscription.halted') and intent.item_type = 'plan' then
    update public.account_subscriptions set status = 'past_due', updated_at = now()
      where account_id = intent.account_id and razorpay_subscription_id = p_subscription_id
        and status <> 'cancelled';
  elsif p_event_type in ('subscription.cancelled', 'subscription.completed') then
    update public.billing_checkout_intents set state = 'cancelled' where id = intent.id;
    if intent.item_type = 'plan' then
      update public.account_subscriptions set status = 'cancelled', cancel_at_period_end = true, updated_at = now()
        where account_id = intent.account_id and razorpay_subscription_id = p_subscription_id;
    else
      update public.account_addons set cancel_at_period_end = true, updated_at = now()
        where account_id = intent.account_id and razorpay_subscription_id = p_subscription_id;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.apply_razorpay_billing_event(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_razorpay_billing_event(text, text, text, timestamptz) to service_role;
notify pgrst, 'reload schema';
