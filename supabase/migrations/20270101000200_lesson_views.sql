-- =====================================================================
-- Migration: 20270101000200_lesson_views   (M31, the student's mark beside each lesson: not seen / opened / completed)
-- Asked for: Yoav 30.12.2026 ("סימון פנימי לתלמיד באיזה שיעורון הוא צפה" ... "הסימון שהושלם או נפתח, או ברירת מחדל
--   שטרם נצפה"). Migrations approved in advance by him (15.12.2026), each with a backup, a rollback and a check.
--
--   * public.lesson_views: one row per (lesson, student). Times only:
--       first_opened_at  the first time the student opened the lesson (kept: the earliest)
--       last_opened_at   the latest opening
--       completed_at     the first time the student pressed the ✓ on the lesson's last step (kept once set)
--     No row = not seen yet. Nothing about what the student did inside the lesson (that stays on the device).
--   * public.record_lesson_view(p_lesson_id, p_completed): the student's lesson page reports an opening (false) or a
--     completion (true). It only writes the caller's own row, and only for a lesson open to them right now
--     (private.lesson_available: published, not archived, their class's topic is open or early access). Anything else
--     returns {ok:false} without writing, so a teacher previewing a lesson never leaves a row.
--   * Reading (RLS): a student reads their own rows; the lesson's owner teacher reads the rows of their lessons (for a
--     later progress view; nothing shows them yet). No direct writes for anyone. anon has nothing.
--
-- Risk tier: R0. New table + new function only. No existing table, column, row, function, policy or trigger is altered;
--   nothing in TeacherApp's schemas is touched; no realtime trigger (the student's own list reads on return).
--   Rows go away with their lesson or student (ON DELETE CASCADE, like public.answer_activity).
-- Prerequisite: 20270101000100 (last applied migration).
-- Rollback: docs/db/rollback/20270101000200_lesson_views_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20270101000100') then
    raise exception 'Run 20270101000100_bagrut_exam_difficulty.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20270101000200') then
    raise exception '20270101000200 already applied.';
  end if;
end $$;

create table public.lesson_views (
  lesson_id        uuid        not null references public.lessons(id) on delete cascade,
  student_id       uuid        not null references public.profiles(id) on delete cascade,
  first_opened_at  timestamptz not null default now(),
  last_opened_at   timestamptz not null default now(),
  completed_at     timestamptz,
  primary key (lesson_id, student_id)
);
create index lesson_views_student_idx on public.lesson_views (student_id);
comment on table public.lesson_views is
  'M31: when a student first/last opened a lesson and when they completed it (the ✓ on the last step). Times only. Student reads own, owner teacher reads; writes only via record_lesson_view.';

alter table public.lesson_views enable row level security;
revoke all on public.lesson_views from public, anon, authenticated;
grant select on public.lesson_views to authenticated;

create policy "lesson_views: student reads own" on public.lesson_views
  for select to authenticated using (student_id = (select auth.uid()));
create policy "lesson_views: owner teacher reads" on public.lesson_views
  for select to authenticated using (private.owns_lesson(lesson_id));

create or replace function public.record_lesson_view(p_lesson_id uuid, p_completed boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid  uuid := (select auth.uid());
  v_done boolean := coalesce(p_completed, false);
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_lesson_id is null or not private.lesson_available(p_lesson_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_available');
  end if;
  insert into public.lesson_views (lesson_id, student_id, completed_at)
  values (p_lesson_id, v_uid, case when v_done then now() end)
  on conflict (lesson_id, student_id) do update set
    last_opened_at = case when v_done then public.lesson_views.last_opened_at else now() end,
    completed_at   = coalesce(public.lesson_views.completed_at, excluded.completed_at);
  return jsonb_build_object('ok', true);
end;
$function$;

comment on function public.record_lesson_view(uuid, boolean) is
  'M31: the student reports opening (false) or completing (true) a lesson that is open to them. Own row only; completion is kept once set.';
revoke all on function public.record_lesson_view(uuid, boolean) from public, anon;
grant execute on function public.record_lesson_view(uuid, boolean) to authenticated;

insert into private.applied_migrations (version, name) values ('20270101000200', 'lesson_views');

commit;
