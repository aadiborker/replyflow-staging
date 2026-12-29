-- Phase 1: per-workspace policy, recipient snapshots and aggregate reporting.
alter table public.broadcast_recipients
  add column if not exists sender_phone_id text,
  add column if not exists retried_after_failure boolean not null default false;

create index if not exists broadcast_reply_lookup on public.broadcast_recipients
  (contact_id, sent_at desc) where status in ('sent','delivered','read','replied');
create table if not exists public.broadcast_report_settings (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  reply_hours integer not null default 72 check (reply_hours between 1 and 720)
);
alter table public.broadcast_report_settings enable row level security;
revoke all on public.broadcast_report_settings from public,anon,authenticated;
grant select,insert,update on public.broadcast_report_settings to service_role;

create or replace function public.note_broadcast_retry() returns trigger
language plpgsql set search_path='' as $$
begin
  new.retried_after_failure := true;
  return new;
end;
$$;
drop trigger if exists broadcast_retry_marker on public.broadcast_recipients;
create trigger broadcast_retry_marker before update of status on public.broadcast_recipients
for each row when (old.status='failed' and new.status in ('pending','sent'))
execute function public.note_broadcast_retry();

-- A quoted message must match exactly. An unrelated quote never falls back to another campaign.
create or replace function public.attribute_broadcast_reply(
  p_account uuid,p_contact uuid,p_sender text,p_received timestamptz,p_context text,p_button text
) returns void language plpgsql security invoker set search_path=public as $$
declare
  hours integer := coalesce((select reply_hours from broadcast_report_settings where account_id=p_account),72);
  target uuid;
begin
  select r.id into target from broadcast_recipients r
  join broadcasts b on b.id=r.broadcast_id
  where b.account_id=p_account and r.contact_id=p_contact
    and r.status in ('sent','delivered','read','replied')
    and (r.sender_phone_id=p_sender or r.sender_phone_id is null)
    and r.sent_at >= p_received - make_interval(hours=>hours)
    -- Meta timestamps have second precision.
    and r.sent_at < date_trunc('second',p_received)+interval '1 second'
    and (p_context is null or r.whatsapp_message_id=p_context)
  order by r.sent_at desc,r.id desc limit 1 for update of r;
  if target is null then return; end if;
  update broadcast_recipients set status='replied',
    replied_at=least(replied_at,p_received),
    tapped_button=coalesce(nullif(trim(p_button),''),tapped_button)
  where id=target and (status<>'replied' or replied_at is null or replied_at>p_received
    or (nullif(trim(p_button),'') is not null and tapped_button is distinct from trim(p_button)));
end;
$$;
revoke all on function public.attribute_broadcast_reply(uuid,uuid,text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.attribute_broadcast_reply(uuid,uuid,text,timestamptz,text,text) to service_role;

-- Dates select whole campaigns by first send, falling back to scheduled/created
-- for campaigns without a send. Scan each selected recipient once. Never return contacts.
create or replace function public.broadcast_report(p_account uuid,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path=public as $$
with candidates as (
  select b.id,b.name,b.template_name,b.status,b.total_recipients,
    coalesce((select r.sent_at from broadcast_recipients r
      where r.broadcast_id=b.id and r.sent_at is not null order by r.sent_at limit 1),
      b.scheduled_at,b.created_at) at time zone 'Asia/Kolkata' as launch
  from broadcasts b where b.account_id=p_account
), campaigns as materialized (
  select * from candidates where launch>=p_from and launch<p_to+1
), detail as (
  select r.broadcast_id,r.sender_phone_id,r.status,
    case when r.status='failed' then coalesce(substring(r.error_message from '#([0-9]{5,6})'),'other') end as failure,
    case when r.status='replied' then nullif(trim(r.tapped_button),'') end as button,
    r.retried_after_failure
  from broadcast_recipients r join campaigns c on c.id=r.broadcast_id
), grouped as (
  select broadcast_id,sender_phone_id,failure,button,
    count(*) as recipients,
    count(*) filter(where status in ('sent','delivered','read','replied')) as sent,
    count(*) filter(where status in ('delivered','read','replied')) as delivered,
    count(*) filter(where status in ('read','replied')) as reads,
    count(*) filter(where status='replied') as replies,
    count(*) filter(where status='failed') as failed,
    count(*) filter(where retried_after_failure and status in ('delivered','read','replied')) as recovered
  from detail group by broadcast_id,sender_phone_id,failure,button
), by_sender as (
  select broadcast_id,sender_phone_id as sender,sum(recipients) recipients,sum(sent) sent,
    sum(delivered) delivered,sum(reads) reads,sum(replies) replies,sum(failed) failed,sum(recovered) recovered,
    jsonb_object_agg(failure,failed) filter(where failure is not null) errors,
    jsonb_object_agg(button,replies) filter(where button is not null) buttons
  from grouped group by broadcast_id,sender_phone_id
)
select jsonb_build_object(
  'hours',coalesce((select reply_hours from broadcast_report_settings where account_id=p_account),72),
  'campaigns',coalesce((select jsonb_agg(to_jsonb(report) order by report.launch desc, report.id) from (
    select c.*,coalesce(jsonb_agg(to_jsonb(s)-'broadcast_id') filter(where s.broadcast_id is not null),'[]') segments
    from campaigns c left join by_sender s on s.broadcast_id=c.id
    group by c.id,c.name,c.template_name,c.status,c.total_recipients,c.launch
  ) report),'[]')
);
$$;
revoke all on function public.broadcast_report(uuid,date,date) from public,anon,authenticated;
grant execute on function public.broadcast_report(uuid,date,date) to service_role;
notify pgrst,'reload schema';
