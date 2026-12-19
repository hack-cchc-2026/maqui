-- En el perfil con cuentas, 003 ya creó la tabla con su clave foránea.
-- En el piloto remoto los usuarios pertenecen a Supabase Auth.
create table if not exists rdif.sessions (
  digest text primary key,
  account_id text not null,
  expires_at timestamptz not null
);
alter table rdif.sessions add column if not exists sealed text;
create index if not exists session_expiration on rdif.sessions(expires_at);
alter table rdif.sessions enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname='rdif_app') then
    grant select, insert, delete on rdif.sessions to rdif_app;
    grant update(sealed,expires_at) on rdif.sessions to rdif_app;
    drop policy if exists current_session on rdif.sessions;
    create policy current_session on rdif.sessions to rdif_app
      using (digest = current_setting('rdif.session_digest',true))
      with check (digest = current_setting('rdif.session_digest',true));
  end if;
end $$;
