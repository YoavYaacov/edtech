-- =====================================================================
-- Migration: 20261228000100_submit_requires_marks   (M17, no submission before every question is marked)
-- Asked for: Yoav 28.12.2026, after two students submitted "מטלת חימום" with only question 1 of 4 answered:
--   "תתקן שאי אפשר להגיש עד שהם סימנו בכל השאלות אם פתרו ויתרו או לשאול את יואב".
--
--   * private.unmarked_units(assignment, student): how many answerable units (a question without parts, or each part
--     of a question with parts) have no assignment_progress row for the student (= still "טרם ניסיתי").
--   * public.submit_assignment: refuses with reason 'unmarked' (and the count) while any unit is unmarked.
--   * public.submit_answer: in an assignment submitted as a whole (kind 'submission', submission_required not false)
--     refuses with reason 'unmarked' too. The app submits each answer BEFORE the assignment, so without this the
--     current production screen would lock the answers and only then fail on the assignment. With it, nothing is
--     locked: every answer is refused first. Legacy/guided assignments are unchanged.
--
-- Risk tier: R1. Two existing functions are edited in place (one check each, anchored text), one helper added.
--   No table, column, row, policy, grant or TeacherApp object is touched. No existing data changes.
--   Students who already submitted are not affected (both functions stop earlier for them).
-- Prerequisite: 20261223000100 (last applied migration).
-- Rollback: docs/db/rollback/20261228000100_submit_requires_marks_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261223000100') then
    raise exception 'Run 20261223000100_class_recipients.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261228000100') then
    raise exception '20261228000100 already applied.';
  end if;
end $$;

-- 1. helper
create or replace function private.unmarked_units(p_assignment_id uuid, p_student uuid)
 returns integer
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select count(*)::int from public.assignment_questions aq
   where aq.assignment_id = p_assignment_id
     and not exists (select 1 from public.assignment_questions c where c.parent_id = aq.id)
     and not exists (select 1 from public.assignment_progress p where p.assignment_question_id = aq.id and p.student_id = p_student);
$function$;
revoke all on function private.unmarked_units(uuid, uuid) from public, anon, authenticated;

-- 2. submit_assignment (live body + M17 check)
CREATE OR REPLACE FUNCTION public.submit_assignment(p_assignment_id uuid, p_confirm_partial boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
  v_total int; v_done int; v_at timestamptz;
  v_unmarked int;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.* into v_a from public.assignments a
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where a.id = p_assignment_id and a.status in ('published', 'closed');
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_a.kind is distinct from 'submission' then return jsonb_build_object('ok', false, 'reason', 'not_a_submission'); end if;
  if v_a.status = 'closed' or v_a.closed_at is not null
     or (v_a.due_at is not null and now() > v_a.due_at and not v_a.allow_late_submission)
  then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

  update public.assignments set first_activity_at = coalesce(first_activity_at, now()) where id = p_assignment_id;
  perform 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid for update;
  if exists (select 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is not null)
  then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;

  -- M17: every question (every part of a question with parts) carries the student's own mark first
  v_unmarked := private.unmarked_units(p_assignment_id, v_uid);
  if v_unmarked > 0 then return jsonb_build_object('ok', false, 'reason', 'unmarked', 'unmarked', v_unmarked); end if;

  -- M8
  select count(*) into v_total from public.assignment_questions aq where aq.assignment_id = p_assignment_id
    and not exists (select 1 from public.assignment_questions c where c.parent_id = aq.id);
  select count(distinct q.id) into v_done from public.answers an
    join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and btrim(coalesce(an.content, '')) <> ''
     and not exists (select 1 from public.assignment_questions c where c.parent_id = q.id);
  if v_done < v_total and not p_confirm_partial
  then return jsonb_build_object('ok', false, 'reason', 'partial_needs_confirm', 'answered', v_done, 'total', v_total); end if;

  update public.assignment_students set submitted_at = now()
   where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is null returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $function$;

-- 3. submit_answer (live body + M17 check)
CREATE OR REPLACE FUNCTION public.submit_answer(p_assignment_question_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_answer public.answers;
  v_attempt int;
  v_aid uuid;
begin
  select a.id into v_aid from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where q.id = p_assignment_question_id and a.status = 'published';
  if v_aid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not private.assignment_open_for_work(v_aid, v_uid) then return jsonb_build_object('ok', false, 'reason', 'closed_for_work'); end if;
  -- M17: in an assignment that is submitted as a whole, an answer goes in only when every question is marked
  if exists (select 1 from public.assignments a where a.id = v_aid and a.kind = 'submission' and a.submission_required is distinct from false)
     and private.unmarked_units(v_aid, v_uid) > 0
  then return jsonb_build_object('ok', false, 'reason', 'unmarked'); end if;
  select * into v_answer from public.answers
   where assignment_question_id = p_assignment_question_id and student_id = v_uid for update;
  if v_answer.id is null or btrim(v_answer.content) = '' then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  if v_answer.status <> 'draft' then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;
  select coalesce(max(attempt_number), 0) + 1 into v_attempt from public.answer_submissions where answer_id = v_answer.id;
  insert into public.answer_submissions (answer_id, attempt_number, content) values (v_answer.id, v_attempt, v_answer.content);
  update public.answers set status = 'submitted', submitted_at = now() where id = v_answer.id;
  return jsonb_build_object('ok', true, 'attempt', v_attempt);
end;
$function$;

insert into private.applied_migrations (version, name) values ('20261228000100', 'submit_requires_marks');

commit;
