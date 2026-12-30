-- =====================================================================
-- Migration: 20261230000500_resubmit_for_student   (M25, put a reopened submission back to submitted)
-- Asked for: Yoav 30.12.2026, after M22 (return for correction):
--   "תאפשר לי להחזיר להגשה אם נתתי לתלמיד להגיש שוב והוא לא הגיש בסוף. או לכל הפחות, הגשה אוטומטית בשעת הסיום."
--
--   * assignment_students.reopened_at (when the teacher last returned the submission, set by reopen_submission) and
--     assignment_students.submitted_by (NULL = the student; 'teacher' or 'auto' = submitted on the student's behalf).
--   * public.reopen_submission: same as M22, and also records reopened_at and clears submitted_by.
--   * private.submit_for_student(assignment, student, by): submits the student's current answers as they are now.
--     A non-empty draft becomes 'submitted'; a new attempt is added only when its text differs from the last attempt
--     (so an unchanged answer keeps its attempt and any feedback on it). Empty answers stay as they are.
--     Then submitted_at = now(), submitted_by = by.
--   * public.teacher_submit_for_student(assignment, student): the owner teacher, for a submission that was reopened
--     (reopened_at set) and is not submitted now. Works on a published or closed assignment, also after the due date.
--   * private.auto_submit_reopened() + a pg_cron job every 10 minutes: once the due date passes or the assignment is
--     closed, a submission is sent automatically ('auto') for (a) a reopened submission the student did not send again,
--     only when that deadline came AFTER the reopen (a reopen made after the deadline is a deliberate extra chance and
--     is left alone), and (b) a student who never submitted but saved at least one non-empty answer (Yoav 30.12:
--     "ברור שאם תלמיד התחיל מטלה, לא הגיש ועבר הזמן שלה, זה יוגש אוטומטית"). A student with no answer stays not submitted.
--     On 30.12.2026 ~20:20 UTC no student matched (b) or (a) yet, so nothing is submitted the moment this runs.
--
-- Risk tier: R2. Two nullable columns on an existing table (no backfill), one function replaced (M22 body + 2 columns),
--   three new functions, the pg_cron extension (free on Supabase) and one cron job. No policy or grant change beyond
--   execute on the new teacher function. The only row change is the backfill in 1b (reopened_at on rows that are
--   already reopened: one row on 30.12.2026).
-- Prerequisite: 20261230000200 (M22) and 20261230000400 (M24, last applied migration).
-- Rollback: docs/db/rollback/20261230000500_resubmit_for_student_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261230000200') then
    raise exception 'Run 20261230000200_reopen_submission.sql first.';
  end if;
  if not exists (select 1 from private.applied_migrations where version = '20261230000400') then
    raise exception 'Run 20261230000400_push_vapid.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261230000500') then
    raise exception '20261230000500 already applied.';
  end if;
end $$;

-- 1. columns (clients already have table-level SELECT on assignment_students; RLS limits rows as before)
alter table public.assignment_students
  add column reopened_at timestamptz,
  add column submitted_by text constraint assignment_students_submitted_by_check check (submitted_by in ('teacher', 'auto'));

-- 1b. backfill: a whole-assignment submission that is open now although the student already sent answers was reopened
--     before this migration (on 30.12.2026 that is one row, reopened by hand at Yoav's ask). Mark it, so the teacher's
--     button and the automatic submission at the deadline cover it too.
update public.assignment_students s set reopened_at = now()
  from public.assignments a
 where a.id = s.assignment_id and a.kind = 'submission' and s.submitted_at is null and s.reopened_at is null
   and exists (select 1 from public.answer_submissions sb
                 join public.answers an on an.id = sb.answer_id
                 join public.assignment_questions q on q.id = an.assignment_question_id
                where q.assignment_id = s.assignment_id and an.student_id = s.student_id);

-- 2. reopen_submission (M22) also records the reopen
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
  update public.assignment_students set submitted_at = null, reopened_at = now(), submitted_by = null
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

-- 3. the shared step: submit the student's current answers as they stand (caller checks who may and locks the row)
create or replace function private.submit_for_student(p_assignment_id uuid, p_student_id uuid, p_by text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_last text;
  v_n int := 0;
begin
  if p_by not in ('teacher', 'auto') then raise exception 'bad submitter'; end if;
  for r in
    select an.id, an.content from public.answers an
      join public.assignment_questions q on q.id = an.assignment_question_id
     where q.assignment_id = p_assignment_id and an.student_id = p_student_id
       and an.status = 'draft' and btrim(coalesce(an.content, '')) <> ''
     order by q.position, an.id
     for update of an
  loop
    select sb.content into v_last from public.answer_submissions sb
     where sb.answer_id = r.id order by sb.attempt_number desc limit 1;
    if v_last is distinct from r.content then
      insert into public.answer_submissions (answer_id, attempt_number, content)
      select r.id, coalesce(max(attempt_number), 0) + 1, r.content from public.answer_submissions where answer_id = r.id;
    end if;
    update public.answers set status = 'submitted', submitted_at = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  update public.assignment_students set submitted_at = now(), submitted_by = p_by
   where assignment_id = p_assignment_id and student_id = p_student_id and submitted_at is null;
  return v_n;
end $$;
revoke all on function private.submit_for_student(uuid, uuid, text) from public, anon, authenticated;

-- 4. the teacher's action
create or replace function public.teacher_submit_for_student(p_assignment_id uuid, p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
  v_s public.assignment_students;
  v_n int;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.* into v_a from public.assignments a where a.id = p_assignment_id and a.owner_id = v_uid for share;
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select s.* into v_s from public.assignment_students s
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id for update;
  if v_s.assignment_id is null then raise exception 'Not allowed' using errcode = '42501'; end if;

  if v_a.kind is distinct from 'submission' then return jsonb_build_object('ok', false, 'reason', 'not_a_submission'); end if;
  if v_a.status not in ('published', 'closed') then return jsonb_build_object('ok', false, 'reason', 'not_published'); end if;
  if v_s.submitted_at is not null then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;
  if v_s.reopened_at is null then return jsonb_build_object('ok', false, 'reason', 'not_reopened'); end if;

  v_n := private.submit_for_student(p_assignment_id, p_student_id, 'teacher');
  return jsonb_build_object('ok', true, 'answers_submitted', v_n);
end $$;
revoke all on function public.teacher_submit_for_student(uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_submit_for_student(uuid, uuid) to authenticated;

-- 5. automatic submission at the deadline: reopened submissions, and students who started and did not submit
create or replace function private.auto_submit_reopened() returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_done int := 0;
begin
  for r in
    select s.assignment_id, s.student_id from public.assignment_students s
      join public.assignments a on a.id = s.assignment_id
     where s.submitted_at is null
       and a.kind = 'submission' and a.status in ('published', 'closed')
       and (
         -- returned for correction: only when that deadline came after the reopen
         (s.reopened_at is not null
          and ((a.due_at is not null and a.due_at <= now() and s.reopened_at < a.due_at)
               or (a.closed_at is not null and s.reopened_at < a.closed_at)))
         -- never submitted: when the student started (saved at least one non-empty answer)
         or (s.reopened_at is null
             and ((a.due_at is not null and a.due_at <= now()) or a.closed_at is not null)
             and exists (select 1 from public.answers an
                           join public.assignment_questions q on q.id = an.assignment_question_id
                          where q.assignment_id = s.assignment_id and an.student_id = s.student_id
                            and btrim(coalesce(an.content, '')) <> ''))
       )
  loop
    begin
      perform 1 from public.assignments where id = r.assignment_id for share;
      perform 1 from public.assignment_students
        where assignment_id = r.assignment_id and student_id = r.student_id and submitted_at is null for update;
      if found then
        perform private.submit_for_student(r.assignment_id, r.student_id, 'auto');
        v_done := v_done + 1;
      end if;
    exception when others then
      raise warning 'auto_submit_reopened % / %: %', r.assignment_id, r.student_id, sqlerrm;
    end;
  end loop;
  return v_done;
end $$;
revoke all on function private.auto_submit_reopened() from public, anon, authenticated;

-- 6. the schedule (pg_cron: included in Supabase's free plan). Every 10 minutes; the query reads only reopened rows.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('hevanti_auto_submit_reopened', '*/10 * * * *', 'select private.auto_submit_reopened()');

insert into private.applied_migrations (version, name) values ('20261230000500', 'resubmit_for_student');

commit;
