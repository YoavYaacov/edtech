# M5א — סוג מטלה, ארבעת הצירים ושיוך לכיתות

**מטרה:** מטלה נושאת תבנית (`kind`) וארבעה צירים נפרדים; ושיוך מטלה לכיתות (לתצוגה בסביבת הכיתה ובסיכום נמענים).
**החלטות שמיושמות:** שלוש תבניות במנגנון אחד; ארבעה צירים; יעדים רק כיתות שלמות ותלמידים פרטיים; חשיפת רמזים/תשובה סופית/פתרון מלא כהגדרות נפרדות של המורה לכל מטלה (החלטה 08.12: סוג המטלה קובע ברירות מחדל בלבד ואינו כופה מדיניות); אין backfill בלתי מבוקר.

## SQL
```sql
-- 1) תבנית וצירים. kind הוא רק ערכת ברירות מחדל; הצירים הם מקור האמת.
alter table public.assignments
  add column kind text not null default 'guided' check (kind in ('submission','guided','free')),
  add column submission_required boolean not null default false,
  add column hints_enabled boolean not null default true,
  add column hints_staged boolean not null default true,
  add column answer_visibility text not null default 'after_question_submit'
    check (answer_visibility in ('never','after_question_submit','after_part_done','after_submission','open')),
  add column solution_visibility text not null default 'after_question_submit'
    check (solution_visibility in ('never','after_question_submit','after_part_done','after_submission','open')),
  add column tracking_level text not null default 'full' check (tracking_level in ('full','progress','light'));
-- הגדרות חשיפה (החלטת 08.12): המורה קובע לכל מטלה (1) האם רמזים מותרים, (2) האם הם נחשפים בהדרגה, (3) אם ומתי תשובה סופית,
-- (4) אם ומתי פתרון מלא. kind רק ממלא ברירות מחדל בטופס; אין אכיפה של מדיניות לפי סוג. הערכים הקיימים = ההתנהגות הנוכחית.
-- ציר "מועד"  הוא due_at הקיים (חובה/אופציונלי/אין נקבע לפי kind בקוד); לא נוספת עמודה.

-- 2) ברירות המחדל שלמעלה הן ההתנהגות הקיימת בדיוק: מטלות קיימות נשארות 'guided',
--    בלי הגשה ברמת מטלה, ופתרון נפתח אחרי הגשת שאלה (כמו היום). לא נוגעים בשורות קיימות.
--    מטלות חדשות ייצרו מהקוד עם ערכי התבנית שבחר המורה.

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

insert into private.applied_migrations (version, name) values ('<גרסה לפי המנגנון>', 'assignment_kind_and_classes');
```

## השפעה
- **התנהגות קיימת לא משתנה:** העמודות החדשות נקראות רק מקוד חדש; הקוד החי מתעלם מהן. אין `select *` על `assignments` בקוד (נבדק 2026-12-07), ולכן עמודות נוספות אינן משנות תוצאות.
- מבחינת המורה: מטלות קיימות יוצגו כ"תרגול מודרך" (שם התבנית בלבד), עד שיבחר אחרת. **נקודה לאישור:** האם מטלות קיימות מוצגות כ"מודרך", או כ"הגשה" עם תוויות? (המלצה: מודרך — זה מה שהן בפועל.)
- TeacherApp: לא נוגע ב־`teacherapp*`.

## סיכונים
`ALTER TABLE ADD COLUMN` עם ברירת מחדל קבועה: מהיר, נעילה קצרה על 25 שורות. טבלה חדשה ריקה.

## שחזור
`alter table assignments drop column kind, drop column submission_required, drop column hints_enabled, drop column hints_staged, drop column answer_visibility, drop column solution_visibility, drop column tracking_level; drop table assignment_classes;` + מחיקת שורת הרישום. אין נתונים קיימים שייפגעו (לפני שהקוד כותב אליהם).

## בדיקות אחרי הרצה (קריאה בלבד)
עמודות וברירות מחדל, `pg_policies`, `count(*)` ב־assignment_classes = 0, 25 המטלות נשארו `guided`, ללא שינוי בתשובות.
