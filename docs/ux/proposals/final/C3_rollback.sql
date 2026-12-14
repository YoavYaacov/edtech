-- Rollback for 20261214000400_class_post_groups (C3). Removes only what C3 added.
-- Posts published to several classes stay, each as an ordinary post in its class; only the link between the copies goes.
begin;
do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261214000400') then
    raise exception 'C3 (20261214000400) is not applied.';
  end if;
end $$;
drop function public.post_group_classes(uuid);
drop function public.delete_class_post_group(uuid);
drop function public.update_class_post_group(uuid, text, boolean, text, uuid, uuid);
drop function public.create_class_post_multi(uuid[], text, boolean, text, uuid, uuid);
drop index public.class_posts_group_idx;
alter table public.class_posts drop column group_id;
delete from private.applied_migrations where version = '20261214000400';
commit;
