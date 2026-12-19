-- Only the local Supabase Auth profile has verified recipient accounts.
-- Store references rather than email addresses, PDF contents or session data.
create table if not exists rdif.signature_notices (
  id text primary key,
  site_id text not null,
  rdi_id text not null,
  ordinal integer not null,
  recipient text not null,
  target text not null check (target in ('office','admin')),
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  unique(site_id,rdi_id,ordinal,recipient),
  foreign key(site_id,rdi_id,ordinal) references rdif.events on delete cascade,
  foreign key(site_id,recipient) references rdif.members on delete cascade
);
create index if not exists signature_notices_due on rdif.signature_notices(available_at);
