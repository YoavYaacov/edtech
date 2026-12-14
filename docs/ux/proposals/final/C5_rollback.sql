-- Rollback for 20261214000500_board_notifications (C5). Removes only what C5 added.
-- Deletes the board notifications already sent. Posts, classes and the other notifications are not touched.
begin;
do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261214000500') then
    raise exception 'C5 (20261214000500) is not applied.';
  end if;
end $$;
drop function public.my_board_notifications(integer);
drop function public.notify_class_post(uuid);
drop table public.board_notifications;
drop function private.in_class_now(uuid);
delete from private.applied_migrations where version = '20261214000500';
commit;
