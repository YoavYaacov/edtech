# הצעת migration — M6: הגשה רשמית של מטלה (`submitted_at`) · D1 + D12/D27

> **סטטוס: הצעה בלבד. לא הורצה. נדרש אישור מפורש.** מבוסס על קריאת מבנה בלבד (6.12).

## מצב קיים (נקרא)
- הגשה היום היא **ברמת תשובה**: `answers(status, submitted_at)` ו־`answer_submissions(answer_id, attempt_number, content, submitted_at)` שומרת **כל ניסיון בנפרד**. RPC קיימים: `save_answer`, `submit_answer` (יוצר ניסיון חדש, מסמן `submitted`).
- אין מושג של "מטלה הוגשה". `assignment_students(assignment_id, student_id, created_at)` אינו נושא מצב. כרגע במסד: 25 מטלות, 16 נמענים, 26 תשובות (24 הוגשו), 31 ניסיונות.

## מטרה
1. מועד הגשה רשמי למטלה לכל תלמיד (D1).
2. המשך תרגול אחרי ההגשה בלי לדרוס את ההגשה המקורית (D12), ובלי עמודות נוספות (D27).

## מודל D27 (ללא מבנה חדש מעבר ל־`submitted_at`)
- `assignment_students.submitted_at` נקבע **פעם אחת** ואינו משתנה (טריגר). זו ההגשה הרשמית.
- ההגשה המקורית נשמרת ממילא: `answer_submissions` אינה נדרסת, והניסיונות הם היסטוריה.
- "תרגול נוסף אחרי ההגשה" = ניסיונות ב־`answer_submissions` שזמנם **אחרי** `assignment_students.submitted_at`. אין צורך בטבלה נוספת. המורה רואה: מצב רשמי (ניסיונות עד המועד הרשמי) והתקדמות נוספת בנפרד.

## SQL מוצע
```sql
alter table public.assignment_students add column submitted_at timestamptz;

create or replace function private.assignment_students_submitted_once()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at then
    raise exception 'submitted_at is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger assignment_students_submitted_once
  before update of submitted_at on public.assignment_students
  for each row execute function private.assignment_students_submitted_once();

create or replace function public.submit_assignment(p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_total int; v_done int; v_at timestamptz;
begin
  if not exists (select 1 from public.assignment_students s join public.assignments a on a.id = s.assignment_id
                 where s.assignment_id = p_assignment_id and s.student_id = v_uid and a.status = 'published') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.assignments where id = p_assignment_id and closed_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  select count(*) into v_total from public.assignment_questions where assignment_id = p_assignment_id;
  select count(*) into v_done from public.answers an join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and an.status <> 'draft';
  if v_done = 0 then return jsonb_build_object('ok', false, 'reason', 'nothing_submitted'); end if;
  update public.assignment_students set submitted_at = coalesce(submitted_at, now())
   where assignment_id = p_assignment_id and student_id = v_uid returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $$;
revoke all on function public.submit_assignment(uuid) from public, anon;
grant execute on function public.submit_assignment(uuid) to authenticated;

-- (גרסה/שם קובץ לפי המנגנון הקיים) + רישום ב־private.applied_migrations
```
תלמידים אינם מקבלים הרשאת UPDATE על `assignment_students`; הכתיבה רק דרך ה־RPC. (לאמת מול ה־grants החיים.)

## מה לא משתנה
`answers`, `answer_submissions`, `save_answer`, `submit_answer` (ממשיכים לעבוד אחרי הגשה רשמית: זה בדיוק המשך התרגול), RLS קיים, TeacherApp.

## מטלות קיימות
**אין backfill כברירת מחדל**: מטלות קיימות ללא `submitted_at` מוצגות "ללא הגשה רשמית" ולא מנחשים. **אופציה נפרדת לאישור:** הרצת עדכון חד־פעמי שמסמן `submitted_at = max(answers.submitted_at)` לתלמיד שהגיש את כל שאלות המטלה.

## החלטות פתוחות
1. האם הגשה רשמית מותרת עם שאלות שלא נענו (הצעה: כן, עם אישור וספירת החסרות).
2. האם המשך תרגול אחרי **סגירת** מטלה מותר (היום `submit_answer` בודק רק `published`; הצעה: להשאיר).
3. backfill: כן/לא.

## סיכונים
עמודה nullable חדשה: הוספה מהירה ללא נעילה ממושכת. הטריגר רק מונע שינוי של ערך קיים. הקוד הקיים אינו קורא את העמודה, ולכן בטוח לפני מיזוג. Preview ו־Production חולקים DB.

## שחזור
`drop function public.submit_assignment(uuid); drop trigger assignment_students_submitted_once on public.assignment_students; drop function private.assignment_students_submitted_once(); alter table public.assignment_students drop column submitted_at;` (נתוני הרשמיות ייאבדו אם כבר נכתבו; ההגשות עצמן ב־`answer_submissions` לא נפגעות).
