-- א) לפני שנכתבו נתונים חדשים (אין מטלה עם kind ואין שורה ב־assignment_classes) — אין אובדן נתונים:
begin;
drop trigger  answers_lock_assignment          on public.answers;
drop trigger  question_reveals_lock_assignment on public.question_reveals;
drop trigger  assignments_guard_core           on public.assignments;
drop function private.lock_assignment_for_activity();
drop function private.assignments_guard_core();
drop function private.assignment_has_activity(uuid);
drop table    public.assignment_classes;
alter table public.assignments
  drop column kind, drop column response_mode, drop column submission_required, drop column hints_enabled,
  drop column hints_staged, drop column answer_visibility, drop column answer_reveal_at,
  drop column solution_visibility, drop column solution_reveal_at, drop column tracking_level;
delete from private.applied_migrations where version = '20261209000100';
commit;

-- ב) אחרי שנכתבו נתונים: קודם לבדוק מה נכתב, ובאישור נפרד — גיבוי ואז הסרה:
-- select count(*) from public.assignments where kind is not null;  select count(*) from public.assignment_classes;
create table private.m5a_backup_axes as
  select id, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at,
         solution_visibility, solution_reveal_at, tracking_level from public.assignments where kind is not null;
create table private.m5a_backup_classes as select * from public.assignment_classes;
-- ואז הבלוק (א) כולו. החלופה הבטוחה: להשאיר את הסכמה (תוספתית, אינה משפיעה על הקוד הישן) ולהחזיר רק את הקוד.
