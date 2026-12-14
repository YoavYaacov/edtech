-- rollback של M5א-3: מחזיר את הרשאות הכתיבה על העמודות החדשות למצב שלפני (אין כתיבה ל-authenticated). נתונים לא משתנים.
begin;
revoke insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
               answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level, allow_late_submission) on public.assignments from authenticated;
revoke update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
               answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level, allow_late_submission) on public.assignments from authenticated;
delete from private.applied_migrations where version = '20261209000600';
commit;
