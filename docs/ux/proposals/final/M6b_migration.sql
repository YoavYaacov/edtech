-- M6ב — אכיפת הגדרות המטלה בשרת: נעילת כתיבה אחרי הגשה/איחור, רמזים, חשיפת פתרון לפי מדיניות. הרגיש ביותר.
-- דרגת סיכון R2 (משנה פונקציות ומדיניות על נתיבי תלמידים חיים). דורש M5א-1, M5א-2, M6א.
-- עיקרון: מטלות ישנות (kind IS NULL) — ענף מפורש שמשחזר את ההתנהגות החיה במדויק. כל שינוי חל רק על kind IS NOT NULL.
-- (הערה: נעילת הרצה — pg_advisory_xact_lock ב-reveal_hint — חלה גם על מטלות ישנות; היא אינה משנה תוצאה, רק מסדרת חשיפות מקבילות.)
-- עדיין חסר אובייקט נתונים ל"תשובה סופית" נפרדת מהפתרון, ולכן answer_visibility אינה נאכפת כאן (ראו M6b_lock_and_disclosure.md).
-- שחזור: M6b_rollback.sql (מחזיר את הגדרות הפונקציות והמדיניות כפי שהיו).
begin;

-- ---------- פונקציות עזר (קריאה בלבד, SECURITY DEFINER כמו can_work_on_aq/has_reveal) ----------
-- האם התלמיד רשאי כעת לכתוב/להגיש תשובה בשאלה (לפי הגדרות המטלה). מטלה ישנה: ללא הגבלה נוספת.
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

-- מצב חשיפת פתרון *עכשיו*: 'ok' | 'never' | 'not_yet' | 'question_first' | 'submission_first' | 'legacy'
create function private.solution_gate(p_aq_id uuid, p_student uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.kind is null then 'legacy'
      when a.solution_visibility = 'never' then 'never'
      when a.solution_reveal_at is not null and now() < a.solution_reveal_at then 'not_yet'
      when a.solution_visibility = 'open' then 'ok'
      when a.solution_visibility = 'after_submission' then
        case when exists (select 1 from public.assignment_students s where s.assignment_id = a.id and s.student_id = p_student and s.submitted_at is not null)
             then 'ok' else 'submission_first' end
      else -- after_question_done / after_part_done (אין עדיין סעיפים: שאלה = חלק אחד)
        case when exists (select 1 from public.answers an where an.assignment_question_id = q.id and an.student_id = p_student and an.status = 'submitted')
             then 'ok' else 'question_first' end
    end
    from public.assignment_questions q join public.assignments a on a.id = q.assignment_id
    where q.id = p_aq_id), 'never');
$$;

create function private.hints_allowed(p_aq_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.kind is null or a.hints_enabled
                   from public.assignment_questions q join public.assignments a on a.id = q.assignment_id where q.id = p_aq_id), false);
$$;
-- חשיפה שהמורה עשה בעצמו (teacher_reveal_*) נשארת בתוקף גם אם ההגדרות אוסרות: זו החלטת המורה.
create function private.teacher_revealed(p_aq_id uuid, p_kind text, p_level smallint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.question_reveals r
                 where r.assignment_question_id = p_aq_id and r.student_id = (select auth.uid())
                   and r.kind = p_kind and r.level = p_level and r.revealed_by <> r.student_id);
$$;
-- עטיפה לזהות הנוכחית בלבד (למדיניות): אין דרך לשאול על תלמיד אחר
create function private.my_solution_gate(p_aq_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select private.solution_gate(p_aq_id, (select auth.uid()));
$$;
-- פונקציות שמדיניות קוראת להן ישירות דורשות EXECUTE ל-authenticated (כמו has_reveal). שתי פונקציות הליבה (עם פרמטר תלמיד) נשארות סגורות.
revoke all on function private.assignment_open_for_work(uuid, uuid), private.solution_gate(uuid, uuid),
  private.hints_allowed(uuid), private.teacher_revealed(uuid, text, smallint), private.my_solution_gate(uuid) from public, anon, authenticated;
grant execute on function private.hints_allowed(uuid), private.teacher_revealed(uuid, text, smallint), private.my_solution_gate(uuid) to authenticated;

-- ---------- כתיבה: RLS של answers (insert/update משתמשים ב-can_work_on_aq) ----------
create or replace function private.can_work_on_aq(p_aq_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = (select auth.uid())
    where q.id = p_aq_id and a.status = 'published'
      and private.assignment_open_for_work(a.id, s.student_id)
  );
$$;

-- ---------- submit_answer: כמו החי, בתוספת סירוב כשהמטלה סגורה לעבודה ----------
create or replace function public.submit_answer(p_assignment_question_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
$$;

-- ---------- reveal_hint: hints_enabled / hints_staged; סידור חשיפות מקבילות ----------
create or replace function public.reveal_hint(p_assignment_question_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_q public.assignment_questions;
  v_a public.assignments;
  v_next smallint;
begin
  select q.* into v_q from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where q.id = p_assignment_question_id and a.status in ('published', 'closed');
  if v_q.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_a from public.assignments where id = v_q.assignment_id;
  if v_a.kind is not null and not v_a.hints_enabled then return jsonb_build_object('ok', false, 'reason', 'hints_disabled'); end if;
  if v_q.hint_policy <> 'on_request' then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
  -- חשיפות מקבילות של אותו תלמיד באותה שאלה מסודרות (אחרת שתיהן מחשבות אותה רמה והשנייה נופלת על המפתח הראשי)
  perform pg_advisory_xact_lock(hashtextextended(p_assignment_question_id::text || v_uid::text, 0));
  select coalesce(max(level), 0) + 1 into v_next from public.question_reveals
   where assignment_question_id = v_q.id and student_id = v_uid and kind = 'hint';
  if v_next > v_q.hint_count then return jsonb_build_object('ok', false, 'reason', 'no_more_hints'); end if;
  if v_a.kind is not null and not v_a.hints_staged then
    -- חשיפה לא בהדרגה: כל הרמזים הנותרים יחד
    insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
      select v_q.id, v_uid, 'hint', l::smallint, v_uid from generate_series(v_next::int, v_q.hint_count::int) l;
    return jsonb_build_object('ok', true, 'level', v_q.hint_count, 'all', true);
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'hint', v_next, v_uid);
  return jsonb_build_object('ok', true, 'level', v_next);
end;
$$;

-- ---------- reveal_solution: ענף ישן מפורש (ללא שינוי) + ענף חדש לפי solution_visibility ----------
create or replace function public.reveal_solution(p_assignment_question_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_q public.assignment_questions;
  v_gate text;
begin
  select q.* into v_q from public.assignment_questions q
    join public.assignments a on a.id = q.assignment_id
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where q.id = p_assignment_question_id and a.status in ('published', 'closed');
  if v_q.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not v_q.has_solution then return jsonb_build_object('ok', false, 'reason', 'no_solution'); end if;
  v_gate := private.solution_gate(v_q.id, v_uid);
  if v_gate = 'legacy' then
    -- kind IS NULL: בדיוק כפי שהיה
    if v_q.solution_policy <> 'after_submit' then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
    if not exists (select 1 from public.answers where assignment_question_id = v_q.id and student_id = v_uid and status = 'submitted') then
      return jsonb_build_object('ok', false, 'reason', 'submit_first');
    end if;
  elsif v_gate = 'never' then return jsonb_build_object('ok', false, 'reason', 'locked');
  elsif v_gate = 'not_yet' then return jsonb_build_object('ok', false, 'reason', 'not_yet');
  elsif v_gate = 'question_first' then return jsonb_build_object('ok', false, 'reason', 'submit_first');
  elsif v_gate = 'submission_first' then return jsonb_build_object('ok', false, 'reason', 'submit_assignment_first');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'solution', 0, v_uid) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- קריאה: היסטוריית חשיפה אינה הרשאה. ההגדרות הנוכחיות נבדקות גם בקריאה (מטלה ישנה: ללא שינוי) ----------
drop policy "aq_hints: student reads revealed" on public.assignment_question_hints;
create policy "aq_hints: student reads revealed" on public.assignment_question_hints for select to authenticated using (
  private.has_reveal(assignment_question_id, 'hint'::text, level)
  and private.is_recipient(private.aq_assignment(assignment_question_id))
  and (private.hints_allowed(assignment_question_id) or private.teacher_revealed(assignment_question_id, 'hint'::text, level)));
drop policy "aq_solutions: student reads revealed" on public.assignment_question_solutions;
create policy "aq_solutions: student reads revealed" on public.assignment_question_solutions for select to authenticated using (
  private.has_reveal(assignment_question_id, 'solution'::text, 0::smallint)
  and private.is_recipient(private.aq_assignment(assignment_question_id))
  and (private.my_solution_gate(assignment_question_id) in ('ok', 'legacy') or private.teacher_revealed(assignment_question_id, 'solution'::text, 0::smallint)));

insert into private.applied_migrations (version, name) values ('20261209000500', 'enforce_assignment_settings');
commit;
