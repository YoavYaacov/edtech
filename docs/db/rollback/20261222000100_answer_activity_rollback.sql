-- Rollback for M15 (20261222000100_answer_activity). Removes only what M15 added: the counters table, its function
-- and the ledger row. No other table or row is touched. The app keeps working without them (the review screen and
-- ai-review treat a missing answer_activity as "not recorded"; the student editor's reports simply fail silently).
begin;
drop function if exists public.record_answer_activity(uuid, boolean, integer, integer, integer, integer);
drop table if exists public.answer_activity;
delete from private.applied_migrations where version = '20261222000100';
commit;
