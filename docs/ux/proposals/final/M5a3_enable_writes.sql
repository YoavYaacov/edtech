-- M5א-3 — הפעלה: הענקת כתיבה לעמודות החדשות. **לא לפני** M5א-2, M6א, M13 ו־M6ב (אכיפת חשיפה והעזרים). עד אז הממשק החדש מוסתר ואין כתיבה אפשרית.
-- גרסה: 20261209000600. **טיוטה; אין אישור.** (גרסאות 300/400/450/500 שמורות ל־M5ב/M6א/M13/M6ב.)
begin;

-- שער: המודל החדש לא נפתח לכתיבה אלא אם כל התשתיות הנדרשות מותקנות — גם ביומן וגם בפועל (הוכחה לפי האובייקטים עצמם, לא רק לפי שורה ביומן).
do $g$
declare v_missing text;
begin
  if (select count(*) from private.applied_migrations where version in ('20261209000400', '20261209000450', '20261209000500')) < 3 then
    raise exception 'M5a3 requires M6a, M13 and M6b to be applied first (ledger)' using errcode = 'P0001';
  end if;
  select string_agg(x, ', ') into v_missing from (values
    (case when to_regprocedure('public.submit_assignment(uuid,boolean)') is null then 'submit_assignment' end),
    (case when to_regprocedure('public.report_progress(uuid,text)') is null then 'report_progress' end),
    (case when to_regprocedure('public.reveal_answer(uuid)') is null then 'reveal_answer' end),
    (case when to_regprocedure('public.teacher_reveal_answer(uuid,uuid)') is null then 'teacher_reveal_answer' end),
    (case when to_regprocedure('private.reveal_gate(uuid,uuid,text)') is null then 'reveal_gate' end),
    (case when to_regprocedure('private.assignment_open_for_work(uuid,uuid)') is null then 'assignment_open_for_work' end),
    (case when to_regclass('public.assignment_progress') is null then 'assignment_progress' end),
    (case when to_regclass('public.assignment_question_answers') is null then 'assignment_question_answers' end),
    (case when not exists (select 1 from pg_policies where policyname = 'aq_answers: student reads revealed') then 'policy aq_answers' end),
    (case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'question_solutions' and column_name = 'final_answer_md') then 'final_answer_md' end)
  ) t(x) where x is not null;
  if v_missing is not null then
    raise exception 'M5a3 blocked: missing infrastructure: %', v_missing using errcode = 'P0001';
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
