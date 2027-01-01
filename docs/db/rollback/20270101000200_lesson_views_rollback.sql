-- Rollback for M31 (20270101000200_lesson_views). Removes only what M31 added: the table, its function and the ledger
-- row. No other table or row is touched. The app keeps working without them (the library shows every lesson as not
-- seen, and the lesson page's reports fail silently). The recorded opening/completion times are lost.
begin;
drop function if exists public.record_lesson_view(uuid, boolean);
drop table if exists public.lesson_views;
delete from private.applied_migrations where version = '20270101000200';
commit;
