-- El mismo modelo en PGlite y PostgreSQL. No se expone el esquema en la API REST.
create schema rdif;
create table rdif.sites (
  id text primary key, name text not null,
  next_folio integer not null default 1 check(next_folio>0)
);
create table rdif.members (
  site_id text not null references rdif.sites,
  id text not null, name text not null, role text not null check (role in ('field','office','admin')),
  active boolean not null default true,
  primary key(site_id,id)
);
create index memberships on rdif.members(id) where active;

-- PDF almacenado en la misma transacción local, o en una ruta privada inmutable.
create table rdif.files (
  site_id text not null references rdif.sites, id text not null,
  object_key text unique, bytes bytea,
  sha256 text not null,
  primary key(site_id,id),
  check ((object_key is null) <> (bytes is null)),
  check (object_key is null or object_key like site_id || '/%')
);
create table rdif.documents (
  site_id text not null references rdif.sites, code text not null,
  primary key(site_id,code)
);
create table rdif.revisions (
  site_id text not null, id text not null, code text not null, rev text not null,
  title text not null, type text not null, discipline text not null,
  pages integer not null check (pages between 1 and 100), current boolean not null,
  primary key(site_id,id), unique(site_id,code,rev),
  foreign key(site_id,code) references rdif.documents,
  foreign key(site_id,id) references rdif.files
);
create unique index one_current on rdif.revisions(site_id,code) where current;
create table rdif.library (
  site_id text not null, revision_id text not null, scope text not null, valid_until date,
  primary key(site_id,revision_id), foreign key(site_id,revision_id) references rdif.revisions
);

create table rdif.issues (
  site_id text not null, id text not null, author_id text not null,
  request_id text not null, ordinal integer not null check(ordinal>=0),
  input_hash text not null, topic jsonb not null, finding jsonb, research_id text,
  closed boolean not null default false, created_at timestamptz not null default now(),
  primary key(site_id,id), unique(site_id,author_id,request_id,ordinal),
  foreign key(site_id,author_id) references rdif.members
);
create table rdif.rdis (
  site_id text not null, id text not null, issue_id text not null check(length(issue_id)>0),
  state text not null check(state in ('draft','office','admin','returned','approved','issued','closed')),
  version integer not null check(version>0), updated_at timestamptz not null,
  folio text, issued_at timestamptz, pdf_id text,
  primary key(site_id,id), unique(site_id,issue_id), unique(site_id,folio),
  foreign key(site_id,issue_id) references rdif.issues,
  foreign key(site_id,pdf_id) references rdif.files,
  check ((state='issued' and folio is not null and issued_at is not null and pdf_id is not null)
      or (state<>'issued' and folio is null and issued_at is null and pdf_id is null))
);
create index desk on rdif.rdis(site_id,state,updated_at desc);
create table rdif.versions (
  site_id text not null, rdi_id text not null, version integer not null check(version>0),
  content jsonb not null,
  primary key(site_id,rdi_id,version),
  foreign key(site_id,rdi_id) references rdif.rdis
);
alter table rdif.rdis add foreign key(site_id,id,version)
  references rdif.versions deferrable initially deferred;
create table rdif.citations (
  site_id text not null, rdi_id text not null, version integer not null,
  ordinal integer not null, revision_id text not null, page integer not null check (page>0),
  primary key(site_id,rdi_id,version,ordinal),
  foreign key(site_id,rdi_id,version) references rdif.versions,
  foreign key(site_id,revision_id) references rdif.revisions
);
create table rdif.events (
  site_id text not null, rdi_id text not null, ordinal integer not null, version integer not null,
  member_id text not null, snapshot jsonb not null, acknowledged jsonb,
  primary key(site_id,rdi_id,ordinal),
  foreign key(site_id,rdi_id,version) references rdif.versions,
  foreign key(site_id,member_id) references rdif.members
);
create unique index sign_once on rdif.events(site_id,rdi_id,version,member_id)
  where snapshot->>'action'='Firma';
create function rdif.immutable_history() returns trigger language plpgsql as $$
begin
  if old.state in ('issued','closed') then
    raise exception 'El historial está cerrado';
  end if;
  return new;
end $$;
create trigger protect_issued before update or delete on rdif.rdis
  for each row execute function rdif.immutable_history();
