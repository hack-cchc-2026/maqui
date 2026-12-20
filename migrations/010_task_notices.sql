-- Queue targets describe the next workflow state. A return is personal:
-- its recipient must still be the original author, in the original role.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'rdif.signature_notices'::regclass and conname = 'notice_task_target'
  ) then
    alter table rdif.signature_notices
      drop constraint if exists signature_notices_target_check,
      add constraint notice_task_target check (target in ('office','admin','returned'));
  end if;
end $$;
