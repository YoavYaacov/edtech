-- Rollback for 20261228000100_submit_requires_marks: restores the two functions exactly as they were before
-- (bodies copied from production on 28.12.2026) and drops the helper. No data to restore.
begin;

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

drop function if exists private.unmarked_units(uuid, uuid);
delete from private.applied_migrations where version = '20261228000100';
commit;
