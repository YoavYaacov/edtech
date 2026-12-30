-- =====================================================================
-- Migration: 20261230000200_reopen_submission   (M22, teacher returns a submission for correction before checking)
-- Asked for: Yoav 30.12.2026, after a student needed to go on with an assignment he had already submitted:
--   "ותייצר לי כפתור שאוכל להחזיר לתיקון לפני תחילת בדיקה".
--
--   * public.reopen_submission(assignment, student): only the teacher who owns the assignment. Works only on a
--     whole-assignment submission (kind 'submission') that is published, not closed, and still open for work
--     (not past a due date that refuses late work). Refuses once checking has started, meaning any feedback row
--     (draft or released) exists on any submission of this student in this assignment.
--     It clears assignment_students.submitted_at and puts the student's submitted answers in this assignment back to
--     'draft' (as public.return_for_revision does for one answer), so the student can edit and submit again.
--     Earlier attempts stay in answer_submissions; the next submit adds a new attempt.
--   * private.assignment_students_submitted_once: still refuses every change of a set submitted_at, except a change
--     to NULL made inside reopen_submission for that exact row (a transaction-local flag that only the function sets).
--     Clients have no UPDATE right on assignment_students at all, so the flag is a second lock, not the only one.
--
-- Risk tier: R1. One new function, one trigger function edited in place (one added branch). No table, column,
--   policy or grant changes, no TeacherApp object, no existing row changes when the migration runs.
-- Prerequisite: 20261230000100 (last applied migration).
-- Rollback: docs/db/rollback/20261230000200_reopen_submission_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000100') then
    raise exception 'Run 20261230000100_realtime_pings.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000200') then
    raise exception '20261230000200 already applied.';
  end if;
end $$;

-- 1. the trigger: a set submission time stays fixed, except a reopen by reopen_submission for this row
create or replace function private.assignment_students_submitted_once() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then
    if new.submitted_at is null
       and current_setting('hevanti.reopen_submission', true) = new.assignment_id::text || ':' || new.student_id::text then
      return new;
    end if;
    raise exception 'submitted_at is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.assignment_students_submitted_once() from public, anon, authenticated;

-- 2. the teacher's action
create or replace function public.reopen_submission(p_assignment_id uuid, p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
  v_at timestamptz;
  v_found boolean;
  v_n int;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- same lock order as submit_assignment: the assignment row first, then the recipient row
  select a.* into v_a from public.assignments a where a.id = p_assignment_id and a.owner_id = v_uid for share;
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select true, s.submitted_at into v_found, v_at from public.assignment_students s
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id for update;
  if v_found is null then raise exception 'Not allowed' using errcode = '42501'; end if;

  if v_a.kind is distinct from 'submission' then return jsonb_build_object('ok', false, 'reason', 'not_a_submission'); end if;
  if v_at is null then return jsonb_build_object('ok', false, 'reason', 'not_submitted'); end if;
  if v_a.status <> 'published' or v_a.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if v_a.due_at is not null and now() > v_a.due_at and not v_a.allow_late_submission
  then return jsonb_build_object('ok', false, 'reason', 'past_due'); end if;
  if exists (
    select 1 from public.feedback f
      join public.answer_submissions sb on sb.id = f.submission_id
      join public.answers an on an.id = sb.answer_id
      join public.assignment_questions q on q.id = an.assignment_question_id
     where q.assignment_id = p_assignment_id and an.student_id = p_student_id)
  then return jsonb_build_object('ok', false, 'reason', 'review_started'); end if;

  perform set_config('hevanti.reopen_submission', p_assignment_id::text || ':' || p_student_id::text, true);
  update public.assignment_students set submitted_at = null
   where assignment_id = p_assignment_id and student_id = p_student_id;
  perform set_config('hevanti.reopen_submission', '', true);

  update public.answers an set status = 'draft'
   where an.student_id = p_student_id and an.status = 'submitted'
     and an.assignment_question_id in (select q.id from public.assignment_questions q where q.assignment_id = p_assignment_id);
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'was_submitted_at', v_at, 'answers_reopened', v_n);
end $$;
revoke all on function public.reopen_submission(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reopen_submission(uuid, uuid) to authenticated;

insert into private.applied_migrations (version, name) values ('20261230000200', 'reopen_submission');

commit;
