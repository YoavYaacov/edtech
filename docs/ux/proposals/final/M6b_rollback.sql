-- rollback של M6ב (מתוקן 13.12.2026 מול המסד החי אחרי M13).
-- גופי ארבע הפונקציות זהים לגופים החיים לפני M6ב (נבדק ב-md5). לא נוגע ב-assignment_open_for_work, ששייכת ל-M13.
begin;
drop policy "aq_hints: student reads revealed" on public.assignment_question_hints;
drop policy "aq_solutions: student reads revealed" on public.assignment_question_solutions;
CREATE OR REPLACE FUNCTION private.can_work_on_aq(p_aq_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = (select auth.uid())
    where q.id = p_aq_id and a.status = 'published'
  );
$function$;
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
begin
  if not exists (
    select 1 from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
    where q.id = p_assignment_question_id and a.status = 'published'
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_answer from public.answers
  where assignment_question_id = p_assignment_question_id and student_id = v_uid for update;
  if v_answer.id is null or btrim(v_answer.content) = '' then
    return jsonb_build_object('ok', false, 'reason', 'empty');
  end if;
  if v_answer.status <> 'draft' then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;
  select coalesce(max(attempt_number), 0) + 1 into v_attempt
  from public.answer_submissions where answer_id = v_answer.id;
  insert into public.answer_submissions (answer_id, attempt_number, content)
  values (v_answer.id, v_attempt, v_answer.content);
  update public.answers set status = 'submitted', submitted_at = now() where id = v_answer.id;
  return jsonb_build_object('ok', true, 'attempt', v_attempt);
end;
$function$;
CREATE OR REPLACE FUNCTION public.reveal_hint(p_assignment_question_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_q public.assignment_questions;
  v_next smallint;
begin
  select q.* into v_q from public.assignment_questions q
  join public.assignments a on a.id = q.assignment_id
  join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
  where q.id = p_assignment_question_id and a.status in ('published', 'closed');
  if v_q.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_q.hint_policy <> 'on_request' then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select coalesce(max(level), 0) + 1 into v_next from public.question_reveals
  where assignment_question_id = v_q.id and student_id = v_uid and kind = 'hint';
  if v_next > v_q.hint_count then
    return jsonb_build_object('ok', false, 'reason', 'no_more_hints');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'hint', v_next, v_uid);
  return jsonb_build_object('ok', true, 'level', v_next);
end;
$function$;
CREATE OR REPLACE FUNCTION public.reveal_solution(p_assignment_question_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_q public.assignment_questions;
begin
  select q.* into v_q from public.assignment_questions q
  join public.assignments a on a.id = q.assignment_id
  join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
  where q.id = p_assignment_question_id and a.status in ('published', 'closed');
  if v_q.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not v_q.has_solution then
    return jsonb_build_object('ok', false, 'reason', 'no_solution');
  end if;
  if v_q.solution_policy <> 'after_submit' then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  if not exists (select 1 from public.answers where assignment_question_id = v_q.id
                 and student_id = v_uid and status = 'submitted') then
    return jsonb_build_object('ok', false, 'reason', 'submit_first');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'solution', 0, v_uid)
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$function$;
create policy "aq_hints: student reads revealed" on public.assignment_question_hints for select to authenticated using (
  private.has_reveal(assignment_question_id, 'hint'::text, level) and private.is_recipient(private.aq_assignment(assignment_question_id)));
create policy "aq_solutions: student reads revealed" on public.assignment_question_solutions for select to authenticated using (
  private.has_reveal(assignment_question_id, 'solution'::text, 0::smallint) and private.is_recipient(private.aq_assignment(assignment_question_id)));
drop policy "aq_answers: student reads revealed" on public.assignment_question_answers;
drop function public.teacher_reveal_answer(uuid, uuid);
drop function public.reveal_answer(uuid);
drop function private.my_reveal_gate(uuid, text);
drop function private.teacher_revealed(uuid, text, smallint);
drop function private.hints_allowed(uuid);
drop function private.reveal_gate(uuid, uuid, text);
delete from private.applied_migrations where version = '20261209000500';
commit;
