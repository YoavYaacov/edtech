# הצעת migration — M5: שיוך מטלה לכיתות (`assignment_classes`)

> **עדכון 6.12 (20:11):** ההחלטות החדשות גוברות על הנוסח שלהלן; ראו `../planning/ROUND3_DECISIONS_AND_PLAN.md`. יעדים: כיתות שלמות ותלמידים פרטיים בלבד (בחירה מרובה, סיכום ללא כפילויות); סוגי מטלה (הגשה/מודרך/חופשי) וארבעת הצירים נוספים; אין נמען בית־ספרי בודד.


> **סטטוס: הצעה בלבד. לא הורצה. נדרש אישור מפורש נפרד.** מבוסס על קריאת מבנה בלבד (בדיקה ב־6.12): `assignments` (course_id, owner_id…), `assignment_students` (assignment_id, student_id), `classes` (course_id, owner_id), `class_students`. RLS קיים משתמש ב־`private.owns_assignment`, `private.teaches`, `private.owns_course`.

## מטרה
מטלה אחת משויכת לכיתה אחת או יותר של אותו קורס, לצד השיוך האישי לתלמידים (D17), כדי להציג בסביבת הכיתה ובבית: מטלות פתוחות, נושא, מועד והתקדמות. ללא יצירת עותקים וללא שינוי ב־`assignment_students`.

## SQL מוצע
```sql
create table public.assignment_classes (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id      uuid not null references public.classes(id)     on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, class_id)
);
create index assignment_classes_class_idx on public.assignment_classes (class_id);

alter table public.assignment_classes enable row level security;

-- the teacher who owns the assignment reads / links / unlinks; the class must belong to the same course and to the same teacher
create policy "assignment_classes: owner reads" on public.assignment_classes
  for select to authenticated using (private.owns_assignment(assignment_id));

create policy "assignment_classes: owner links own class" on public.assignment_classes
  for insert to authenticated with check (
    private.owns_assignment(assignment_id)
    and exists (select 1 from public.classes c join public.assignments a on a.id = assignment_id
                where c.id = class_id and c.course_id = a.course_id and c.owner_id = (select auth.uid()))
  );

create policy "assignment_classes: owner unlinks" on public.assignment_classes
  for delete to authenticated using (private.owns_assignment(assignment_id));

-- students never read this table directly (they keep seeing assignments through assignment_students)
grant select, insert, delete on public.assignment_classes to authenticated;

insert into private.applied_migrations (version, name) values ('20261206000100', 'assignment_classes');
```
(שם הקובץ במאגר: `supabase/migrations/20261206000100_assignment_classes.sql`. התאמת שם/גרסה לפי המנגנון הקיים לפני הרצה.)

## מה לא משתנה
`assignments`, `assignment_students`, תשובות והגשות, RLS קיים, TeacherApp (סכמת `public` בלבד, טבלה חדשה, ללא נגיעה ב־`teacherapp*`).

## מטלות קיימות (D17, ללא הסקה היסטורית)
**אין backfill.** מטלות קיימות נשארות ללא שיוך כיתה עד שהמורה משייך אותן בסביבת הכיתה/המטלה. אין ניחוש לפי רשימת תלמידים נוכחית.

## כל תלמיד חדש בכיתה (D17b)
אין שינוי אוטומטי. הוספת מטלות קיימות לתלמיד חדש היא פעולה יזומה של המורה: הוספת שורה ל־`assignment_students` (RLS קיים מתיר) — ללא טריגרים.

## סיכונים
- טבלה חדשה בלבד; אין נעילה ארוכה. סיכון נמוך להרצה.
- הפרדת "שיוך לכיתה" מ"נמענים בפועל": שיוך לכיתה לבדו אינו נותן לתלמיד גישה; הנמענים נקבעים ב־`assignment_students`. הקוד (M5/M8ב) חייב ליצור את שניהם יחד בצורה אטומית (RPC או שתי פעולות עם טיפול בכשל) — **נקודה לאישור:** הצעתי RPC `assign_to_classes(assignment_id, class_ids[])` נפרד, שיוצג בהצעה משלו.
- Preview ו־Production חולקים DB: הטבלה לא משנה התנהגות של הקוד הקיים, ולכן בטוחה לפני מיזוג.

## בדיקות אחרי הרצה (קריאה בלבד)
`\d public.assignment_classes`; קיום ה־policies (`pg_policies`); `select count(*)` = 0; בדיקת RLS עם משתמש מורה אחר (אין גישה); רישום ב־`private.applied_migrations`.

## שחזור
`drop table public.assignment_classes;` ומחיקת שורת הרישום. אין נתונים קיימים שייפגעו (הטבלה חדשה ולא נקראת מקוד קיים).

## עדכון 6.12 (תואם להחלטות החדשות)
- ללא שינוי בהצעה. **כיתות אישיות (D23)** אינן נכנסות ל־`assignment_classes`: מטלה לתלמיד פרטי נעשית ישירות ב־`assignment_students` (קיים). הפונקציות והתצוגות יסננו `kind='class'` כשהעמודה תתווסף (M12).
- לוח הכיתה "מטלה חדשה אינה מתפרסמת אוטומטית" (D26): השיוך לכיתה אינו יוצר פוסט.
