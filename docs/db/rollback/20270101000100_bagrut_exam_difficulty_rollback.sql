-- Rollback for 20270101000100_bagrut_exam_difficulty.
-- Moves EVERY 'bagrut_exam' question back to 'bagrut' (the 10 from the migration, plus any saved as "בגרות" since),
-- restores the four-value check constraint and removes the ledger row. Run as one query. Nothing is deleted.
-- After it, the app code with the caps still works: "רמת בגרות" keeps its outlined cap; nothing is 'bagrut_exam'.
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20270101000100') then
    raise exception '20270101000100 is not applied.';
  end if;
end $$;

update public.questions set difficulty = 'bagrut' where difficulty = 'bagrut_exam';

alter table public.questions drop constraint questions_difficulty_check;
alter table public.questions add constraint questions_difficulty_check
  check (difficulty in ('basic', 'intermediate', 'advanced', 'bagrut'));

delete from private.applied_migrations where version = '20270101000100';

commit;
