-- =====================================================================
-- Migration: 20261222000100_answer_activity   (M15, work-process counters for the AI-use estimate)
-- Asked for: Yoav 22.12.2026 ("שלב 1 וגם 2": record per answer the time from opening the question to submission and
--   paste events; show them to the teacher beside the AI-use estimate and pass them to ai-review). Migrations approved
--   in advance by him the same evening.
--
--   * public.answer_activity: one row per (assignment question, student). Counters only:
--       first_opened_at   first time the student opened the question (kept: the earliest)
--       last_activity_at  last report
--       active_seconds    seconds the question was on screen in a visible, focused tab (approximate)
--       paste_count, pasted_chars, max_paste_chars   paste events in the answer editor (lengths only)
--     PRIVACY: no column for pasted or typed text exists. Nothing identifying beyond the two keys.
--   * public.record_answer_activity(...): the student's editor reports small increments (about once a minute). It only
--     writes for the caller's own row, only for a published assignment they are assigned to, only while the assignment
--     is open for their work and the answer is not submitted. Each report is clamped (at most 120 active seconds,
--     50 pastes, 200,000 characters), so one call cannot write absurd numbers. Numbers are self-reported by the
--     browser and approximate: they are a hint for the teacher, never proof.
--   * Teacher reads the rows of their own assignments (RLS, private.owns_aq). Students cannot read or write the table
--     directly. anon has nothing.
--
-- Risk tier: R0/R1. New table + new function only. No existing table, column, row, function, policy or trigger is
--   altered; nothing in TeacherApp's schemas is touched. Rows go away with their question or student (ON DELETE CASCADE,
--   like public.answers).
-- Prerequisite: 20261216000100 (last applied migration).
-- Rollback: docs/db/rollback/20261222000100_answer_activity_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261216000100') then
    raise exception 'Run 20261216000100_question_import_batches.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261222000100') then
    raise exception '20261222000100 already applied.';
  end if;
end $$;

create table public.answer_activity (
  assignment_question_id uuid        not null references public.assignment_questions(id) on delete cascade,
  student_id             uuid        not null references public.profiles(id) on delete cascade,
  first_opened_at        timestamptz not null default now(),
  last_activity_at       timestamptz not null default now(),
  active_seconds         integer     not null default 0 check (active_seconds >= 0),
  paste_count            integer     not null default 0 check (paste_count >= 0),
  pasted_chars           integer     not null default 0 check (pasted_chars >= 0),
  max_paste_chars        integer     not null default 0 check (max_paste_chars >= 0),
  primary key (assignment_question_id, student_id)
);
comment on table public.answer_activity is
  'M15: per-answer work-process counters (open time, active seconds, paste counts/lengths). Never content. Teacher reads own; students write only via record_answer_activity.';

alter table public.answer_activity enable row level security;
revoke all on public.answer_activity from public, anon, authenticated;
grant select on public.answer_activity to authenticated;

create policy "answer_activity: owner teacher reads" on public.answer_activity
  for select to authenticated using (private.owns_aq(assignment_question_id));

create or replace function public.record_answer_activity(
  p_assignment_question_id uuid,
  p_opened boolean,
  p_active_seconds integer,
  p_paste_count integer,
  p_pasted_chars integer,
  p_max_paste_chars integer
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid    uuid := (select auth.uid());
  v_a      uuid;
  v_status text;
  v_active integer := least(greatest(coalesce(p_active_seconds, 0), 0), 120);
  v_pastes integer := least(greatest(coalesce(p_paste_count, 0), 0), 50);
  v_chars  integer := least(greatest(coalesce(p_pasted_chars, 0), 0), 200000);
  v_max    integer := least(greatest(coalesce(p_max_paste_chars, 0), 0), 200000);
  c_cap    constant integer := 1000000000;
begin
  if v_uid is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.id into v_a
    from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where q.id = p_assignment_question_id and a.status = 'published';
  if v_a is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not private.assignment_open_for_work(v_a, v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'closed_for_work');
  end if;
  select status into v_status from public.answers where assignment_question_id = p_assignment_question_id and student_id = v_uid;
  if v_status = 'submitted' then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;
  if not coalesce(p_opened, false) and v_active = 0 and v_pastes = 0 then return jsonb_build_object('ok', true); end if;

  insert into public.answer_activity (assignment_question_id, student_id, active_seconds, paste_count, pasted_chars, max_paste_chars)
  values (p_assignment_question_id, v_uid, v_active, v_pastes, v_chars, least(v_max, v_chars))
  on conflict (assignment_question_id, student_id) do update set
    last_activity_at = now(),
    active_seconds   = least(public.answer_activity.active_seconds::bigint + excluded.active_seconds, c_cap)::integer,
    paste_count      = least(public.answer_activity.paste_count::bigint + excluded.paste_count, c_cap)::integer,
    pasted_chars     = least(public.answer_activity.pasted_chars::bigint + excluded.pasted_chars, c_cap)::integer,
    max_paste_chars  = greatest(public.answer_activity.max_paste_chars, excluded.max_paste_chars);
  return jsonb_build_object('ok', true);
end;
$function$;

comment on function public.record_answer_activity(uuid, boolean, integer, integer, integer, integer) is
  'M15: the assigned student reports small counter increments for their own open, unsubmitted answer. Lengths only, never content.';
revoke all on function public.record_answer_activity(uuid, boolean, integer, integer, integer, integer) from public, anon;
grant execute on function public.record_answer_activity(uuid, boolean, integer, integer, integer, integer) to authenticated;

insert into private.applied_migrations (version, name) values ('20261222000100', 'answer_activity');

commit;
