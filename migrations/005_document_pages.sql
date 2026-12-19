-- La restricción original de 001_core.sql se llama revisions_pages_check.
-- Una sola sustitución atómica, también en obras con revisiones guardadas.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'rdif.revisions'::regclass and conname = 'revisions_pages_500_check'
  ) then
    alter table rdif.revisions
      drop constraint if exists revisions_pages_check,
      add constraint revisions_pages_500_check check (pages between 1 and 500);
  end if;
end $$;
