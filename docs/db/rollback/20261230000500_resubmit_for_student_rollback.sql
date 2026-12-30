-- Rollback of 20261230000500_resubmit_for_student (M25).
-- Removes the cron job and the new functions, restores reopen_submission exactly as in M22, drops the two columns
-- (their values, reopened_at and submitted_by, are lost; submissions themselves stay as they are), and drops pg_cron
-- only when no other cron job exists.
begin;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hevanti_auto_submit_reopened';
  end if;
end $$;

drop function if exists private.auto_submit_reopened();
drop function if exists public.teacher_submit_for_student(uuid, uuid);
drop function if exists private.submit_for_student(uuid, uuid, text);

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

alter table public.assignment_students drop column if exists submitted_by, drop column if exists reopened_at;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and not exists (select 1 from cron.job) then
    drop extension pg_cron;
  end if;
end $$;

delete from private.applied_migrations where version = '20261230000500';

commit;
