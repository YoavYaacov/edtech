-- Rollback for M14 (20261216000100_question_import_batches). Removes only what M14 added.
-- The imported questions themselves stay in the bank (they are ordinary questions); only the batch records go.
begin;
drop function if exists public.restore_question_import_batch(uuid);
drop function if exists public.undo_question_import_batch(uuid);
drop function if exists public.finish_question_import_batch(uuid);
drop function if exists public.import_question_item(uuid, text, text, jsonb, jsonb);
drop function if exists public.start_question_import_batch(uuid, text, jsonb, integer);
drop function if exists private.import_item_result(uuid, boolean);
drop table if exists public.question_import_items;
drop table if exists public.question_import_batches;
delete from private.applied_migrations where version = '20261216000100';
commit;
