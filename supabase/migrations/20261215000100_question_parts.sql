-- M8 — שאלות מרובות סעיפים. גרסה 20261215000100. דרגת סיכון R2 (פונקציות חיות + החלפת אילוץ ייחודיות ב-assignment_questions).
-- טרם הורצה. דורשת אישור מפורש נפרד של Yoav וגיבוי מלא ביום ההרצה.
-- שאלות קיימות (993) ומטלות קיימות: ללא שינוי נתונים וללא שינוי התנהגות. שאלה בלי שורות ב-question_parts = שאלה רגילה.
-- רעיון: בבנק, לשאלה יש סעיפים (טבלאות חדשות). בפרסום מטלה, כל סעיף נצלם כשורת-בת ב-assignment_questions (parent_id),
-- ולכן כל המנגנון הקיים (תשובות, רמזים, תשובה סופית, פתרון, חשיפה בשרת, דיווח התקדמות, משוב) עובד לכל סעיף בלי שינוי.
-- שורת האב מחזיקה רק את גוף השאלה המשותף (והתמונות שלו), בלי רמזים או פתרון.
begin;

-- ---------- 1. בנק: סעיפים ----------
create table public.question_parts (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  position    smallint not null check (position between 0 and 25),
  label       text not null default '' check (char_length(label) <= 20),          -- ריק = אות אוטומטית (א, ב, ג…)
  body_md     text not null default '' check (char_length(body_md) <= 100000),
  points      numeric(6,2) check (points is null or (points >= 0 and points <= 1000)),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint question_parts_position_uq unique (question_id, position) deferrable initially deferred
);
create trigger question_parts_set_updated_at before update on public.question_parts
  for each row execute function private.set_updated_at();

create table public.question_part_hints (
  part_id    uuid not null references public.question_parts(id) on delete cascade,
  level      smallint not null check (level between 1 and 3),
  content_md text not null check (char_length(btrim(content_md)) between 1 and 20000),
  primary key (part_id, level)
);

create table public.question_part_solutions (
  part_id         uuid primary key references public.question_parts(id) on delete cascade,
  solution_code   text not null default '' check (char_length(solution_code) <= 100000),
  explanation_md  text not null default '' check (char_length(explanation_md) <= 100000),
  final_answer_md text not null default '' check (char_length(final_answer_md) <= 20000)
);

create table public.question_part_images (
  id          uuid primary key default gen_random_uuid(),
  part_id     uuid not null references public.question_parts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  owner_id    uuid not null,
  path        text not null unique,
  mime_type   text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer check (width is null or width between 1 and 20000),
  height      integer check (height is null or height between 1 and 20000),
  alt_text    text not null default '' check (char_length(alt_text) <= 500),
  position    smallint not null check (position between 0 and 2),
  created_at  timestamptz not null default now(),
  constraint question_part_images_position_uq unique (part_id, position) deferrable initially deferred
);
create index question_part_images_question_idx on public.question_part_images (question_id);

create function private.owns_part(p_part_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.question_parts p join public.questions q on q.id = p.question_id
                 where p.id = p_part_id and q.owner_id = (select auth.uid()));
$$;

-- קריאה: לבעלים בלבד (תלמידים לא קוראים את הבנק; הם רואים רק את הצילום במטלה). כתיבה: רק דרך הפונקציות שבסעיף 5.
alter table public.question_parts enable row level security;
alter table public.question_part_hints enable row level security;
alter table public.question_part_solutions enable row level security;
alter table public.question_part_images enable row level security;
revoke all on public.question_parts, public.question_part_hints, public.question_part_solutions, public.question_part_images from anon, authenticated;
grant select on public.question_parts, public.question_part_hints, public.question_part_solutions, public.question_part_images to authenticated;
create policy "question_parts: owner reads" on public.question_parts for select to authenticated using (private.owns_question(question_id));
create policy "question_part_hints: owner reads" on public.question_part_hints for select to authenticated using (private.owns_part(part_id));
create policy "question_part_solutions: owner reads" on public.question_part_solutions for select to authenticated using (private.owns_part(part_id));
create policy "question_part_images: owner reads" on public.question_part_images for select to authenticated using (owner_id = (select auth.uid()));

-- ---------- 2. מטלה: שורות-בת לסעיפים ----------
alter table public.assignment_questions
  add column parent_id  uuid references public.assignment_questions(id) on delete cascade,
  add column part_id    uuid,          -- מזהה הסעיף בבנק בעת הצילום (בלי FK: הצילום נשמר גם אם הסעיף נמחק מהבנק)
  add column part_label text,
  add column points     numeric(6,2),
  add constraint assignment_questions_part_chk check ((parent_id is null) = (part_id is null));
grant select (parent_id, part_id, part_label, points) on public.assignment_questions to authenticated;
-- שאלה מופיעה פעם אחת במטלה ברמה העליונה; הסעיפים שלה חולקים את question_id ולכן מוחרגים
alter table public.assignment_questions drop constraint assignment_questions_assignment_id_question_id_key;
create unique index assignment_questions_question_uq on public.assignment_questions (assignment_id, question_id) where parent_id is null;
create unique index assignment_questions_part_uq on public.assignment_questions (parent_id, position) where parent_id is not null;

-- ---------- 3. פונקציות קיימות (גוף חי + שינויים מסומנים 'M8') ----------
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
  p           record;
  v_res       jsonb;
  v_blockers  jsonb := '[]'::jsonb;
  v_snap      jsonb := '{}'::jsonb;
  v_has_parts boolean;   -- M8
  v_child     uuid;      -- M8
begin
  select * into v_a from public.assignments where id = p_assignment_id for update;
  if v_a.id is null or v_a.owner_id <> (select auth.uid()) then
    raise exception 'Assignment not found' using errcode = 'P0002';
  end if;
  if v_a.status <> 'draft' then
    return jsonb_build_object('ok', false, 'reason', 'not_draft');
  end if;
  delete from public.assignment_questions where assignment_id = p_assignment_id and parent_id is not null;   -- M8: שאריות (לא אמורות להיות בטיוטה)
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
  for r in select aq.id as aq_id, aq.question_id, aq.position, aq.hint_policy, aq.solution_policy
           from public.assignment_questions aq where aq.assignment_id = p_assignment_id
  loop
    v_res := v_snap -> (r.aq_id::text);
    v_has_parts := exists (select 1 from public.question_parts where question_id = r.question_id);   -- M8
    update public.assignment_questions aq set
      title = v_res ->> 'title', body_md = v_res ->> 'body_md', question_type = v_res ->> 'question_type',
      programming_language = v_res ->> 'programming_language', starter_code = v_res ->> 'starter_code',
      hint_count = case when v_has_parts then 0 else jsonb_array_length(v_res -> 'hints') end,
      has_solution = not v_has_parts and (btrim(v_res ->> 'solution_code') <> '' or btrim(v_res ->> 'explanation_md') <> ''),
      has_final_answer = not v_has_parts and (btrim(coalesce(v_res ->> 'final_answer_md', '')) <> ''),
      snapshot_at = now()
    where aq.id = r.aq_id;

    if not v_has_parts then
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
    else
      -- M8: כל סעיף = שורת-בת עם הצילום והסודות שלו. גוף הסעיף משותף לכל השפות (קוד לסעיף לפי שפה: בשלב מאוחר).
      for p in
        select qp.id, qp.position, qp.label, qp.body_md, qp.points,
               coalesce(s.solution_code, '') as solution_code, coalesce(s.explanation_md, '') as explanation_md,
               coalesce(s.final_answer_md, '') as final_answer_md
        from public.question_parts qp left join public.question_part_solutions s on s.part_id = qp.id
        where qp.question_id = r.question_id
        order by qp.position
      loop
        insert into public.assignment_questions (assignment_id, question_id, position, hint_policy, solution_policy,
          parent_id, part_id, part_label, points, title, body_md, question_type, programming_language, starter_code,
          hint_count, has_solution, has_final_answer, snapshot_at)
        values (p_assignment_id, r.question_id, p.position, r.hint_policy, r.solution_policy,
          r.aq_id, p.id, nullif(btrim(p.label), ''), p.points, v_res ->> 'title', p.body_md, v_res ->> 'question_type',
          v_res ->> 'programming_language', '',
          (select count(*) from public.question_part_hints h where h.part_id = p.id),
          btrim(p.solution_code) <> '' or btrim(p.explanation_md) <> '',
          btrim(p.final_answer_md) <> '', now())
        returning id into v_child;

        insert into public.assignment_question_hints (assignment_question_id, level, content_md)
        select v_child, (row_number() over (order by h.level))::smallint, h.content_md
        from public.question_part_hints h where h.part_id = p.id;

        if btrim(p.solution_code) <> '' or btrim(p.explanation_md) <> '' then
          insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md)
          values (v_child, p.solution_code, p.explanation_md);
        end if;
        if btrim(p.final_answer_md) <> '' then
          insert into public.assignment_question_answers (assignment_question_id, content_md)
          values (v_child, p.final_answer_md);
        end if;

        insert into public.assignment_question_images (assignment_question_id, position, path, mime_type, width, height, alt_text)
        select v_child, (row_number() over (order by i.position) - 1)::smallint, i.path, i.mime_type, i.width, i.height, i.alt_text
        from public.question_part_images i where i.part_id = p.id;
      end loop;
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
  -- M8: שורות הסעיפים נוצרות בפרסום ונמחקות כאן (הסודות והתמונות שלהן נמחקים איתן ב-cascade)
  delete from public.assignment_questions where assignment_id = p_assignment_id and parent_id is not null;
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

  -- M8: סופרים יחידות עבודה: שאלה בלי סעיפים, או כל סעיף. שורת אב של שאלה עם סעיפים אינה נספרת.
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
      when x.vis = 'after_question_done' and q.parent_id is not null then
        -- M8: "אחרי השאלה" בסעיף = כל הסעיפים של אותה שאלה נשלחו
        case when not exists (select 1 from public.assignment_questions sib where sib.parent_id = q.parent_id
                              and not exists (select 1 from public.answers an where an.assignment_question_id = sib.id
                                              and an.student_id = p_student and an.status = 'submitted'))
             then 'ok' else 'question_first' end
      else -- after_part_done, או after_question_done בשאלה בלי סעיפים: השורה הזו
        case when exists (select 1 from public.answers an where an.assignment_question_id = q.id and an.student_id = p_student and an.status = 'submitted')
             then 'ok' else 'question_first' end
    end
    from public.assignment_questions q join public.assignments a on a.id = q.assignment_id
    cross join lateral (select case when p_kind = 'answer' then a.answer_visibility else a.solution_visibility end as vis,
                               case when p_kind = 'answer' then a.answer_reveal_at else a.solution_reveal_at end as rat) x
    where q.id = p_aq_id), 'never');
$function$;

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
  from public.assignment_questions aq where aq.assignment_id = p_source_id and aq.parent_id is null order by aq.position;   -- M8: בלי שורות סעיפים

  return jsonb_build_object('ok', true, 'assignment_id', v_new);
end;
$function$;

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
    where aq.assignment_id = p_source_id and aq.parent_id is null   -- M8
  ) x
  where x.kind is not null;
$function$;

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
  where aq.assignment_id = p_assignment_id and aq.parent_id is null;   -- M8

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
$function$;

CREATE OR REPLACE FUNCTION private.question_image_deletable(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (storage.foldername(p_name))[1] = (select auth.uid())::text
     and not exists (select 1 from public.question_images where path = p_name)
     and not exists (select 1 from public.question_part_images where path = p_name)   -- M8
     and not exists (select 1 from public.assignment_question_images where path = p_name);
$function$;

-- ---------- 4. שמירת הסעיפים של שאלה (מחליפה את כל הרשימה; מזהי סעיפים קיימים נשמרים) ----------
-- p_parts: [{id?, label?, body_md, points?, hints:[{level, content_md}], solution:{solution_code, explanation_md, final_answer_md}}]
-- מערך ריק = השאלה חוזרת להיות שאלה רגילה. מחזיר את המזהים לפי הסדר ואת קבצי התמונות של סעיפים שנמחקו.
create function public.save_question_parts(p_question_id uuid, p_parts jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_el jsonb; v_i int := 0; v_id uuid; v_ids uuid[] := '{}'; v_hint jsonb; v_levels smallint[];
  v_removed jsonb;
begin
  if not exists (select 1 from public.questions where id = p_question_id and owner_id = v_uid) then
    raise exception 'Question not found' using errcode = 'P0002';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_input'); end if;
  if jsonb_array_length(p_parts) > 26 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  perform 1 from public.questions where id = p_question_id for update;   -- שמירה אחת בכל פעם לאותה שאלה

  -- מזהה שנשלח חייב להיות סעיף של השאלה הזו
  if exists (select 1 from jsonb_array_elements(p_parts) e
             where nullif(e ->> 'id', '') is not null
               and not exists (select 1 from public.question_parts qp where qp.id = (e ->> 'id')::uuid and qp.question_id = p_question_id)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_part');
  end if;

  -- סעיפים שהוסרו: קודם אוספים את קבצי התמונות שלהם
  select coalesce(jsonb_agg(jsonb_build_object('path', i.path)), '[]'::jsonb) into v_removed
  from public.question_part_images i join public.question_parts qp on qp.id = i.part_id
  where qp.question_id = p_question_id
    and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null);
  delete from public.question_parts qp where qp.question_id = p_question_id
    and qp.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_parts) e where nullif(e ->> 'id', '') is not null);

  for v_el in select * from jsonb_array_elements(p_parts) loop
    v_id := nullif(v_el ->> 'id', '')::uuid;
    if v_id is null then
      insert into public.question_parts (question_id, position, label, body_md, points)
      values (p_question_id, v_i, left(btrim(coalesce(v_el ->> 'label', '')), 20), coalesce(v_el ->> 'body_md', ''),
              nullif(v_el ->> 'points', '')::numeric)
      returning id into v_id;
    else
      update public.question_parts set position = v_i, label = left(btrim(coalesce(v_el ->> 'label', '')), 20),
        body_md = coalesce(v_el ->> 'body_md', ''), points = nullif(v_el ->> 'points', '')::numeric
      where id = v_id;
    end if;
    v_ids := v_ids || v_id;

    v_levels := '{}';
    for v_hint in select * from jsonb_array_elements(coalesce(v_el -> 'hints', '[]'::jsonb)) loop
      if btrim(coalesce(v_hint ->> 'content_md', '')) <> '' then
        insert into public.question_part_hints (part_id, level, content_md)
        values (v_id, (v_hint ->> 'level')::smallint, v_hint ->> 'content_md')
        on conflict (part_id, level) do update set content_md = excluded.content_md;
        v_levels := v_levels || (v_hint ->> 'level')::smallint;
      end if;
    end loop;
    delete from public.question_part_hints where part_id = v_id and not (level = any (v_levels));

    insert into public.question_part_solutions (part_id, solution_code, explanation_md, final_answer_md)
    values (v_id, coalesce(v_el -> 'solution' ->> 'solution_code', ''), coalesce(v_el -> 'solution' ->> 'explanation_md', ''),
            coalesce(v_el -> 'solution' ->> 'final_answer_md', ''))
    on conflict (part_id) do update set solution_code = excluded.solution_code,
      explanation_md = excluded.explanation_md, final_answer_md = excluded.final_answer_md;
    v_i := v_i + 1;
  end loop;

  update public.questions set updated_at = now() where id = p_question_id;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids),
    'removed_images', (select coalesce(jsonb_agg(jsonb_build_object('path', x ->> 'path',
        'deletable', not exists (select 1 from public.assignment_question_images a where a.path = x ->> 'path')
                     and not exists (select 1 from public.question_images b where b.path = x ->> 'path'))), '[]'::jsonb)
      from jsonb_array_elements(v_removed) x));
end;
$$;

-- ---------- 5. תמונות לסעיף (אותו דלי ואותו מבנה נתיב כמו תמונות השאלה: <מורה>/<שאלה>/<קובץ>) ----------
create function public.add_part_image(p_part_id uuid, p_path text, p_alt text default '', p_width integer default null, p_height integer default null, p_position smallint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_q uuid; v_obj storage.objects; v_pos smallint; v_id uuid; v_mime text; v_size bigint;
begin
  select qp.question_id into v_q from public.question_parts qp join public.questions q on q.id = qp.question_id
  where qp.id = p_part_id and q.owner_id = v_uid;
  if v_q is null then raise exception 'Part not found' using errcode = 'P0002'; end if;
  if p_path is null or p_path not like v_uid::text || '/' || v_q::text || '/%' then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  select * into v_obj from storage.objects where bucket_id = 'question-images' and name = p_path;
  if v_obj.name is null then return jsonb_build_object('ok', false, 'reason', 'not_uploaded'); end if;
  v_mime := v_obj.metadata ->> 'mimetype';
  v_size := (v_obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_mime not in ('image/png', 'image/jpeg', 'image/webp') or v_size is null or v_size not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'reason', 'bad_file');
  end if;
  perform 1 from public.question_parts where id = p_part_id for update;
  select coalesce(max(position) + 1, 0) into v_pos from public.question_part_images where part_id = p_part_id;
  if v_pos > 2 then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  if p_position is not null and p_position between 0 and v_pos - 1 then
    update public.question_part_images set position = position + 1 where part_id = p_part_id and position >= p_position;
    v_pos := p_position;
  end if;
  insert into public.question_part_images (part_id, question_id, owner_id, path, mime_type, size_bytes, width, height, alt_text, position)
  values (p_part_id, v_q, v_uid, p_path, v_mime, v_size, p_width, p_height, left(coalesce(p_alt, ''), 500), v_pos)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'position', v_pos);
end;
$$;

create function public.update_part_image(p_id uuid, p_alt text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.question_part_images set alt_text = left(coalesce(p_alt, ''), 500)
  where id = p_id and owner_id = (select auth.uid());
  if not found then raise exception 'Image not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create function public.remove_part_image(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_img public.question_part_images;
begin
  delete from public.question_part_images where id = p_id and owner_id = (select auth.uid()) returning * into v_img;
  if v_img.id is null then raise exception 'Image not found' using errcode = 'P0002'; end if;
  update public.question_part_images set position = position - 1 where part_id = v_img.part_id and position > v_img.position;
  return jsonb_build_object('ok', true, 'path', v_img.path,
    'deletable', not exists (select 1 from public.assignment_question_images where path = v_img.path)
             and not exists (select 1 from public.question_images where path = v_img.path));
end;
$$;

revoke execute on function public.save_question_parts(uuid, jsonb), public.add_part_image(uuid, text, text, integer, integer, smallint),
  public.update_part_image(uuid, text), public.remove_part_image(uuid) from public, anon;
grant execute on function public.save_question_parts(uuid, jsonb), public.add_part_image(uuid, text, text, integer, integer, smallint),
  public.update_part_image(uuid, text), public.remove_part_image(uuid) to authenticated;
revoke execute on function private.owns_part(uuid) from public, anon;
grant execute on function private.owns_part(uuid) to authenticated;

insert into private.applied_migrations (version, name) values ('20261215000100', 'question_parts');
commit;
