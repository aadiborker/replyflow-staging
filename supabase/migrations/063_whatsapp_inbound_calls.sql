create table public.whatsapp_inbound_calls (
  account_id uuid not null references public.accounts(id) on delete cascade,
  phone_number_id text not null,
  call_id text not null,
  messaging_account_id text,
  caller text,
  offer text,
  state text not null check (state in ('ringing', 'answering', 'active', 'closing', 'ended')),
  agent_id uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  primary key (account_id, phone_number_id, call_id)
);

alter table public.whatsapp_inbound_calls enable row level security;
revoke all on public.whatsapp_inbound_calls from anon, authenticated;
grant select, insert, update, delete on public.whatsapp_inbound_calls to service_role;
create index whatsapp_inbound_calls_inbox_idx
  on public.whatsapp_inbound_calls (account_id, state, expires_at);
