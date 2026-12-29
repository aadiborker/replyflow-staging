-- Read-only platform reports. Calls are authorized by the admin reports API.
create index if not exists woo_report_sent on public.woocommerce_abandoned_carts(account_id,sent_at desc,id desc) where sent_at is not null and status <> 'skipped';
create index if not exists woo_report_paid on public.woocommerce_abandoned_carts(account_id,recovered_at desc,id desc) where status='recovered';
create index if not exists woo_report_pending on public.woocommerce_abandoned_carts(account_id,remind_at desc,id desc) where status='pending';
create index if not exists shopify_report_pending on public.shopify_abandoned_checkouts(account_id,remind_at desc,id desc) where status='pending';
create index if not exists commerce_report_orders on public.attributed_orders(account_id,platform,ordered_at desc,id desc)
 where lower(trim(utm_source))='whatsapp' and external_order_id not like 'abandoned\_recover:%';

-- UNION ALL lets the planner eliminate branches by platform and event type.
create or replace view public.commerce_report_events with (security_invoker=true) as
select account_id,'woocommerce'::text platform,'recovered'::text kind,id,recovered_at event_at,
 customer_name,phone,email,coalesce(nullif(recovered_product_names,''),product_names) products,
 recovered_total::text amount,null::text currency,external_cart_id reference
from public.woocommerce_abandoned_carts where status='recovered' and recovered_at is not null
union all
select account_id,'woocommerce','sent',id,sent_at,customer_name,phone,email,product_names,cart_total,null::text,external_cart_id
from public.woocommerce_abandoned_carts where sent_at is not null and status <> 'skipped'
union all
select account_id,'woocommerce','pending',id,remind_at,customer_name,phone,email,product_names,cart_total,null::text,external_cart_id
from public.woocommerce_abandoned_carts where status='pending'
union all
select account_id,'shopify','recovered',id,recovered_at,customer_name,phone,email,coalesce(nullif(order_products,''),products),
 recovered_total::text,order_currency,shopify_order_id
from public.shopify_abandoned_checkouts where status='recovered' and recovered_at is not null
union all
select account_id,'shopify','sent',id,sent_at,customer_name,phone,email,products,cart_total::text,currency,shopify_checkout_id
from public.shopify_abandoned_checkouts where sent_at is not null and status <> 'skipped'
union all
select account_id,'shopify','pending',id,remind_at,customer_name,phone,email,products,cart_total::text,currency,shopify_checkout_id
from public.shopify_abandoned_checkouts where status='pending'
union all
-- Woo also writes synthetic attribution rows for recovered carts. Exclude them here.
select account_id,platform,'orders',id,ordered_at,null,customer_phone,customer_email,utm_campaign,total_price::text,currency,
 coalesce(nullif(order_number,''),external_order_id)
from public.attributed_orders where lower(trim(utm_source))='whatsapp' and external_order_id not like 'abandoned\_recover:%';
revoke all on public.commerce_report_events from public,anon,authenticated;
grant select on public.commerce_report_events to service_role;

create or replace function public.commerce_report_summary(p_account uuid,p_platform text,p_start timestamptz,p_end timestamptz)
returns jsonb language sql stable security invoker set search_path=public as $$
 with events as (
   select kind,coalesce(nullif(upper(trim(currency)),''),'unknown') currency,
    case when kind in ('orders','recovered') then amount::numeric end amount,
    case when kind='recovered' then nullif(trim(products),'') end products,
    floor(extract(epoch from (event_at-p_start))/86400)::int /
      greatest(1,ceil(extract(epoch from (p_end-p_start))/2592000)::int) bucket
   from commerce_report_events where account_id=p_account and platform=p_platform
    and kind in ('recovered','sent','orders') and event_at>=p_start and event_at<p_end
 ), stats as (
   select kind,currency,bucket,products,grouping(currency,bucket,products) level,
    count(*) n,sum(amount) revenue
   from events group by grouping sets ((kind,currency),(kind,bucket,currency),(products,kind))
 )
 select jsonb_build_object(
   'counts',coalesce((select jsonb_object_agg(kind,n) from (select kind,sum(n) n from stats where level=3 group by kind) t),'{}'),
   'pending',(select count(*) from commerce_report_events where account_id=p_account and platform=p_platform and kind='pending'),
   'amounts',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'currency',currency,'value',revenue) order by kind,currency)
      from stats where level=3 and revenue is not null),'[]'),
   'trend',coalesce((select jsonb_agg(to_jsonb(b) order by bucket) from (
     select bucket,coalesce(sum(n) filter(where kind='sent'),0) sent,
      coalesce(sum(n) filter(where kind='recovered'),0) recovered,
      coalesce(jsonb_object_agg(currency,revenue) filter(where kind='recovered' and revenue is not null),'{}') revenue
     from stats where level=1 group by bucket
   ) b),'[]'),
   'products',coalesce((select jsonb_agg(to_jsonb(p) order by n desc,products) from (
      select products,n from stats where level=6 and kind='recovered' and products is not null order by n desc,products limit 5
   ) p),'[]')
 );
$$;
revoke all on function public.commerce_report_summary(uuid,text,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.commerce_report_summary(uuid,text,timestamptz,timestamptz) to service_role;

-- Use the exact timestamp and UUID together to avoid skipping tied rows.
create or replace function public.commerce_report_page(p_account uuid,p_platform text,p_kind text,
 p_start timestamptz,p_end timestamptz,p_before timestamptz,p_id uuid,p_limit int)
returns table(id uuid,event_at timestamptz,customer_name text,phone text,email text,products text,amount text,currency text,reference text)
language sql stable security invoker set search_path=public as $$
 select id,event_at,customer_name,phone,email,products,amount,
   case when p_platform='woocommerce' and p_kind<>'orders' then (select a.default_currency::text from public.accounts a where a.id=p_account) else currency end,reference
 from commerce_report_events
 where account_id=p_account and platform=p_platform and kind=p_kind
 and event_at >= case when p_kind='pending' then '-infinity'::timestamptz else p_start end
 and (event_at,id)<(coalesce(p_before,case when p_kind='pending' then 'infinity'::timestamptz else p_end end),
   coalesce(p_id,'00000000-0000-0000-0000-000000000000'::uuid))
 order by event_at desc,id desc limit least(p_limit,201);
$$;
revoke all on function public.commerce_report_page(uuid,text,text,timestamptz,timestamptz,timestamptz,uuid,int) from public,anon,authenticated;
grant execute on function public.commerce_report_page(uuid,text,text,timestamptz,timestamptz,timestamptz,uuid,int) to service_role;
notify pgrst,'reload schema';
