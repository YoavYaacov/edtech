-- ביטול מילוי התשובה הסופית (13.12.2026): מאפס את final_answer_md רק בשורות שבהן הערך עדיין זהה
-- לשורת "תשובה סופית" שבהסבר, כלומר שאף אחד לא ערך אותו אחרי המילוי. ההסבר לא משתנה.
begin;
update public.question_solutions qs set final_answer_md = ''
where qs.final_answer_md <> ''
  and qs.final_answer_md = btrim((regexp_match(rtrim(qs.explanation_md, E' \r\n\t'), E'(?:^|\\n)\\*\\*תשובה סופית(?: \\(לפי מפתח התשובות במקור\\))?:\\*\\*[ \\t]*([^\\n]*)$'))[1], E' \r\t');
commit;
