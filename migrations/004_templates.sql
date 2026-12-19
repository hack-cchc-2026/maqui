-- Configuración vigente por obra. Cada investigación conserva una copia de la
-- configuración elegida y una referencia al PDF original en rdif.files.
create table if not exists rdif.templates (
  site_id text primary key references rdif.sites(id),
  file_id text,
  settings jsonb,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  foreign key(site_id,file_id) references rdif.files(site_id,id),
  foreign key(site_id,updated_by) references rdif.members(site_id,id),
  check ((settings is null) = (file_id is null))
);
alter table rdif.templates enable row level security;
do $$
begin
 if exists (select 1 from pg_roles where rolname='rdif_app') then
   grant select,insert,update on rdif.templates to rdif_app;
   drop policy if exists template_read on rdif.templates;
   drop policy if exists template_admin on rdif.templates;
   create policy template_read on rdif.templates for select to rdif_app using (rdif.can_access(site_id));
   create policy template_admin on rdif.templates for all to rdif_app using (
     exists(select 1 from rdif.members m where m.site_id=templates.site_id
       and m.id=current_setting('rdif.user_id',true) and m.active and m.role='admin')
   );
 end if;
end $$;
