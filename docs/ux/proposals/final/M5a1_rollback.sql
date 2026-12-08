-- חזרה לאחור של M5א-1. לפני שנכתבו נתונים חדשים: ללא אובדן. (אין כתיבה לעמודות החדשות עד M5א-3.)
-- אם M5א-2/3 הוחלו — קודם לבטל אותם (rollback שלהם).
begin;
drop table    public.assignment_classes;
drop trigger  assignments_guard_kind_class on public.assignments;
drop function private.assignments_guard_kind_class();
alter table public.assignments
  drop column kind, drop column response_mode, drop column submission_required, drop column hints_enabled,
  drop column hints_staged, drop column answer_visibility, drop column answer_reveal_at,
  drop column solution_visibility, drop column solution_reveal_at, drop column tracking_level;
delete from private.applied_migrations where version = '20261209000100';
commit;
-- אם כבר נכתבו שורות ב-assignment_classes: קודם  create table private.m5a_backup_classes as select * from public.assignment_classes;  (באישור נפרד)
