-- PGlite only. Derived text stays private and follows the lifetime of the PDF.
create table if not exists rdif.document_index (
  site_id text not null,
  revision_id text not null,
  sha256 text not null,
  version integer not null,
  payload bytea not null,
  primary key(site_id, revision_id),
  foreign key(site_id, revision_id) references rdif.revisions(site_id,id) on delete cascade
);
