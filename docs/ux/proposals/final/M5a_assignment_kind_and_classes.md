# M5א — סוג מטלה, עזרי פתרון עצמאיים ושיוך לכיתות

**סטטוס:** הצעה לאישור. **לא הורצה.** מתעדכנת לפי החלטות 08.12: סוג מטלה קובע ברירות מחדל בלבד; לכל מטלה הגדרות עצמאיות לרמזים, חשיפה מדורגת, תשובה סופית ופתרון מלא; מטלות קיימות **אינן מסווגות אוטומטית**.

## 1. מטרה
1. לאפשר למורה להגדיר לכל מטלה: סוג (תבנית), הגשה, עזרי פתרון (רמזים, חשיפה מדורגת, תשובה סופית, פתרון מלא), ורמת מעקב.
2. לשייך מטלה לכיתות (לתצוגה בסביבת הכיתה ולסיכום נמענים).
3. **בלי לשנות שום התנהגות קיימת**: ההרצה בלבד מוסיפה עמודות וטבלה; שום קוד חי לא קורא אותן.

## 2. מבנה הנתונים הקיים (נבדק בקריאה בלבד, 2026-12-08)
- `assignments`: `id, owner_id, course_id, title, instructions_md, status (draft|published|closed), due_at, published_at, closed_at, created_at, updated_at, programming_language`. **26 שורות** (20 פורסמו, 4 טיוטה, 2 סגורות).
- `assignment_questions`: שאלה מוקפאת לכל מטלה (snapshot בפרסום), עם `hint_policy` (`on_request|locked`) ו־`solution_policy` (`after_submit|locked`). **בכל 55 השורות הערכים זהים**: `on_request` / `after_submit`.
- אכיפה חיה בפונקציות: `reveal_hint` (רמז אחרי רמז, עד 3, רק אם `hint_policy='on_request'`), `reveal_solution` (רק אחרי הגשת התשובה לשאלה וב־`solution_policy='after_submit'`), `submit_answer` (הגשה **לשאלה**, לא למטלה; לא בודק מועד), `publish_assignment`.
- **הרשאות ברמת עמודה:** ל־`authenticated` יש `UPDATE/INSERT` רק על `title, instructions_md, due_at, programming_language` (+`course_id, owner_id` ב־INSERT); `SELECT` על כל העמודות הקיימות. **עמודה חדשה לא תהיה כתיבה/קריאה למורה בלי `GRANT` מפורש** (כלול בהצעה).
- RLS על `assignments`: `owner reads/updates/deletes drafts/teacher creates in own course`, `recipient reads visible`. טריגרים: `assignments_check_language`, `assignments_set_updated_at` בלבד.
- `classes (id, owner_id, course_id, title, …)`, 2 שורות; `class_students` 1 שורה; 8 הרשמות לקורסים, 7 מהן בלי כיתה (תלמידים פרטיים).

## 3. השינויים המוצעים
**א. עמודות חדשות ב־`assignments`** (כולן ברירת מחדל = ההתנהגות הקיימת; `kind` **בלי** ברירת מחדל):

| עמודה | ערכים | ברירת מחדל | משמעות |
|---|---|---|---|
| `kind` | `submission`/`guided`/`free` או NULL | **NULL = "לא סווגה"** | תבנית להצעת ברירות מחדל בטופס בלבד. אינה נאכפת |
| `submission_required` | boolean | `false` | האם נדרשת הגשה ברמת מטלה (טרם קיים) |
| `hints_enabled` | boolean | `true` | רמזים מותרים |
| `hints_staged` | boolean | `true` | חשיפה מדורגת (כמו היום) או כל הרמזים יחד |
| `answer_visibility` | `locked`/`after_question_submit`/`after_part_done`/`after_submission`/`open` | `locked` | תשובה סופית (נפרדת מהפתרון; קיימת רק עם סעיפים M8, לכן נעולה עד אז) |
| `solution_visibility` | אותם ערכים | `after_question_submit` | פתרון מלא. שווה בדיוק ל־`after_submit` הקיים |
| `tracking_level` | `full`/`progress`/`light` | `full` | עומק המעקב שהמורה רואה |

מועד ההגשה נשאר `due_at` הקיים (אינו נאכף כיום, כך נשאר).

**ב. טבלה חדשה `assignment_classes`** (מטלה ↔ כיתות). ריקה. נכתבת רק ב־M5ב.

**ג. הענקות עמודה** (חובה, ראו סעיף 2).

**ד. לא משתנה:** `assignment_questions.hint_policy/solution_policy` והפונקציות החיות. ב־M6ב האכיפה תקרא את הגדרות המטלה, עם אותן תוצאות למטלות קיימות (ברירות המחדל שקולות לערכים בשורות).

## 4. SQL מלא
```sql
-- 1) הגדרות מטלה
alter table public.assignments
  add column kind text check (kind in ('submission','guided','free')),
  add column submission_required boolean not null default false,
  add column hints_enabled boolean not null default true,
  add column hints_staged boolean not null default true,
  add column answer_visibility text not null default 'locked'
    check (answer_visibility in ('locked','after_question_submit','after_part_done','after_submission','open')),
  add column solution_visibility text not null default 'after_question_submit'
    check (solution_visibility in ('locked','after_question_submit','after_part_done','after_submission','open')),
  add column tracking_level text not null default 'full' check (tracking_level in ('full','progress','light'));

-- 2) הרשאות ברמת עמודה (אותו מודל כמו title/due_at: המורה כותב, כולם רואים לפי ה־RLS הקיים)
grant select (kind, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level)
  on public.assignments to authenticated;
grant insert (kind, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level)
  on public.assignments to authenticated;
grant update (kind, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level)
  on public.assignments to authenticated;

-- 3) שיוך לכיתות
create table public.assignment_classes (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, class_id)
);
create index assignment_classes_class_idx on public.assignment_classes (class_id);
alter table public.assignment_classes enable row level security;
create policy "assignment_classes: owner reads" on public.assignment_classes
  for select to authenticated using (private.owns_assignment(assignment_id));
create policy "assignment_classes: owner links own class of same course" on public.assignment_classes
  for insert to authenticated with check (
    private.owns_assignment(assignment_id)
    and exists (select 1 from public.classes c join public.assignments a on a.id = assignment_id
                where c.id = class_id and c.course_id = a.course_id and c.owner_id = (select auth.uid())));
create policy "assignment_classes: owner unlinks" on public.assignment_classes
  for delete to authenticated using (private.owns_assignment(assignment_id));
grant select, insert, delete on public.assignment_classes to authenticated;

-- 4) רישום במנגנון הקיים
insert into private.applied_migrations (version, name) values ('<גרסה בפורמט 14 ספרות>', 'assignment_kind_and_classes');
```
קובץ: `supabase/migrations/<גרסה>_assignment_kind_and_classes.sql`.

## 5. הרשאות ו־RLS
- קריאה/כתיבה של העמודות החדשות כפופה ל־RLS הקיים (`owner updates`: `owner_id = auth.uid()`; `recipient reads visible`). תלמיד נמען יכול לקרוא את ההגדרות (נדרש כדי להציג אילו עזרים זמינים) אך לא לכתוב.
- הטבלה החדשה: המורה בעל המטלה בלבד; כיתה רק מאותו קורס ושל אותו מורה. אין גישת `anon`.
- הערה: המורה יוכל לעדכן הגדרות גם במטלה שפורסמה. ב־M6ב תוגדר הכלל ("רק הקלה, לא החמרה אחרי שהחלה עבודה") ותיאכף בשרת. עד אז אין קוד שקורא את ההגדרות.

## 6. השפעה על נתונים והתנהגות קיימת
- 26 המטלות הקיימות: כל עמודה מקבלת את ברירת המחדל (הוספת עמודה עם ברירת מחדל קבועה = שינוי מטא־נתונים, ללא שכתוב שורות). `kind` = NULL.
- פעילות (20), שהסתיימו/סגורות (2), טיוטות (4), 26 תשובות ו־31 הגשות: **לא משתנות**. הפונקציות החיות לא נקראות מחדש ולא משתנות.
- בקוד: מטלה עם `kind` NULL תוצג כ"ללא סיווג — פועלת כרגיל". אין סיווג אוטומטי.
- אין `select *` על `assignments` בקוד הלקוח (נבדק 07.12), ולכן עמודות נוספות לא משנות תוצאות.

## 7. תאימות ל־TeacherApp
בדיקת תלות (קריאה בלבד): אין views הנשענים על `assignments`; הפונקציות הרלוונטיות הן פונקציות הבנתי (`reveal_*`, `submit_answer`, `release_feedback`, ...). לא נגעים בסכמות `teacherapp*`. הרצת ADD COLUMN לא משנה פונקציות קיימות.

## 8. בדיקות נדרשות (אחרי ההרצה, קריאה בלבד, ללא כתיבת נתוני אמת)
1. `information_schema.columns` ל־7 העמודות וערכי ברירת המחדל; `kind` NULL ב־26 השורות.
2. `column_privileges` ל־authenticated כולל הענקות חדשות; `pg_policies` ל־`assignment_classes` (3 מדיניות).
3. `count(*)` של `assignments`, `assignment_questions`, `answers`, `answer_submissions` ללא שינוי (26 / 55 / 26 / 31).
4. `select * from public.assignment_classes` = 0 שורות.
5. אין שינוי בהגדרת `reveal_hint`, `reveal_solution`, `submit_answer` (השוואת `pg_get_functiondef`).
6. בדיקת ממשק בגרסת הייצור (כניסה כמורה: דף מטלות נטען כרגיל). בדיקות כתיבה רק עם נתוני דמה ובאישור.

## 9. סיכונים ותוכנית חזרה
- **סיכון:** נמוך. נעילה קצרה ב־ALTER על 26 שורות. טעות אפשרית: שכחת הענקות (מורה לא יוכל לכתוב לעמודה) — מכוסה בהצעה ובבדיקה 2.
- **חזרה לאחור (בטוחה כל עוד הקוד לא כתב לעמודות):**
```sql
drop table public.assignment_classes;
alter table public.assignments drop column kind, drop column submission_required, drop column hints_enabled,
  drop column hints_staged, drop column answer_visibility, drop column solution_visibility, drop column tracking_level;
delete from private.applied_migrations where name = 'assignment_kind_and_classes';
```
(`drop` מוחק גם נתונים שיכתבו בעמודות לאחר שהקוד החדש ימוזג; לכן חזרה לאחר מימוש = החלטה נפרדת.)

## 10. פתוחים להחלטתך
1. **מי רשאי לשנות הגדרות אחרי שפורסמה מטלה?** המלצה: ב־M6ב, הקלה בלבד.
2. `answer_visibility` נעול כברירת מחדל עד M8: מאושר?
3. האם `tracking_level` נחוץ כבר עכשיו או נדחה למעקב (M9)? המלצה: להשאיר (זול, חסר סיכון).
