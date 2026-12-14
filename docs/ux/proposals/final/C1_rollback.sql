-- Rollback for 20261214000100_class_links (C1). Removes only what C1 added. Deletes every saved class link.
begin;
do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261214000100') then
    raise exception 'C1 (20261214000100) is not applied.';
  end if;
end $$;
drop function public.reorder_class_links(uuid, uuid[]);
drop function public.delete_class_link(uuid);
drop function public.update_class_link(uuid, text, text);
drop function public.add_class_link(uuid, text, text);
drop function public.list_class_links(uuid);
drop function private.check_class_link(text, text);
drop table public.class_links;
delete from private.applied_migrations where version = '20261214000100';
commit;
