-- חזרה לאחור של M5א-2. כל הפעולות אינן הרסניות לנתוני תלמידים; מאבדים רק את סימון first_activity_at.
-- אם כבר קיימות מטלות חדשות עם פעילות — לשמור קודם:  create table private.m5a_backup_first_activity as select id, first_activity_at from public.assignments where first_activity_at is not null;
begin;
drop trigger  answers_mark_activity          on public.answers;
drop trigger  question_reveals_mark_activity on public.question_reveals;
drop trigger  assignments_guard_core         on public.assignments;
drop function private.mark_first_activity();
drop function private.assignments_guard_core();
alter table public.assignments drop column first_activity_at;
delete from private.applied_migrations where version = '20261209000200';
commit;
