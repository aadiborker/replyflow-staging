-- An upgrade changes access immediately and keeps the existing paid-through date.
alter table public.billing_checkout_intents add column if not exists upgrade_from_plan text;
alter table public.billing_checkout_intents add column if not exists upgrade_paid_until timestamptz;

create or replace function public.apply_razorpay_order_payment(
  p_order_id text, p_payment_id text, p_event_id text
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  intent public.billing_checkout_intents%rowtype;
  current_plan text;
  current_until timestamptz;
  current_status text;
begin
  select * into intent from public.billing_checkout_intents
    where razorpay_order_id = p_order_id for update;
  if not found or intent.state not in ('ready', 'paid') then raise exception 'unknown Checkout order'; end if;
  if intent.state = 'paid' then
    if intent.razorpay_payment_id <> p_payment_id then raise exception 'order paid by another payment'; end if;
    return false;
  end if;

  if intent.item_type = 'plan' then
    select plan, paid_until, status into current_plan, current_until, current_status
      from public.account_subscriptions where account_id = intent.account_id for update;
    if intent.upgrade_from_plan is not null then
      if current_plan is distinct from intent.upgrade_from_plan
        or current_until is distinct from intent.upgrade_paid_until
        or current_until <= now()
        or current_status not in ('active', 'past_due', 'cancelled')
        or not ((current_plan = 'basic' and intent.item_code in ('pro', 'premium'))
          or (current_plan = 'pro' and intent.item_code = 'premium')) then
        raise exception 'upgrade quote is stale';
      end if;
      update public.account_subscriptions set plan = intent.item_code, billing_interval = 'monthly',
        status = 'active', razorpay_subscription_id = null, cancel_at_period_end = false,
        updated_at = now() where account_id = intent.account_id;
    else
      if current_plan is not null and current_plan <> intent.item_code and current_until > now() then
        raise exception 'another plan is still paid';
      end if;
      if current_until > now() + interval '7 days' then raise exception 'plan renewal is too early'; end if;
      insert into public.account_subscriptions
        (account_id, plan, billing_interval, status, paid_until, razorpay_subscription_id, cancel_at_period_end)
        values (intent.account_id, intent.item_code, 'monthly', 'active',
          greatest(now(), coalesce(current_until, now())) + interval '1 month', null, false)
        on conflict (account_id) do update set
          plan = excluded.plan, billing_interval = 'monthly', status = 'active',
          paid_until = excluded.paid_until, razorpay_subscription_id = null,
          cancel_at_period_end = false, updated_at = now();
    end if;
  else
    select paid_until into current_until from public.account_addons
      where account_id = intent.account_id and addon = intent.item_code for update;
    if current_until > now() + interval '7 days' then raise exception 'add-on renewal is too early'; end if;
    if not exists (select 1 from public.account_subscriptions s where s.account_id = intent.account_id
      and s.paid_until > now() and s.status in ('active', 'past_due', 'cancelled')
      and (intent.item_code = 'extra_agent' or s.plan in ('pro', 'premium'))) then
      raise exception 'eligible base plan is required';
    end if;
    insert into public.account_addons
      (account_id, addon, quantity, paid_until, razorpay_subscription_id, cancel_at_period_end)
      values (intent.account_id, intent.item_code, 1,
        greatest(now(), coalesce(current_until, now())) + interval '1 month', null, false)
      on conflict (account_id, addon) do update set
        quantity = excluded.quantity, paid_until = excluded.paid_until,
        razorpay_subscription_id = null, cancel_at_period_end = false, updated_at = now();
  end if;

  insert into public.billing_events(provider_event_id, account_id, event_type)
    values (p_event_id, intent.account_id, 'payment.captured') on conflict do nothing;
  update public.billing_checkout_intents set state = 'paid', razorpay_payment_id = p_payment_id
    where id = intent.id;
  return true;
end;
$$;
revoke all on function public.apply_razorpay_order_payment(text, text, text) from public, anon, authenticated;
grant execute on function public.apply_razorpay_order_payment(text, text, text) to service_role;
notify pgrst, 'reload schema';
