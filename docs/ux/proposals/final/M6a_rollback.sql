-- rollback של M6א (לא נבדק חי; נבדק מקומית). הורדת העמודה מוחקת את נתוני ההגשה שנצברו — לא להריץ אחרי שימוש אמיתי בלי גיבוי.
begin;
drop function if exists public.submit_assignment(uuid, boolean);
drop trigger if exists assignment_students_submitted_once on public.assignment_students;
drop function if exists private.assignment_students_submitted_once();
alter table public.assignment_students drop column if exists submitted_at;
alter table public.assignments drop column if exists allow_late_submission;
delete from private.applied_migrations where version = '20261209000400';
commit;
