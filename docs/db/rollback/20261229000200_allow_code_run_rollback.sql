-- שחזור M20 (allow_code_run). מסיר את המתג; כל המטלות חוזרות למצב שלפני (בלי כפתור הרצה).
-- הקוד באפליקציה ממשיך לעבוד גם בלי העמודה (חוזר לשאילתה בלעדיה ומסתיר את המתג).
begin;
revoke select (allow_code_run), insert (allow_code_run), update (allow_code_run) on public.assignments from authenticated;
alter table public.assignments drop column allow_code_run;
delete from private.applied_migrations where version = '20261229000200';
commit;
