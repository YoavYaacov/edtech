-- ביטול M8 (שאלות מרובות סעיפים). מחזיר את 8 הפונקציות לגוף שלפני (זהה ל-md5 בחי ב-15.12), ומסיר את הטבלאות והעמודות החדשות.
-- אזהרה: מוחק את כל הסעיפים שנשמרו בבנק ואת שורות הסעיפים במטלות שפורסמו (כולל תשובות תלמידים על סעיפים). להריץ רק אם אין עדיין שימוש אמיתי.
begin;
delete from public.assignment_questions where parent_id is not null;
CREATE OR REPLACE FUNCTION public.assignment_language_status(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_a public.assignments;
  v_items jsonb;
  v_recips jsonb;
begin
  select * into v_a from public.assignments where id = p_assignment_id;
  if v_a.id is null or v_a.owner_id <> (select auth.uid()) then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'assignment_question_id', aq.id, 'question_id', aq.question_id, 'title', q.title,
           'status', case when (res ->> 'ok')::boolean then 'ok' else res ->> 'reason' end,
           'source', res ->> 'source') order by aq.position), '[]'::jsonb)
  into v_items
  from public.assignment_questions aq
  join public.questions q on q.id = aq.question_id
  cross join lateral (select private.resolve_question(aq.question_id, v_a.programming_language) as res) x
  where aq.assignment_id = p_assignment_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', r.student_id, 'full_name', p.full_name, 'language', e.programming_language,
           'matches', v_a.programming_language is null or e.programming_language is not distinct from v_a.programming_language)
           order by p.full_name), '[]'::jsonb)
  into v_recips
  from public.assignment_students r
  join public.profiles p on p.id = r.student_id
  left join public.course_enrollments e on e.course_id = v_a.course_id and e.student_id = r.student_id
  where r.assignment_id = p_assignment_id;

  return jsonb_build_object('language', v_a.programming_language, 'status', v_a.status,
                            'items', v_items, 'recipients', v_recips);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.clone_assignment_to_language(p_source_id uuid, p_target_language text, p_title text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_a       public.assignments;
  v_pre     jsonb;
  v_new     uuid;
  v_title   text;
begin
  -- lock the source row so the check and the copy see one consistent state
  select * into v_a from public.assignments where id = p_source_id for share;
  if v_a.id is null or v_a.owner_id <> (select auth.uid()) then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;

  v_pre := public.assignment_clone_preflight(p_source_id, p_target_language);
  if not (v_pre ->> 'ok')::boolean then return v_pre; end if;   -- nothing has been written

  v_title := nullif(btrim(coalesce(p_title, '')), '');
  if v_title is null then v_title := v_a.title; end if;
  v_title := left(v_title, 200);

  insert into public.assignments (owner_id, course_id, title, instructions_md, due_at, status, programming_language)
  values (v_a.owner_id, v_a.course_id, v_title, v_a.instructions_md, v_a.due_at, 'draft', p_target_language)
  returning id into v_new;

  insert into public.assignment_questions (assignment_id, question_id, position, hint_policy, solution_policy)
  select v_new, aq.question_id, aq.position, aq.hint_policy, aq.solution_policy
  from public.assignment_questions aq where aq.assignment_id = p_source_id order by aq.position;

  return jsonb_build_object('ok', true, 'assignment_id', v_new);
end;
$function$
;

CREATE OR REPLACE FUNCTION private.clone_blockers(p_source_id uuid, p_target text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('question_id', x.question_id, 'title', x.title, 'kind', x.kind) order by x.position), '[]'::jsonb)
  from (
    select aq.position, q.id as question_id, q.title,
           case when q.status = 'archived' then 'archived'
                else private.resolve_question(q.id, p_target) ->> 'reason' end as kind
    from public.assignment_questions aq join public.questions q on q.id = aq.question_id
    where aq.assignment_id = p_source_id
  ) x
  where x.kind is not null;
$function$
;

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
$function$
;

CREATE OR REPLACE FUNCTION private.question_image_deletable(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (storage.foldername(p_name))[1] = (select auth.uid())::text
     and not exists (select 1 from public.question_images where path = p_name)
     and not exists (select 1 from public.assignment_question_images where path = p_name);
$function$
;

CREATE OR REPLACE FUNCTION private.reveal_gate(p_aq_id uuid, p_student uuid, p_kind text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select case
      when a.kind is null then 'legacy'
      when x.vis = 'never' then 'never'
      when x.rat is not null and now() < x.rat then 'not_yet'
      when x.vis = 'open' then 'ok'
      when x.vis = 'after_submission' then
        case when exists (select 1 from public.assignment_students s where s.assignment_id = a.id and s.student_id = p_student and s.submitted_at is not null)
             then 'ok' else 'submission_first' end
      when x.vis = 'after_solved' then   -- המצב *הנוכחי* של הדיווח: מעבר מ"פתרתי" ל"מתקשה" סוגר שוב (היסטוריית החשיפה נשמרת)
        case when exists (select 1 from public.assignment_progress g where g.assignment_question_id = q.id and g.student_id = p_student and g.state = 'solved')
             then 'ok' else 'solved_first' end
      else -- after_question_done / after_part_done (אין עדיין סעיפים: שאלה = חלק אחד)
        case when exists (select 1 from public.answers an where an.assignment_question_id = q.id and an.student_id = p_student and an.status = 'submitted')
             then 'ok' else 'question_first' end
    end
    from public.assignment_questions q join public.assignments a on a.id = q.assignment_id
    cross join lateral (select case when p_kind = 'answer' then a.answer_visibility else a.solution_visibility end as vis,
                               case when p_kind = 'answer' then a.answer_reveal_at else a.solution_reveal_at end as rat) x
    where q.id = p_aq_id), 'never');
$function$
;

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

  -- סדר נעילות כמו M5א-2: שורת המטלה קודם (סימון פעילות ראשונה), ואז שורת הנמען. הגשה גם בלי תשובות היא פעילות.
  update public.assignments set first_activity_at = coalesce(first_activity_at, now()) where id = p_assignment_id;
  perform 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid for update;
  if exists (select 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is not null)
  then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;

  select count(*) into v_total from public.assignment_questions where assignment_id = p_assignment_id;
  select count(distinct q.id) into v_done from public.answers an
    join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and btrim(coalesce(an.content, '')) <> '';
  if v_done < v_total and not p_confirm_partial
  then return jsonb_build_object('ok', false, 'reason', 'partial_needs_confirm', 'answered', v_done, 'total', v_total); end if;

  update public.assignment_students set submitted_at = now()
   where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is null returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $function$
;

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
$function$
;

drop function public.save_question_parts(uuid, jsonb);
drop function public.add_part_image(uuid, text, text, integer, integer, smallint);
drop function public.update_part_image(uuid, text);
drop function public.remove_part_image(uuid);
drop index public.assignment_questions_question_uq;
drop index public.assignment_questions_part_uq;
alter table public.assignment_questions add constraint assignment_questions_assignment_id_question_id_key unique (assignment_id, question_id);
alter table public.assignment_questions drop constraint assignment_questions_part_chk,
  drop column points, drop column part_label, drop column part_id, drop column parent_id;
drop table public.question_part_images, public.question_part_solutions, public.question_part_hints, public.question_parts;
drop function private.owns_part(uuid);
delete from private.applied_migrations where version = '20261215000100';
commit;
