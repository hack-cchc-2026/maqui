-- Sólo en la base PGlite reservada a Supabase Auth.
create table if not exists rdif.accounts (
  id text primary key,
  email text unique not null,
  name text not null
);
create table if not exists rdif.sessions (
  digest text primary key,
  account_id text not null references rdif.accounts(id),
  expires_at timestamptz not null
);
create table if not exists rdif.membership_log (
  site_id text not null references rdif.sites(id),
  actor_id text not null references rdif.accounts(id),
  member_id text not null references rdif.accounts(id),
  assignment text not null check (assignment in ('field','office','admin','inactive')),
  changed_at timestamptz not null default now()
);

-- La primera sesión verificada queda vinculada a esta instalación, incluso tras reiniciar.
create table if not exists rdif.installation (
  singleton boolean primary key default true check(singleton),
  owner_id text not null references rdif.accounts(id)
);
-- En instalaciones anteriores se conserva al creador de la primera obra.
insert into rdif.installation(owner_id)
select actor_id from rdif.membership_log where assignment='admin' and actor_id=member_id
order by changed_at, actor_id limit 1 on conflict do nothing;
insert into rdif.installation(owner_id)
select id from rdif.accounts where (select count(*) from rdif.accounts)=1 on conflict do nothing;

alter table rdif.members add column if not exists can_upload boolean;
update rdif.members set can_upload=role in ('admin','office') where can_upload is null;
alter table rdif.members alter column can_upload set default false;
alter table rdif.members alter column can_upload set not null;
alter table rdif.membership_log add column if not exists can_upload boolean;

create table if not exists rdif.pending_members (
  site_id text not null references rdif.sites(id),
  email text not null,
  role text not null check(role in ('office','field')),
  can_upload boolean not null,
  invited_by text not null references rdif.accounts(id),
  primary key(site_id,email)
);
