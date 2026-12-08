# הצעת migration — M6 (מעודכן 6.12): הגשת מטלה, הגשה חלקית ונעילה אחרי הגשה

> **עדכון 6.12 (20:11):** ההחלטות החדשות גוברות על הנוסח שלהלן; ראו `../planning/ROUND3_DECISIONS_AND_PLAN.md`. **בוטלה 'החזרה לתיקון'.** איחור מותר כברירת מחדל (`allow_late_submission` ברירת מחדל true, המורה יכול לכבות), אין פתיחה מחדש, אין backfill; ההגשה חלה על תבנית ההגשה בלבד.


> **סטטוס: הצעה בלבד. לא הורצה. נדרש אישור מפורש.** מחליף את הנוסח הקודם. D12 (המשך תרגול) **בוטלה**; ראו `UX_DECISIONS` §1.16.

## החלטות שמיושמות
- הגשת מטלה היא פעולה אחת, **חלקית מותרת עם אזהרה** לפני אישור.
- **אחרי הגשה אין שינוי תשובות ואין המשך תרגול**; הנתונים נשמרים והתלמיד צופה במטלה ובפתרונות.
- **אחרי הגשה נפתחים כל הפתרונות והתשובות של המטלה** (ולא קודם; שינוי מהמצב הקיים שבו פתרון נפתח אחרי הגשת שאלה).
- המורה קובע לכל מטלה אם אפשר להגיש אחרי המועד.
- **אין backfill** של הגשות קיימות: אין הוכחה שהנתונים הקיימים משקפים הגשה רשמית; כל backfill יוצג בנפרד וידרוש אישור מפורש.

## מצב קיים (נקרא)
`answers(status draft|submitted, submitted_at)` ו־`answer_submissions` (היסטוריית ניסיונות) ברמת שאלה; `submit_answer` מגיש תשובה בודדת; `reveal_solution` מתנה פתרון ב**הגשת אותה שאלה**; פתרונות מוגנים ב־RLS (`has_reveal`). אין מצב ברמת מטלה. כיום: 25 מטלות, 16 נמענים, 26 תשובות (24 הוגשו).

## SQL מוצע
```sql
alter table public.assignment_students add column submitted_at timestamptz;
alter table public.assignments add column allow_late_submission boolean not null default false;

-- submitted_at is set once
create or replace function private.assignment_students_submitted_once() returns trigger language plpgsql set search_path = '' as $$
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
  select a.* into v_a from public.assignments a join public.assignment_students s on s.assignment_id = a.id and s.student_id = v_uid
   where a.id = p_assignment_id and a.status = 'published';
  if v_a.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.assignment_students where assignment_id = p_assignment_id and student_id = v_uid and submitted_at is not null)
    then return jsonb_build_object('ok', false, 'reason', 'already_submitted'); end if;
  if v_a.closed_at is not null or (v_a.due_at is not null and now() > v_a.due_at and not v_a.allow_late_submission)
    then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  select count(*) into v_total from public.assignment_questions where assignment_id = p_assignment_id;
  select count(*) into v_done from public.answers an join public.assignment_questions q on q.id = an.assignment_question_id
   where q.assignment_id = p_assignment_id and an.student_id = v_uid and btrim(coalesce(an.content, '')) <> '';
  if v_done < v_total and not p_confirm_partial
    then return jsonb_build_object('ok', false, 'reason', 'partial_needs_confirm', 'answered', v_done, 'total', v_total); end if;
  update public.assignment_students set submitted_at = now() where assignment_id = p_assignment_id and student_id = v_uid returning submitted_at into v_at;
  return jsonb_build_object('ok', true, 'submitted_at', v_at, 'answered', v_done, 'total', v_total);
end $$;
```
**שינויים בפונקציות חיות (יוצגו כהגדרה מלאה לפני אישור, מבוסס `pg_get_functiondef` חי):**
1. `save_answer` ו־`submit_answer`: דחייה (`reason: 'submitted'`) כש־`assignment_students.submitted_at` קיים. `submit_answer` נשאר כ"שמירה סופית של שאלה" או מבוטל (פתוח, ראו למטה).
2. `reveal_solution`: התנאי `answers.status='submitted'` מוחלף ב־`assignment_students.submitted_at is not null`.
3. מדיניות RLS של `assignment_question_solutions` (ושל התשובות הסופיות כשיתווספו ב־M8): קריאה רק כשההגשה קיימת (הכלל נאכף ב־DB ולא רק בכפתורים).
4. `grant`/`revoke` ל־`submit_assignment` כמו בקבצים הקיימים.

## מה לא משתנה
נתוני `answers` ו־`answer_submissions` הקיימים; TeacherApp.

## החלטות/שאלות פתוחות
1. **"החזרה לתיקון" (`feedback.return_for_revision`)** מאפשרת ניסיון נוסף אחרי שליחה. האם נשארת כחריג יזום של המורה (פותחת שוב את השאלה), או מוסרת? **ללא תשובה M6 לא יחסום אותה אך גם לא יתמוך בה.**
2. האם `submit_answer` ברמת שאלה נשאר (סימון "סיימתי שאלה") או שכל ההגשה נעשית רק ברמת מטלה.
3. ברירת מחדל להגשה באיחור: `false` (מוצע).
4. כשמתווספים סעיפים (M8), ההגשה ממשיכה לפעול ברמת מטלה; הספירה "נענו" תהפוך לספירת סעיפים.

## סיכונים
שינוי של שלוש פונקציות/מדיניות חיות הוא החלק הרגיש: Preview ו־Production חולקים DB, ולכן שינוי בהתנהגות `reveal_solution`/`save_answer` משפיע מיד על התלמידים הנוכחיים (פתרון ייפתח רק אחרי הגשת המטלה כולה). מומלץ לפצל ל־M6א (עמודות, `submit_assignment`) ו־M6ב (נעילה ושינוי חשיפה), כשהקוד החדש מוכן לפני M6ב.

## בדיקות אחרי הרצה (קריאה בלבד, ובנתוני דמה בלבד לכתיבה)
קיום עמודות ופונקציה; `pg_policies`; התנהגות עם משתמשי בדיקה: הגשה חלקית ללא אישור נדחית, איחור לפי הדגל, כתיבה אחרי הגשה נדחית, פתרון נסגר לפני הגשה ונפתח אחריה, מורה אחר ללא גישה.

## שחזור
החזרת הגדרות הפונקציות והמדיניות הקודמות (נשמרות מראש מ־`pg_get_functiondef`); `drop function submit_assignment; drop trigger …; alter table … drop column submitted_at, drop column allow_late_submission`. הנתונים הקיימים לא נפגעים.
