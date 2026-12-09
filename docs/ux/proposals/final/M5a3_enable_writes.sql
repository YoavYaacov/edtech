-- M5א-3 — הפעלה: הענקת כתיבה לעמודות החדשות. **לא לפני** M5א-2 ו־M6ב (אכיפת חשיפה והעזרים). עד אז הממשק החדש מוסתר ואין כתיבה אפשרית.
-- גרסה: 20261209000600. **טיוטה; אין אישור.** (גרסאות 300/400/500 שמורות ל־M5ב/M6א/M6ב.)
begin;

-- שער: לא מופעל בלי שהאכיפה (M6ב) והגשה (M6א) ביומן.
do $g$ begin
  if (select count(*) from private.applied_migrations where version in ('20261209000400', '20261209000500')) < 2 then
    raise exception 'M5a3 requires M6a and M6b to be applied first' using errcode = 'P0001';
  end if;
end $g$;

grant insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant insert (allow_late_submission), update (allow_late_submission) on public.assignments to authenticated;   -- M6א: המורה קובע איחור
insert into private.applied_migrations (version, name) values ('20261209000600', 'assignment_new_model_enable');
commit;
-- חזרה: revoke insert (...), update (...) על אותן עמודות מ-authenticated; delete from private.applied_migrations where version='20261209000600'; (וגם revoke על allow_late_submission)
