-- =====================================================================
-- Migration: 20270101000100_bagrut_exam_difficulty   (M30b, a fifth question level: "בגרות")
-- Asked for: Yoav 1.1.2027 07:46 (Asia/Jerusalem): "אני רוצה שיהיה עוד סוג של סיווג שאלות. "רמת בגרות" ו"בגרות".
--   לאחר שתבצע את התוספת הזו, תשנה את סוג השאלות שהיו מהבגרות ששלחתי לך, ל"בגרות" ותשנה את הסימון מכוכבים לכובע אקדמי."
--
-- 1. questions.difficulty may also be 'bagrut_exam' ("בגרות": a real question from a bagrut exam). 'bagrut' stays and
--    keeps meaning "רמת בגרות" (bagrut-level). The check constraint is replaced by the same list plus 'bagrut_exam'.
-- 2. The 10 questions of the 572 summer 2026 bagrut (מועד א and מועד ב, imported 29.12.2026, the only rows with
--    source_type = 'bagrut') move from 'bagrut' to 'bagrut_exam'. Listed by id; the block stops if any of them is
--    not exactly as checked on 1.1.2027 (source_type 'bagrut', difficulty 'bagrut'), so nothing else can change.
--
-- Risk tier: R1. One constraint widened (no row can fail it: it only adds a value), 10 rows changed in one column.
-- No function, policy, grant or other table changes. TeacherApp does not read questions.difficulty.
-- Run AFTER the app code that knows 'bagrut_exam' is live (PR with DifficultyTag caps), so no screen shows "—".
-- Prerequisite: 20261231000200 (M29).
-- Rollback: docs/db/rollback/20270101000100_bagrut_exam_difficulty_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261231000200') then
    raise exception 'Run 20261231000200_live_delete.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20270101000100') then
    raise exception '20270101000100 already applied.';
  end if;
end $$;

alter table public.questions drop constraint questions_difficulty_check;
alter table public.questions add constraint questions_difficulty_check
  check (difficulty in ('basic', 'intermediate', 'advanced', 'bagrut', 'bagrut_exam'));

do $$
declare
  v_ids uuid[] := array[
    '065a74c3-8564-4377-bb83-8ac06d22938f', '7afb81db-cb0b-4c80-92cd-3056b796259a', '2b56388c-1a83-4b43-9d7d-bbdf6d710315',
    '7b7bf821-0a55-42dd-a58e-157e8d4ce59e', 'cf19550e-2bb8-4728-b582-dfdca80197bb',   -- קיץ 2026 מועד א · שאלות 1–5
    '76129c95-b0b2-42b7-9930-6c7dfe29ee95', '0fb05737-fe93-45a2-9543-eb5585de9f99', 'dd6f3873-336f-4c6b-bf1e-17f1ee216858',
    'c4624cfb-06e0-410b-89d5-f5b37a6981c8', 'a77930f7-2205-4489-ba4d-676ead761e24'    -- קיץ 2026 מועד ב · שאלות 1–5
  ]::uuid[];
  v_ok int; v_n int;
begin
  select count(*) into v_ok from public.questions
   where id = any (v_ids) and source_type = 'bagrut' and difficulty = 'bagrut';
  if v_ok <> 10 then
    raise exception 'Expected the 10 bagrut 572 2026 questions as source_type=bagrut, difficulty=bagrut; found %', v_ok;
  end if;
  update public.questions set difficulty = 'bagrut_exam' where id = any (v_ids);
  get diagnostics v_n = row_count;
  if v_n <> 10 then raise exception 'Updated % rows, expected 10', v_n; end if;
end $$;

insert into private.applied_migrations (version, name) values ('20270101000100', 'bagrut_exam_difficulty');

commit;
