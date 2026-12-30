-- M20 — מתג "לאפשר לתלמידים להריץ את הקוד" במטלה. גרסה 20261229000200. דרגת סיכון R1 (עמודה חדשה + הרשאות עמודה, בלי שינוי התנהגות).
-- מה זה מאפשר: כפתור הרצה ל־Java ליד שאלות קוד, רק במטלות שהמורה הפעיל בהן את המתג. ההרצה עצמה בדפדפן של התלמיד (CheerpJ), בלי שרת.
-- נתונים קיימים: ללא שינוי. כל מטלה קיימת מקבלת false (כבוי), כך שאף תלמיד לא רואה שינוי עד שהמורה מפעיל.
-- הוספת עמודה עם ברירת מחדל קבועה היא שינוי מטא־דאטה בלבד (PG 11+), בלי כתיבה מחדש של הטבלה.
-- הטריגרים הקיימים על assignments (guard_core, guard_kind_class, check_language) לא נוגעים בעמודה ולכן לא חוסמים אותה.
-- שחזור: docs/db/rollback/20261229000200_allow_code_run_rollback.sql
begin;

alter table public.assignments
  add column allow_code_run boolean not null default false;

comment on column public.assignments.allow_code_run is
  'M20: students may run their Java code answers in the browser (CheerpJ). Off by default; set by the teacher per assignment.';

-- כמו שאר עמודות המודל החדש: הרשאות ברמת עמודה. RLS הקיים קובע מי רואה ומי מעדכן איזו מטלה.
grant select (allow_code_run), insert (allow_code_run), update (allow_code_run) on public.assignments to authenticated;

insert into private.applied_migrations (version, name) values ('20261229000200', 'allow_code_run');
commit;
