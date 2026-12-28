-- Rollback for M18 (20261228000200_answer_activity_v2). Removes only what M18 added: the snapshots table, the two new
-- functions, the gate helper, the 9 new counter columns and the ledger row. The M15 table, its original columns and
-- record_answer_activity stay as they were. The production app before M18 never used any of these objects.
-- NOTE: dropping the columns and the table deletes the counters and snapshots collected since M18 ran.
begin;
drop function if exists public.record_answer_snapshot(uuid, text);
drop table if exists public.answer_snapshots;
drop function if exists public.record_answer_activity_v2(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer);
drop function if exists private.activity_gate(uuid, uuid);
alter table public.answer_activity
  drop column if exists typed_chars,
  drop column if exists q_paste_chars,
  drop column if exists app_paste_chars,
  drop column if exists ext_paste_count,
  drop column if exists ext_pasted_chars,
  drop column if exists ext_max_paste_chars,
  drop column if exists ext_kept_chars,
  drop column if exists return_paste_count,
  drop column if exists return_paste_max_chars;
delete from private.applied_migrations where version = '20261228000200';
commit;
