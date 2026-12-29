alter table public.shopify_abandoned_checkouts
  add column if not exists checkout_token text,
  add column if not exists products text,
  add column if not exists currency text,
  add column if not exists cart_total numeric,
  add column if not exists shopify_order_id text,
  add column if not exists order_updated_at timestamptz,
  add column if not exists recovered_at timestamptz,
  add column if not exists recovered_total numeric,
  add column if not exists order_currency text,
  add column if not exists order_products text,
  add column if not exists tagged boolean not null default false,
  drop constraint if exists shopify_abandoned_checkouts_status_check;
alter table public.shopify_abandoned_checkouts add constraint shopify_abandoned_checkouts_status_check
  check (status in ('pending','sending','sent','cancelled','skipped','ordered','recovered','refunded'));
update public.shopify_abandoned_checkouts set sent_at=null where status='skipped' and sent_at is not null;
create unique index if not exists shopify_recovery_order on public.shopify_abandoned_checkouts(shop_domain,shopify_order_id);
create index if not exists shopify_recovery_token on public.shopify_abandoned_checkouts(shop_domain,checkout_token);
create index if not exists shopify_recovery_sent on public.shopify_abandoned_checkouts(account_id,sent_at desc);
create index if not exists shopify_recovery_paid on public.shopify_abandoned_checkouts(account_id,recovered_at desc) where status='recovered';

create or replace function public.apply_shopify_recovery_order(p_account uuid,p_shop text,p_order jsonb)
returns void language plpgsql security invoker set search_path=public as $$
declare
  r shopify_abandoned_checkouts%rowtype;
  placed timestamptz := (p_order->>'created')::timestamptz;
  changed timestamptz := coalesce((p_order->>'updated')::timestamptz,placed);
  financial text := p_order->>'financial';
  next_status text;
begin
  select * into r from shopify_abandoned_checkouts
  where account_id=p_account and shop_domain=p_shop and (
    shopify_order_id=p_order->>'id' or (shopify_order_id is null and (
      shopify_checkout_id=nullif(p_order->>'checkout_id','') or
      checkout_token=nullif(p_order->>'token','') or shopify_checkout_id=nullif(p_order->>'token','')
    )))
  order by shopify_order_id is not null desc, (shopify_checkout_id=p_order->>'checkout_id') desc nulls last, created_at desc
  limit 1 for update;
  if not found then
    -- Contact matches can suppress reminders but never earn recovery credit.
    update shopify_abandoned_checkouts set status='cancelled',updated_at=now()
    where account_id=p_account and shop_domain=p_shop and status in ('pending','sending')
      and created_at <= placed + interval '1 second'
      and (phone=nullif(p_order->>'phone','') or lower(email)=lower(nullif(p_order->>'email','')));
    return;
  end if;
  if r.order_updated_at > changed or (r.shopify_order_id is not null and r.status in ('cancelled','refunded')) then return; end if;
  next_status := case
    when (p_order->>'cancelled')::boolean or financial='voided' then 'cancelled'
    when financial='refunded' then 'refunded'
    when placed >= r.sent_at and financial in ('paid','partially_refunded') then 'recovered'
    when r.status='recovered' and (changed=r.order_updated_at or financial is null) then 'recovered'
    else 'ordered' end;
  update shopify_abandoned_checkouts set
    shopify_order_id=p_order->>'id', order_updated_at=changed, updated_at=now(), status=next_status,
    tagged=tagged or coalesce((p_order->>'tagged')::boolean,false),
    order_products=coalesce(p_order->>'products',order_products),
    order_currency=coalesce(p_order->>'currency',order_currency),
    recovered_at=case when next_status='recovered' then coalesce(recovered_at,placed) end,
    recovered_total=case when next_status='recovered' then coalesce((p_order->>'total')::numeric,recovered_total) end
  where id=r.id;
end;
$$;
revoke all on function public.apply_shopify_recovery_order(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.apply_shopify_recovery_order(uuid,text,jsonb) to service_role;

create or replace function public.shopify_recovery_summary(p_account uuid,p_since timestamptz)
returns jsonb language sql stable security invoker set search_path=public as $$
  with paid as (
    select order_currency, recovered_total, tagged from shopify_abandoned_checkouts
    where account_id=p_account and status='recovered' and recovered_at>=p_since
  )
  select jsonb_build_object(
    'recovered_count', count(*),
    'tagged_orders', count(*) filter(where tagged),
    'revenue_by_currency', (select jsonb_object_agg(order_currency,amount) from
      (select order_currency,sum(recovered_total) amount from paid where order_currency is not null
       and recovered_total is not null group by order_currency) sums),
    'pending', (select count(*) from shopify_abandoned_checkouts where account_id=p_account and status='pending'),
    'reminders_sent', (select count(*) from shopify_abandoned_checkouts where account_id=p_account and sent_at>=p_since)
  ) from paid;
$$;
revoke all on function public.shopify_recovery_summary(uuid,timestamptz) from public,anon;
grant execute on function public.shopify_recovery_summary(uuid,timestamptz) to authenticated;
notify pgrst,'reload schema';
