-- Only the embedded database uses this exception. The application sets the
-- scope locally inside a locked transaction, after confirming the exact draft.
create or replace function rdif.immutable_history() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.state = 'closed' and old.folio is null and old.pdf_id is null and old.issued_at is null
      and old.id = current_setting('rdif.delete_rdi',true)
      and old.site_id = current_setting('rdif.delete_site',true)
      and exists(select 1 from rdif.members m where m.site_id = old.site_id and m.active
        and m.id = current_setting('rdif.delete_actor',true) and m.role = 'admin')
      and exists(select 1 from rdif.issues i where i.site_id = old.site_id
        and i.id = old.issue_id and i.closed and i.research_id is null) then
      return old;
    end if;
    raise exception 'El historial está cerrado';
  end if;
  if old.state in ('issued','closed') then
    raise exception 'El historial está cerrado';
  end if;
  return new;
end $$;
