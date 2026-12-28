-- =====================================================================
-- Migration: 20261228000200_answer_activity_v2   (M18, richer work-process signals for the AI-use estimate)
-- Asked for: Yoav 28.12.2026 after "מטלת חימום": students paste legitimately (the Scanner line, the question's own
--   code, their own lines), so a paste alone must not raise a flag. He picked tools 1-7 (18:20): paste source,
--   typing vs pasting, paste right after returning to the window, time vs class, style vs self and class,
--   similarity between students, and replaying how the answer grew.
--
--   * public.answer_activity gets 9 new counters (default 0, numbers only, never content):
--       typed_chars              characters the student typed (net growth not coming from a paste)
--       q_paste_chars            pasted text that is part of the question text or the starter code
--       app_paste_chars          pasted text the student copied inside the app (a lesson, a board post, own answer)
--       ext_paste_count / ext_pasted_chars / ext_max_paste_chars   pastes that match neither (outside the app)
--       ext_kept_chars           how much of those outside pastes is still unchanged in the answer (latest report)
--       return_paste_count / return_paste_max_chars   outside pastes within 20 s after coming back to the window
--     The source of a paste is decided in the student's browser; the pasted text never leaves it.
--   * public.record_answer_activity_v2(...): same rules as record_answer_activity (own row, published assignment,
--     assigned, open for work, answer not submitted, every number clamped) plus the new counters. The old function
--     stays unchanged so the production app keeps working until the new code is merged.
--   * public.answer_snapshots: what the answer looked like over time, for the teacher's replay. One row at most every
--     20 seconds and only when the text changed, at most 300 rows and 20,000 characters each per answer. Written only
--     through public.record_answer_snapshot (same rules as above); the owner teacher reads (RLS private.owns_aq).
--     Students cannot read or write the table directly. Rows go away with their question or student (CASCADE).
--     PRIVACY: this is the student's own answer text over time (the final text is already stored in answers).
--
-- Risk tier: R1. One existing table gets new columns with defaults (no existing value changes); one new table and
--   two new functions. No existing function, policy, row or TeacherApp object is touched.
-- Prerequisite: 20261228000100 (last applied migration).
-- Rollback: docs/db/rollback/20261228000200_answer_activity_v2_rollback.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from private.applied_migrations where version = '20261228000100') then
    raise exception 'Run 20261228000100_submit_requires_marks.sql first.';
  end if;
  if exists (select 1 from private.applied_migrations where version = '20261228000200') then
    raise exception '20261228000200 already applied.';
  end if;
end $$;

-- 1. new counters
alter table public.answer_activity
  add column typed_chars            integer not null default 0 check (typed_chars >= 0),
  add column q_paste_chars          integer not null default 0 check (q_paste_chars >= 0),
  add column app_paste_chars        integer not null default 0 check (app_paste_chars >= 0),
  add column ext_paste_count        integer not null default 0 check (ext_paste_count >= 0),
  add column ext_pasted_chars       integer not null default 0 check (ext_pasted_chars >= 0),
  add column ext_max_paste_chars    integer not null default 0 check (ext_max_paste_chars >= 0),
  add column ext_kept_chars         integer not null default 0 check (ext_kept_chars >= 0),
  add column return_paste_count     integer not null default 0 check (return_paste_count >= 0),
  add column return_paste_max_chars integer not null default 0 check (return_paste_max_chars >= 0);

-- 2. shared gate: the caller may write work-process data for this question right now
create or replace function private.activity_gate(p_assignment_question_id uuid, p_uid uuid)
 returns text
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_a uuid;
  v_status text;
begin
  if p_uid is null then return 'not_allowed'; end if;
  select a.id into v_a
    from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = p_uid
   where q.id = p_assignment_question_id and a.status = 'published';
  if v_a is null then return 'not_allowed'; end if;
  if not private.assignment_open_for_work(v_a, p_uid) then return 'closed_for_work'; end if;
  select status into v_status from public.answers where assignment_question_id = p_assignment_question_id and student_id = p_uid;
  if v_status = 'submitted' then return 'already_submitted'; end if;
  return 'ok';
end;
$function$;
revoke all on function private.activity_gate(uuid, uuid) from public, anon, authenticated;

-- 3. counters v2
create or replace function public.record_answer_activity_v2(
  p_assignment_question_id uuid,
  p_opened boolean,
  p_active_seconds integer,
  p_paste_count integer,
  p_pasted_chars integer,
  p_max_paste_chars integer,
  p_typed_chars integer,
  p_q_paste_chars integer,
  p_app_paste_chars integer,
  p_ext_paste_count integer,
  p_ext_pasted_chars integer,
  p_ext_max_paste_chars integer,
  p_ext_kept_chars integer,          -- latest value, null = unchanged
  p_return_paste_count integer,
  p_return_paste_max_chars integer
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid  uuid := (select auth.uid());
  v_gate text;
  c_cap  constant integer := 1000000000;
  v_active integer := least(greatest(coalesce(p_active_seconds, 0), 0), 120);
  v_pastes integer := least(greatest(coalesce(p_paste_count, 0), 0), 50);
  v_chars  integer := least(greatest(coalesce(p_pasted_chars, 0), 0), 200000);
  v_max    integer := least(greatest(coalesce(p_max_paste_chars, 0), 0), 200000);
  v_typed  integer := least(greatest(coalesce(p_typed_chars, 0), 0), 50000);
  v_q      integer := least(greatest(coalesce(p_q_paste_chars, 0), 0), 200000);
  v_app    integer := least(greatest(coalesce(p_app_paste_chars, 0), 0), 200000);
  v_ec     integer := least(greatest(coalesce(p_ext_paste_count, 0), 0), 50);
  v_ech    integer := least(greatest(coalesce(p_ext_pasted_chars, 0), 0), 200000);
  v_emax   integer := least(greatest(coalesce(p_ext_max_paste_chars, 0), 0), 200000);
  v_kept   integer := case when p_ext_kept_chars is null then null else least(greatest(p_ext_kept_chars, 0), 200000) end;
  v_rc     integer := least(greatest(coalesce(p_return_paste_count, 0), 0), 50);
  v_rmax   integer := least(greatest(coalesce(p_return_paste_max_chars, 0), 0), 200000);
begin
  v_gate := private.activity_gate(p_assignment_question_id, v_uid);
  if v_gate = 'not_allowed' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_gate <> 'ok' then return jsonb_build_object('ok', false, 'reason', v_gate); end if;
  if not coalesce(p_opened, false) and v_active = 0 and v_pastes = 0 and v_typed = 0 and v_kept is null then
    return jsonb_build_object('ok', true);
  end if;

  insert into public.answer_activity as t (
    assignment_question_id, student_id, active_seconds, paste_count, pasted_chars, max_paste_chars,
    typed_chars, q_paste_chars, app_paste_chars, ext_paste_count, ext_pasted_chars, ext_max_paste_chars,
    ext_kept_chars, return_paste_count, return_paste_max_chars)
  values (
    p_assignment_question_id, v_uid, v_active, v_pastes, v_chars, least(v_max, v_chars),
    v_typed, v_q, v_app, v_ec, v_ech, least(v_emax, v_ech),
    coalesce(v_kept, 0), v_rc, v_rmax)
  on conflict (assignment_question_id, student_id) do update set
    last_activity_at       = now(),
    active_seconds         = least(t.active_seconds::bigint + excluded.active_seconds, c_cap)::integer,
    paste_count            = least(t.paste_count::bigint + excluded.paste_count, c_cap)::integer,
    pasted_chars           = least(t.pasted_chars::bigint + excluded.pasted_chars, c_cap)::integer,
    max_paste_chars        = greatest(t.max_paste_chars, excluded.max_paste_chars),
    typed_chars            = least(t.typed_chars::bigint + excluded.typed_chars, c_cap)::integer,
    q_paste_chars          = least(t.q_paste_chars::bigint + excluded.q_paste_chars, c_cap)::integer,
    app_paste_chars        = least(t.app_paste_chars::bigint + excluded.app_paste_chars, c_cap)::integer,
    ext_paste_count        = least(t.ext_paste_count::bigint + excluded.ext_paste_count, c_cap)::integer,
    ext_pasted_chars       = least(t.ext_pasted_chars::bigint + excluded.ext_pasted_chars, c_cap)::integer,
    ext_max_paste_chars    = greatest(t.ext_max_paste_chars, excluded.ext_max_paste_chars),
    ext_kept_chars         = case when v_kept is null then t.ext_kept_chars else v_kept end,
    return_paste_count     = least(t.return_paste_count::bigint + excluded.return_paste_count, c_cap)::integer,
    return_paste_max_chars = greatest(t.return_paste_max_chars, excluded.return_paste_max_chars);
  return jsonb_build_object('ok', true);
end;
$function$;
comment on function public.record_answer_activity_v2(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) is
  'M18: the assigned student reports counter increments (and the latest kept-paste length) for their own open, unsubmitted answer. Numbers only.';
revoke all on function public.record_answer_activity_v2(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.record_answer_activity_v2(uuid, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) to authenticated;

-- 4. snapshots for the replay
create table public.answer_snapshots (
  id                     bigint generated always as identity primary key,
  assignment_question_id uuid        not null references public.assignment_questions(id) on delete cascade,
  student_id             uuid        not null references public.profiles(id) on delete cascade,
  taken_at               timestamptz not null default now(),
  content                text        not null check (length(content) <= 20000)
);
create index answer_snapshots_aq_student_idx on public.answer_snapshots (assignment_question_id, student_id, taken_at);
comment on table public.answer_snapshots is
  'M18: the student''s answer text over time (at most every 20 s, only on change, 300 per answer) for the teacher''s replay. Teacher reads own; students write only via record_answer_snapshot.';

alter table public.answer_snapshots enable row level security;
revoke all on public.answer_snapshots from public, anon, authenticated;
grant select on public.answer_snapshots to authenticated;
create policy "answer_snapshots: owner teacher reads" on public.answer_snapshots
  for select to authenticated using (private.owns_aq(assignment_question_id));

create or replace function public.record_answer_snapshot(p_assignment_question_id uuid, p_content text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid     uuid := (select auth.uid());
  v_gate    text;
  v_content text := left(coalesce(p_content, ''), 20000);
  v_last    record;
  v_count   integer;
begin
  v_gate := private.activity_gate(p_assignment_question_id, v_uid);
  if v_gate = 'not_allowed' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_gate <> 'ok' then return jsonb_build_object('ok', false, 'reason', v_gate); end if;

  select taken_at, content into v_last from public.answer_snapshots
   where assignment_question_id = p_assignment_question_id and student_id = v_uid
   order by taken_at desc limit 1;
  if found and v_last.content = v_content then return jsonb_build_object('ok', true, 'skipped', 'same'); end if;
  if found and v_last.taken_at > now() - interval '20 seconds' then return jsonb_build_object('ok', true, 'skipped', 'too_soon'); end if;
  select count(*) into v_count from public.answer_snapshots
   where assignment_question_id = p_assignment_question_id and student_id = v_uid;
  if v_count >= 300 then return jsonb_build_object('ok', true, 'skipped', 'cap'); end if;

  insert into public.answer_snapshots (assignment_question_id, student_id, content)
  values (p_assignment_question_id, v_uid, v_content);
  return jsonb_build_object('ok', true);
end;
$function$;
comment on function public.record_answer_snapshot(uuid, text) is
  'M18: the assigned student stores a snapshot of their own open, unsubmitted answer (rate-limited, capped).';
revoke all on function public.record_answer_snapshot(uuid, text) from public, anon;
grant execute on function public.record_answer_snapshot(uuid, text) to authenticated;

insert into private.applied_migrations (version, name) values ('20261228000200', 'answer_activity_v2');

commit;
