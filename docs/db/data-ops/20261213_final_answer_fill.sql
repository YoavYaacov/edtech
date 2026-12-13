-- מילוי תשובה סופית ב-792 שאלות מתמטיקה מתוך שורת "תשובה סופית" האחרונה בהסבר.
-- אישור: יואב, 13.12.2026 ("מאשר למלא"). משנה רק את final_answer_md; ההסבר לא משתנה.
-- רץ רק אם הקבוצה שתתעדכן זהה בדיוק לרשימה שנבדקה (792 שאלות, טביעת אצבע e4cfd688cdc25ad73deca5ca781bea33); אחרת הכול מתבטל.
-- הטריגר question_solutions_set_updated_at יעדכן את updated_at בשורות האלה.
-- ביטול: final_answer_fill_UNDO.sql. גיבוי: /mnt/project-files/backups/final-answer-fill-2026-12-13/
begin;
do $do$
declare n int; d text;
begin
  create temp table _fill on commit drop as
  select question_id, ans from (
    select qs.question_id,
      btrim((regexp_match(rtrim(qs.explanation_md, E' \r\n\t'), E'(?:^|\\n)\\*\\*תשובה סופית(?: \\(לפי מפתח התשובות במקור\\))?:\\*\\*[ \\t]*([^\\n]*)$'))[1], E' \r\t') ans
    from public.question_solutions qs
    where qs.final_answer_md = ''
  ) s where ans is not null;
  select count(*), md5(string_agg(question_id::text || '|' || ans, E'\n' order by question_id::text collate "C")) into n, d from _fill;
  if n <> 792 or d <> 'e4cfd688cdc25ad73deca5ca781bea33' then
    raise exception 'fill set differs from the checked list: % rows, digest %', n, d;
  end if;
  update public.question_solutions qs set final_answer_md = f.ans
  from _fill f where qs.question_id = f.question_id and qs.final_answer_md = '';
  get diagnostics n = row_count;
  if n <> 792 then raise exception 'expected 792 updated rows, got %', n; end if;
end
$do$;
commit;
