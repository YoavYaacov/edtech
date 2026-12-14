-- Rollback for 20261214000200_class_layout (C4). Removes only what C4 added.
-- Every class goes back to the default card order (the saved orders are lost).
begin;
do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261214000200') then
    raise exception 'C4 (20261214000200) is not applied.';
  end if;
end $$;
drop function public.set_class_layout(uuid, text[]);
alter table public.classes drop constraint classes_layout_check;
alter table public.classes drop column layout;
delete from private.applied_migrations where version = '20261214000200';
commit;
