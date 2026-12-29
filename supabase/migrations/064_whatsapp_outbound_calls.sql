alter table public.whatsapp_inbound_calls
  add column answer text,
  add column outbound_accepted boolean not null default false;
