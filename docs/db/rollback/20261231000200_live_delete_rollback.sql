-- Rollback for 20261231000200_live_delete (M29). Removes the function only; lessons already deleted are not restored
-- (restore them from a backup if needed).
begin;
drop function if exists public.live_delete(uuid);
delete from private.applied_migrations where version = '20261231000200';
commit;
