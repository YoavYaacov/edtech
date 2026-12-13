-- M13 — תשובה סופית ודיווח התקדמות. גרסה 20261209000450.
-- הורצה בייצור 13.12.2026 ~21:45 שעון ישראל (execute_sql, טרנזקציה אחת), באישור מפורש של Yoav ואחרי צילום מצב (מסלול א׳). גופי 7 הפונקציות זהים (md5) לקובץ. ביטול: docs/ux/proposals/final/M13_rollback.sql (ב־PR 36) מחזיר את 4 הפונקציות לגוף שלפני.
-- דרגת סיכון R2. גרסה: 20261209000450. דורש M5א-1, M5א-2, M6א. נדרש לפני M6ב ולפני M5א-3.
-- (השם M7 תפוס בתוכנית ל"תמונות בשאלות"; M8–M12 תפוסים. לכן M13.)
-- שאלות קיימות: final_answer_md ריק, ללא מילוי אוטומטי. מטלות ישנות (kind IS NULL): ללא שינוי התנהגות.
begin;

-- ---------- 1. תשובה סופית בבנק (בצד הסודי: question_solutions, קריאה/כתיבה לבעלים בלבד) ----------
alter table public.question_solutions add column final_answer_md text not null default '' check (char_length(final_answer_md) <= 20000);
-- הרשאות עמודות מפורשות (בטבלה הזו ההרשאות לפי עמודה; בלי זה save_question של המורה נכשל ב-42501)
grant select (final_answer_md), insert (final_answer_md), update (final_answer_md) on public.question_solutions to authenticated;

-- ---------- 2. צילום במטלה + דגל ----------
alter table public.assignment_questions add column has_final_answer boolean not null default false;
grant select (has_final_answer) on public.assignment_questions to authenticated;

create table public.assignment_question_answers (
  assignment_question_id uuid primary key references public.assignment_questions(id) on delete cascade,
  content_md text not null
);
alter table public.assignment_question_answers enable row level security;
revoke all on public.assignment_question_answers from anon, authenticated;
grant select on public.assignment_question_answers to authenticated;
create policy "aq_answers: owner reads" on public.assignment_question_answers for select to authenticated using (private.owns_aq(assignment_question_id));
-- מדיניות קריאה לתלמיד נוספת ב-M6ב (תלויה בשער החשיפה)

-- ---------- 3. חשיפה מסוג 'answer' ביומן החשיפות (היסטוריה בלבד; ההרשאה נבדקת תמיד מחדש) ----------
alter table public.question_reveals drop constraint question_reveals_kind_check, drop constraint question_reveals_check;
alter table public.question_reveals
  add constraint question_reveals_kind_check check (kind in ('hint', 'solution', 'answer')),
  add constraint question_reveals_check check ((kind = 'hint' and level between 1 and 3) or (kind in ('solution', 'answer') and level = 0));

-- ---------- 4. מצב חשיפה חדש after_solved; חסימת שילוב בלתי אפשרי ----------
alter table public.assignments
  drop constraint assignments_answer_vis_chk, drop constraint assignments_solution_vis_chk;
alter table public.assignments
  add constraint assignments_answer_vis_chk   check (answer_visibility   in ('never','after_question_done','after_part_done','after_submission','after_solved','open')),
  add constraint assignments_solution_vis_chk check (solution_visibility in ('never','after_question_done','after_part_done','after_submission','after_solved','open')),
  -- במצב "דיווח בלבד" אין תשובה שנשלחת, ולכן "אחרי שאלה/חלק" לא יכול להתקיים לעולם
  add constraint assignments_progress_vis_chk check (
    response_mode is distinct from 'progress_only'
    or (answer_visibility not in ('after_question_done','after_part_done') and solution_visibility not in ('after_question_done','after_part_done')));

-- ---------- 5. עזר: האם המטלה פתוחה לעבודה (הועבר מ-M6ב; M6ב משתמש בו) ----------
create function private.assignment_open_for_work(p_assignment_id uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.kind is null then true
      when a.kind = 'submission' and s.submitted_at is not null then false
      when a.kind = 'submission' and not a.allow_late_submission and a.due_at is not null and now() > a.due_at then false
      else true end
    from public.assignments a
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = p_student
    where a.id = p_assignment_id), false);
$$;
revoke all on function private.assignment_open_for_work(uuid, uuid) from public, anon, authenticated;

-- ---------- 6. דיווח התקדמות אישי ----------
create table public.assignment_progress (
  assignment_question_id uuid not null references public.assignment_questions(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  state text not null check (state in ('solved', 'struggling', 'gave_up')),   -- "לא ניסיתי" = אין שורה
  updated_at timestamptz not null default now(),
  primary key (assignment_question_id, student_id)
);
create index assignment_progress_student_idx on public.assignment_progress (student_id);
alter table public.assignment_progress enable row level security;
revoke all on public.assignment_progress from anon, authenticated;
grant select on public.assignment_progress to authenticated;
-- המורה רואה לפי רמת המעקב של המטלה (full/progress); התלמיד רואה תמיד את שלו, גם ב-minimal
create function private.sees_progress(p_aq_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignment_questions q join public.assignments a on a.id = q.assignment_id
                 where q.id = p_aq_id and a.owner_id = (select auth.uid()) and a.tracking_level in ('full', 'progress'));
$$;
revoke all on function private.sees_progress(uuid) from public, anon, authenticated;
grant execute on function private.sees_progress(uuid) to authenticated;
create policy "progress: student reads own" on public.assignment_progress for select to authenticated using (student_id = (select auth.uid()));
create policy "progress: teacher reads by tracking" on public.assignment_progress for select to authenticated using (private.sees_progress(assignment_question_id));

create trigger assignment_progress_mark_activity after insert or update on public.assignment_progress
  for each row execute function private.mark_first_activity();   -- פעילות משמעותית ← נעילת ליבה (אותה פונקציה כמו answers)

create function public.report_progress(p_assignment_question_id uuid, p_state text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.assignments;
begin
  if p_state is null or p_state not in ('not_tried', 'solved', 'struggling', 'gave_up') then
    return jsonb_build_object('ok', false, 'reason', 'bad_state');
  end if;
  select a.* into v_a from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where q.id = p_assignment_question_id and a.status = 'published';
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_a.kind is null then return jsonb_build_object('ok', false, 'reason', 'legacy'); end if;   -- מטלות ישנות: אין דיווח
  if not private.assignment_open_for_work(v_a.id, v_uid) then return jsonb_build_object('ok', false, 'reason', 'closed_for_work'); end if;
  if p_state = 'not_tried' then
    delete from public.assignment_progress where assignment_question_id = p_assignment_question_id and student_id = v_uid;
  else
    insert into public.assignment_progress (assignment_question_id, student_id, state) values (p_assignment_question_id, v_uid, p_state)
    on conflict (assignment_question_id, student_id) do update set state = excluded.state, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'state', p_state);
end;
$$;
revoke all on function public.report_progress(uuid, text) from public, anon;
grant execute on function public.report_progress(uuid, text) to authenticated;

-- ---------- פונקציות קיימות (גוף חי + תוספות סימון 'M13') ----------
CREATE OR REPLACE FUNCTION private.resolve_question(p_question_id uuid, p_language text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q          public.questions;
  v          public.question_variants;
  s          public.question_solutions;
  v_primary  text;
  v_hints    jsonb;
  v_source   text;
begin
  select * into q from public.questions where id = p_question_id;
  if q.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select programming_language into v_primary from public.courses where id = q.course_id;
  select * into s from public.question_solutions where question_id = q.id;

  v_hints := (select coalesce(jsonb_agg(jsonb_build_object('level', h.level, 'content_md', h.content_md) order by h.level), '[]'::jsonb)
              from public.question_hints h where h.question_id = q.id);

  -- 1-4: the base
  if p_language is null
     or q.is_language_neutral
     or q.programming_language = p_language
     or (q.programming_language is null and p_language = v_primary) then
    v_source := case when p_language is null then 'base'
                     when q.is_language_neutral then 'neutral'
                     else 'base' end;
    return jsonb_build_object(
      'ok', true, 'source', v_source,
      'title', q.title, 'body_md', q.body_md, 'question_type', q.question_type,
      'programming_language', case when p_language is null then q.programming_language else p_language end,
      'starter_code', q.starter_code, 'hints', v_hints,
      'solution_code', coalesce(s.solution_code, ''), 'explanation_md', coalesce(s.explanation_md, ''),
      'final_answer_md', coalesce(s.final_answer_md, ''));
  end if;

  -- 5: a variant
  select * into v from public.question_variants where question_id = q.id and programming_language = p_language;
  if v.id is not null then
    return jsonb_build_object(
      'ok', true, 'source', 'variant',
      'title', q.title, 'body_md', coalesce(v.body_md, q.body_md), 'question_type', q.question_type,
      'programming_language', p_language,
      'starter_code', v.starter_code, 'hints', coalesce(v.hints, v_hints),
      'solution_code', v.solution_code, 'explanation_md', v.explanation_md,
      'final_answer_md', '');   -- תשובה סופית לווריאנטים: בשלב מאוחר
  end if;

  -- 6: blocked
  return jsonb_build_object('ok', false,
    'reason', case when q.programming_language is null then 'unclassified' else 'missing_variant' end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_question(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_hint   jsonb;
  v_levels smallint[] := '{}';
  v_tags   text[] := coalesce(array(select btrim(t) from jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb)) t
                                    where btrim(t) <> ''), '{}');
  v_neutral boolean := (p ->> 'is_language_neutral')::boolean;   -- NULL when the key is absent
  v_lang    text := nullif(p ->> 'programming_language', '');
begin
  if v_id is null then
    v_neutral := coalesce(v_neutral, false);
    if v_neutral then v_lang := null; end if;
    insert into public.questions (owner_id, course_id, title, body_md, question_type, programming_language,
      is_language_neutral, starter_code, difficulty, source_type, source_year, source_exam, tags, status)
    values ((select auth.uid()), (p ->> 'course_id')::uuid, btrim(p ->> 'title'), coalesce(p ->> 'body_md', ''),
      coalesce(p ->> 'question_type', 'code'), v_lang, v_neutral,
      coalesce(p ->> 'starter_code', ''), coalesce(p ->> 'difficulty', 'intermediate'),
      coalesce(p ->> 'source_type', 'original'), nullif(p ->> 'source_year', '')::integer,
      coalesce(p ->> 'source_exam', ''), v_tags, coalesce(p ->> 'status', 'draft'))
    returning id into v_id;
  else
    delete from public.question_topics where question_id = v_id;
    if coalesce(v_neutral, (select is_language_neutral from public.questions where id = v_id), false) then
      v_lang := null;
    end if;
    update public.questions set
      course_id = (p ->> 'course_id')::uuid,
      title = btrim(p ->> 'title'),
      body_md = coalesce(p ->> 'body_md', ''),
      question_type = coalesce(p ->> 'question_type', 'code'),
      programming_language = v_lang,
      is_language_neutral = coalesce(v_neutral, is_language_neutral),
      starter_code = coalesce(p ->> 'starter_code', ''),
      difficulty = coalesce(p ->> 'difficulty', 'intermediate'),
      source_type = coalesce(p ->> 'source_type', 'original'),
      source_year = nullif(p ->> 'source_year', '')::integer,
      source_exam = coalesce(p ->> 'source_exam', ''),
      tags = v_tags,
      status = coalesce(p ->> 'status', 'draft')
    where id = v_id;
    if not found then
      raise exception 'Question not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.question_topics (question_id, topic_id)
  select v_id, t::uuid from jsonb_array_elements_text(coalesce(p -> 'topic_ids', '[]'::jsonb)) t
  on conflict do nothing;

  for v_hint in select * from jsonb_array_elements(coalesce(p -> 'hints', '[]'::jsonb)) loop
    if btrim(coalesce(v_hint ->> 'content_md', '')) <> '' then
      insert into public.question_hints (question_id, level, content_md)
      values (v_id, (v_hint ->> 'level')::smallint, v_hint ->> 'content_md')
      on conflict (question_id, level) do update set content_md = excluded.content_md;
      v_levels := v_levels || (v_hint ->> 'level')::smallint;
    end if;
  end loop;
  delete from public.question_hints where question_id = v_id and not (level = any (v_levels));

  -- final_answer_md: אם המפתח חסר בבקשה (לקוח ישן) — הערך הקיים נשמר ולא מתאפס
  insert into public.question_solutions (question_id, solution_code, explanation_md, final_answer_md)
  values (v_id, coalesce(p -> 'solution' ->> 'solution_code', ''), coalesce(p -> 'solution' ->> 'explanation_md', ''),
          coalesce(p -> 'solution' ->> 'final_answer_md', ''))
  on conflict (question_id) do update
    set solution_code = excluded.solution_code, explanation_md = excluded.explanation_md,
        final_answer_md = case when (p -> 'solution') ? 'final_answer_md' then excluded.final_answer_md
                               else public.question_solutions.final_answer_md end;

  insert into public.question_teacher_notes (question_id, notes_md)
  values (v_id, coalesce(p ->> 'teacher_notes', ''))
  on conflict (question_id) do update set notes_md = excluded.notes_md;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_assignment(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_a         public.assignments;
  v_questions int;
  r           record;
  v_res       jsonb;
  v_blockers  jsonb := '[]'::jsonb;
  v_snap      jsonb := '{}'::jsonb;
begin
  select * into v_a from public.assignments where id = p_assignment_id for update;
  if v_a.id is null or v_a.owner_id <> (select auth.uid()) then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if v_a.status <> 'draft' then
    return jsonb_build_object('ok', false, 'reason', 'not_draft');
  end if;
  select count(*) into v_questions from public.assignment_questions where assignment_id = p_assignment_id;
  if v_questions = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_questions');
  end if;
  if not exists (select 1 from public.assignment_students where assignment_id = p_assignment_id) then
    return jsonb_build_object('ok', false, 'reason', 'no_students');
  end if;
  if exists (select 1 from public.assignment_questions aq join public.questions q on q.id = aq.question_id
             where aq.assignment_id = p_assignment_id and q.status = 'archived') then
    return jsonb_build_object('ok', false, 'reason', 'archived_question');
  end if;

  -- v2: every recipient must study the assignment's language
  if v_a.programming_language is not null and exists (
    select 1 from public.assignment_students r2
    left join public.course_enrollments e on e.course_id = v_a.course_id and e.student_id = r2.student_id
    where r2.assignment_id = p_assignment_id and e.programming_language is distinct from v_a.programming_language
  ) then
    return jsonb_build_object('ok', false, 'reason', 'recipient_language_mismatch');
  end if;

  -- v2: resolve every question in the assignment's language; collect ALL blockers
  for r in
    select aq.id as aq_id, aq.question_id, q.title
    from public.assignment_questions aq join public.questions q on q.id = aq.question_id
    where aq.assignment_id = p_assignment_id
    order by aq.position
  loop
    v_res := private.resolve_question(r.question_id, v_a.programming_language);
    if (v_res ->> 'ok')::boolean then
      v_snap := v_snap || jsonb_build_object(r.aq_id::text, v_res);
    else
      v_blockers := v_blockers || jsonb_build_array(jsonb_build_object(
        'question_id', r.question_id, 'title', r.title,
        'language', v_a.programming_language, 'kind', v_res ->> 'reason'));
    end if;
  end loop;
  if jsonb_array_length(v_blockers) > 0 then
    return jsonb_build_object('ok', false, 'reason', 'variants_missing', 'items', v_blockers);
  end if;

  -- snapshot: what the student sees
  for r in select aq.id as aq_id from public.assignment_questions aq where aq.assignment_id = p_assignment_id
  loop
    v_res := v_snap -> (r.aq_id::text);
    update public.assignment_questions aq set
      title = v_res ->> 'title', body_md = v_res ->> 'body_md', question_type = v_res ->> 'question_type',
      programming_language = v_res ->> 'programming_language', starter_code = v_res ->> 'starter_code',
      hint_count = jsonb_array_length(v_res -> 'hints'),
      has_solution = (btrim(v_res ->> 'solution_code') <> '' or btrim(v_res ->> 'explanation_md') <> ''),
      has_final_answer = (btrim(coalesce(v_res ->> 'final_answer_md', '')) <> ''),
      snapshot_at = now()
    where aq.id = r.aq_id;

    -- secret parts (levels renumbered 1..n in order)
    insert into public.assignment_question_hints (assignment_question_id, level, content_md)
    select r.aq_id, (row_number() over (order by (h ->> 'level')::int))::smallint, h ->> 'content_md'
    from jsonb_array_elements(v_res -> 'hints') h;

    if btrim(v_res ->> 'solution_code') <> '' or btrim(v_res ->> 'explanation_md') <> '' then
      insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md)
      values (r.aq_id, v_res ->> 'solution_code', v_res ->> 'explanation_md');
    end if;

    if btrim(coalesce(v_res ->> 'final_answer_md', '')) <> '' then
      insert into public.assignment_question_answers (assignment_question_id, content_md)
      values (r.aq_id, v_res ->> 'final_answer_md');
    end if;
  end loop;

  update public.assignments set status = 'published', published_at = now(), closed_at = null
  where id = p_assignment_id;
  return jsonb_build_object('ok', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.unpublish_assignment(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_a public.assignments;
begin
  select * into v_a from public.assignments where id = p_assignment_id for update;
  if v_a.id is null or v_a.owner_id <> (select auth.uid()) then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if v_a.status = 'draft' then
    return jsonb_build_object('ok', false, 'reason', 'already_draft');
  end if;
  if exists (select 1 from public.answers an join public.assignment_questions q on q.id = an.assignment_question_id
             where q.assignment_id = p_assignment_id)
     or exists (select 1 from public.assignment_progress g join public.assignment_questions q on q.id = g.assignment_question_id
                where q.assignment_id = p_assignment_id)
     or exists (select 1 from public.question_reveals r join public.assignment_questions q on q.id = r.assignment_question_id
                where q.assignment_id = p_assignment_id) then
    return jsonb_build_object('ok', false, 'reason', 'students_started');
  end if;
  delete from public.assignment_question_hints where assignment_question_id in
    (select id from public.assignment_questions where assignment_id = p_assignment_id);
  delete from public.assignment_question_answers where assignment_question_id in
    (select id from public.assignment_questions where assignment_id = p_assignment_id);
  delete from public.assignment_question_solutions where assignment_question_id in
    (select id from public.assignment_questions where assignment_id = p_assignment_id);
  update public.assignment_questions set title = null, body_md = null, question_type = null,
    programming_language = null, starter_code = null, hint_count = 0, has_solution = false, has_final_answer = false, snapshot_at = null
  where assignment_id = p_assignment_id;
  update public.assignments set status = 'draft', published_at = null, closed_at = null where id = p_assignment_id;
  return jsonb_build_object('ok', true);
end;
$function$;

insert into private.applied_migrations (version, name) values ('20261209000450', 'final_answer_and_progress');
commit;
