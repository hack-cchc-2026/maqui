-- Solo en el proyecto de ensayo autorizado. Ejecutar como propietario después de 001.
create role rdif_app login noinherit nobypassrls;
grant usage on schema rdif to rdif_app;
grant select on all tables in schema rdif to rdif_app;
grant update(next_folio) on rdif.sites to rdif_app;
grant insert on rdif.files,rdif.documents,rdif.revisions,rdif.library,rdif.versions,rdif.citations,rdif.events to rdif_app;
grant update(current) on rdif.revisions to rdif_app;
grant insert, update on rdif.issues,rdif.rdis to rdif_app;

-- El identificador se obtiene de Auth en Next y se fija por transacción, no por conexión.
create function rdif.can_access(site text) returns boolean
  language sql security definer stable set search_path='' as $$
    select exists(select 1 from rdif.members m
      where m.site_id=site and m.id=current_setting('rdif.user_id',true) and m.active)
  $$;
revoke all on function rdif.can_access(text) from public;
grant execute on function rdif.can_access(text) to rdif_app;
alter table rdif.sites enable row level security;
create policy site_members on rdif.sites to rdif_app using (rdif.can_access(id)) with check (rdif.can_access(id));
do $$
declare t text;
begin
  foreach t in array array['members','files','documents','revisions','library','issues','rdis','versions','citations','events'] loop
    execute format('alter table rdif.%I enable row level security',t);
    execute format('create policy site_members on rdif.%I to rdif_app using (rdif.can_access(site_id)) with check (rdif.can_access(site_id))',t);
  end loop;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('rdif-private','rdif-private',false,16777216,array['application/pdf']);
-- Storage usa el JWT individual. No se permite sobrescribir ni borrar material citado.
create function rdif.allowed_file(object_name text, writing boolean) returns boolean
  language sql security definer stable set search_path='' as $$
    select exists(select 1 from rdif.members m where
      m.site_id=split_part(object_name,'/',1)
      and m.id=auth.uid()::text and m.active
      and (not writing or m.role='admin' or (m.role='office' and split_part(object_name,'/',2)='documents')))
  $$;
revoke all on function rdif.allowed_file(text,boolean) from public;
grant usage on schema rdif to authenticated;
grant execute on function rdif.allowed_file(text,boolean) to authenticated;
create policy rdif_read on storage.objects for select to authenticated
  using(bucket_id='rdif-private' and rdif.allowed_file(name,false));
create policy rdif_write on storage.objects for insert to authenticated
  with check(bucket_id='rdif-private' and rdif.allowed_file(name,true));
