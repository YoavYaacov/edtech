> **עדכון 09.12:** ה־SQL המעודכן (עם תיקונים שנמצאו בבדיקות מקומיות) נמצא ב־`M6a_migration.sql`, שחזור ב־`M6a_rollback.sql`, בדיקות ב־`docs/db/tests/m5b_m6a_tests.py`. הבלוק שלהלן היה טיוטה ראשונית. **לא הורץ במסד החי; אין אישור להרצה.**

# M6א — הגשת מטלה (עמודות + `submit_assignment`)

**מטרה:** מצב הגשה ברמת מטלה לתבנית "הגשה" בלבד. **החלטות:** אין "החזרה לתיקון"; הגשה חלקית מותרת באישור; איחור מותר כברירת מחדל והמורה יכול לכבות; `submitted_at` בלתי ניתן לשינוי; **אין backfill**.
**לא משנה שום התנהגות חיה:** עמודות ופונקציה חדשות; הקוד הקיים אינו קורא להן עד שה־PR המתאים יתמזג.

## SQL
```sql
alter table public.assignment_students add column submitted_at timestamptz;
alter table public.assignments add column allow_late_submission boolean not null default true;

create or replace function private.assignment_students_submitted_once() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then
    raise exception 'submitted_at is immutable' using errcode = '42501'; end if;
  return new; end $$;
create trigger assignment_students_submitted_once before update of submitted_at on public.assignment_students
  for each row execute function private.assignment_students_submitted_once();

create or replace function public.submit_assignment(p_assignment_id uuid, p_confirm_partial boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_a public.assignments; v_total int; v_done int; v_at timestamptz;
begin
  select a.* into v_a from public.assignments a
    join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where a.id = p_assignment_id and a.status = 'published';
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_a.kind <> 'submission' then return jsonb_build_object('ok', false, 'reason', 'not_a_submission'); end if;
  if exists (select 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is not null)
    then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;
  if v_a.closed_at is not null or (v_a.due_at is not null and now() > v_a.due_at and not v_a.allow_late_submission)
    then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  select count(*) into v_total from public.assignment_questions where assignment_id = p_assignment_id;
  select count(*) into v_done from public.answers an join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and btrim(coalesce(an.content,'')) <> '';
  if v_done < v_total and not p_confirm_partial
    then return jsonb_build_object('ok', false, 'reason', 'partial_needs_confirm', 'answered', v_done, 'total', v_total); end if;
  update public.assignment_students set submitted_at = now() where assignment_id = p_assignment_id and student_id = v_uid returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $$;
revoke all on function public.submit_assignment(uuid, boolean) from public, anon;
grant execute on function public.submit_assignment(uuid, boolean) to authenticated;
insert into private.applied_migrations (version, name) values ('<גרסה>', 'submit_assignment');
```
(הטריגר מגן גם מפני עדכון ישיר: RLS הקיים של `assignment_students` ייבדק לפני הרצה כדי לוודא שתלמיד לא יכול לעדכן `submitted_at` בעצמו; אם הוא יכול — תתווסף מדיניות/הסרת grant כחלק מההצעה.)

## החלטה לאישור
`allow_late_submission` ברירת מחדל `true` (לפי ההחלטה). הערה: ל־25 המטלות הקיימות העמודה תהיה `true`, אך הן אינן "הגשה" ולכן אינה רלוונטית להן.

## סיכון / שחזור
נמוך: חדש בלבד. שחזור: `drop function submit_assignment; drop trigger …; drop function private.assignment_students_submitted_once; alter table … drop column submitted_at / allow_late_submission`.
