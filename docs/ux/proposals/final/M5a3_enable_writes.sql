-- M5א-3 — הפעלה: הענקת כתיבה לעמודות החדשות. **לא לפני** M5א-2 ו־M6ב (אכיפת חשיפה והעזרים). עד אז הממשק החדש מוסתר ואין כתיבה אפשרית.
-- גרסה: 20261209000300 (תיקבע שוב בעת ההגשה).
begin;
grant insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
insert into private.applied_migrations (version, name) values ('20261209000300', 'assignment_new_model_enable');
commit;
-- חזרה: revoke insert (...), update (...) על אותן עמודות מ-authenticated; delete from private.applied_migrations where version='20261209000300';
