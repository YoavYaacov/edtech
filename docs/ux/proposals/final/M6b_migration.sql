-- M6ב — אכיפת הגדרות המטלה בשרת: נעילת כתיבה אחרי הגשה/איחור, רמזים, חשיפת פתרון לפי מדיניות. הרגיש ביותר.
-- דרגת סיכון R2 (משנה פונקציות ומדיניות על נתיבי תלמידים חיים). דורש M5א-1, M5א-2, M6א ו-M13 (תשובה סופית, התקדמות, assignment_open_for_work).
-- עיקרון: מטלות ישנות (kind IS NULL) — ענף מפורש שמשחזר את ההתנהגות החיה במדויק. כל שינוי חל רק על kind IS NOT NULL.
-- (הערה: נעילת הרצה — pg_advisory_xact_lock ב-reveal_hint — חלה גם על מטלות ישנות; היא אינה משנה תוצאה, רק מסדרת חשיפות מקבילות.)
-- שלושת העזרים (רמזים / תשובה סופית / פתרון מלא) נאכפים בנפרד; answer_visibility נאכפת דרך reveal_answer ומדיניות הקריאה (M13 מספק את הנתונים).
-- שחזור: M6b_rollback.sql (מחזיר את הגדרות הפונקציות והמדיניות כפי שהיו).
begin;

-- ---------- פונקציות עזר (קריאה בלבד, SECURITY DEFINER כמו can_work_on_aq/has_reveal) ----------
-- (private.assignment_open_for_work נוצרה ב-M13)

-- מצב חשיפה של עזר (kind='answer' | 'solution') *עכשיו*:
-- 'ok' | 'never' | 'not_yet' | 'question_first' | 'submission_first' | 'solved_first' | 'legacy'
create function private.reveal_gate(p_aq_id uuid, p_student uuid, p_kind text) returns text
language sql stable security definer set search_path = '' as $$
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
create function private.my_reveal_gate(p_aq_id uuid, p_kind text) returns text
language sql stable security definer set search_path = '' as $$
  select private.reveal_gate(p_aq_id, (select auth.uid()), p_kind);
$$;
-- פונקציות שמדיניות קוראת להן ישירות דורשות EXECUTE ל-authenticated (כמו has_reveal). שתי פונקציות הליבה (עם פרמטר תלמיד) נשארות סגורות.
revoke all on function private.reveal_gate(uuid, uuid, text),
  private.hints_allowed(uuid), private.teacher_revealed(uuid, text, smallint), private.my_reveal_gate(uuid, text) from public, anon, authenticated;
grant execute on function private.hints_allowed(uuid), private.teacher_revealed(uuid, text, smallint), private.my_reveal_gate(uuid, text) to authenticated;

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
  v_gate := private.reveal_gate(v_q.id, v_uid, 'solution');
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
  elsif v_gate = 'solved_first' then return jsonb_build_object('ok', false, 'reason', 'report_solved_first');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'solution', 0, v_uid) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- reveal_answer: התשובה הסופית — עזר עצמאי; אותו שער כמו הפתרון אבל לפי answer_visibility ----------
create function public.reveal_answer(p_assignment_question_id uuid) returns jsonb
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
  if not v_q.has_final_answer then return jsonb_build_object('ok', false, 'reason', 'no_answer'); end if;
  v_gate := private.reveal_gate(v_q.id, v_uid, 'answer');
  if v_gate = 'legacy' then return jsonb_build_object('ok', false, 'reason', 'locked');
  elsif v_gate = 'never' then return jsonb_build_object('ok', false, 'reason', 'locked');
  elsif v_gate = 'not_yet' then return jsonb_build_object('ok', false, 'reason', 'not_yet');
  elsif v_gate = 'question_first' then return jsonb_build_object('ok', false, 'reason', 'submit_first');
  elsif v_gate = 'submission_first' then return jsonb_build_object('ok', false, 'reason', 'submit_assignment_first');
  elsif v_gate = 'solved_first' then return jsonb_build_object('ok', false, 'reason', 'report_solved_first');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, v_uid, 'answer', 0, v_uid) on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.reveal_answer(uuid) from public, anon;
grant execute on function public.reveal_answer(uuid) to authenticated;

-- חשיפה יזומה של המורה לתשובה סופית (כמו teacher_reveal_solution): החלטת המורה, בתוקף גם מעבר לשער
create function public.teacher_reveal_answer(p_assignment_question_id uuid, p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_q public.assignment_questions;
  v_status text;
  v_inserted int;
begin
  select q.* into v_q from public.assignment_questions q
  where q.id = p_assignment_question_id and q.assignment_id in (select id from public.assignments where owner_id = v_uid);
  if v_q.id is null then raise exception 'Assignment question not found' using errcode = 'P0002'; end if;
  select status into v_status from public.assignments where id = v_q.assignment_id;
  if v_status = 'draft' then return jsonb_build_object('ok', false, 'reason', 'not_published'); end if;
  if not v_q.has_final_answer then return jsonb_build_object('ok', false, 'reason', 'no_answer'); end if;
  if not exists (select 1 from public.assignment_students where assignment_id = v_q.assignment_id and student_id = p_student_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_recipient');
  end if;
  insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by)
  values (v_q.id, p_student_id, 'answer', 0, v_uid) on conflict do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object('ok', true, 'already', v_inserted = 0);
end;
$$;
revoke all on function public.teacher_reveal_answer(uuid, uuid) from public, anon;
grant execute on function public.teacher_reveal_answer(uuid, uuid) to authenticated;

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
  and (private.my_reveal_gate(assignment_question_id, 'solution') in ('ok', 'legacy') or private.teacher_revealed(assignment_question_id, 'solution'::text, 0::smallint)));
create policy "aq_answers: student reads revealed" on public.assignment_question_answers for select to authenticated using (
  private.has_reveal(assignment_question_id, 'answer'::text, 0::smallint)
  and private.is_recipient(private.aq_assignment(assignment_question_id))
  and (private.my_reveal_gate(assignment_question_id, 'answer') = 'ok' or private.teacher_revealed(assignment_question_id, 'answer'::text, 0::smallint)));

insert into private.applied_migrations (version, name) values ('20261209000500', 'enforce_assignment_settings');
commit;
