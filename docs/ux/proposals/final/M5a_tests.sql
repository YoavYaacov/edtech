-- בדיקות הרשאות ושלמות ל־M5א. מריצים רק אחרי אישור, ורק אחרי שה־migration הוחל.
-- משפט יחיד (DO) שמסתיים בשגיאה מכוונת => כל הטרנזקציה מתבטלת: אין COMMIT בשום מקום, לכן אין נתוני דמה ואין השפעות.
-- התוצאות מוחזרות בהודעת השגיאה "M5A_TESTS".  מזהי הדמה: 00000000-0000-4000-8000-0000000000xx (לא מתנגשים עם נתוני אמת; נבדק בתחילה).
do $do$
declare
  p   constant text := '00000000-0000-4000-8000-0000000000';
  ks  constant text[] := array['a1','a2','b1','b2','c1','c2','c3','d1','d2','d3','e1','e2','e3','f1','g1','g2','g3'];
  k text; s text; t record; r text; n bigint; res text := ''; fails int := 0; total int := 0;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '60s', true);
  if exists (select 1 from auth.users where id::text like p || '%') then raise exception 'fixture ids already exist'; end if;

  -- ===== נתוני דמה (נוצרים כ־postgres, בתוך הטרנזקציה בלבד) =====
  -- a1 מורה א׳ | a2 מורה ב׳ | b1 תלמיד נמען | b2 תלמיד בכיתה K1 שאינו נמען
  -- c1,c2 קורסים של א׳ | c3 קורס של ב׳ | d1(א׳,c1) d2(א׳,c2) d3(ב׳,c3) כיתות
  -- e1,e2 מטלות מוגדרות של א׳ בקורס c1 | e3 מטלה ישנה (kind NULL) | f1 שאלה | g1,g2,g3 שאלות־במטלה
  insert into auth.users (id) values ((p||'a1')::uuid),((p||'a2')::uuid),((p||'b1')::uuid),((p||'b2')::uuid) ;
  update public.profiles set role = 'teacher' where id in ((p||'a1')::uuid, (p||'a2')::uuid);
  insert into public.courses (id, owner_id, title) values ((p||'c1')::uuid, (p||'a1')::uuid, 'T-c1'), ((p||'c2')::uuid, (p||'a1')::uuid, 'T-c2'), ((p||'c3')::uuid, (p||'a2')::uuid, 'T-c3');
  insert into public.classes (id, owner_id, course_id, title) values ((p||'d1')::uuid, (p||'a1')::uuid, (p||'c1')::uuid, 'K1'), ((p||'d2')::uuid, (p||'a1')::uuid, (p||'c2')::uuid, 'K2'), ((p||'d3')::uuid, (p||'a2')::uuid, (p||'c3')::uuid, 'K3');
  insert into public.course_enrollments (course_id, student_id) values ((p||'c1')::uuid, (p||'b1')::uuid), ((p||'c1')::uuid, (p||'b2')::uuid);
  insert into public.class_students (class_id, course_id, student_id) values ((p||'d1')::uuid, (p||'c1')::uuid, (p||'b2')::uuid);
  insert into public.teacher_students (teacher_id, student_id, status) values ((p||'a1')::uuid, (p||'b1')::uuid, 'active'), ((p||'a1')::uuid, (p||'b2')::uuid, 'active');
  insert into public.questions (id, owner_id, course_id, title, status, question_type) values ((p||'f1')::uuid, (p||'a1')::uuid, (p||'c1')::uuid, 'Q', 'ready', 'text');
  insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged,
                                  answer_visibility, solution_visibility, tracking_level) values
    ((p||'e1')::uuid, (p||'a1')::uuid, (p||'c1')::uuid, 'X1', 'guided', 'full_solution', false, true, true, 'after_question_done', 'after_question_done', 'full'),
    ((p||'e2')::uuid, (p||'a1')::uuid, (p||'c1')::uuid, 'X2', 'guided', 'full_solution', false, true, true, 'after_question_done', 'after_question_done', 'full');
  insert into public.assignments (id, owner_id, course_id, title) values ((p||'e3')::uuid, (p||'a1')::uuid, (p||'c1')::uuid, 'L1-legacy');
  insert into public.assignment_questions (id, assignment_id, question_id, position, has_solution, hint_count) values
    ((p||'g1')::uuid, (p||'e1')::uuid, (p||'f1')::uuid, 1, true, 1), ((p||'g2')::uuid, (p||'e2')::uuid, (p||'f1')::uuid, 1, true, 1), ((p||'g3')::uuid, (p||'e3')::uuid, (p||'f1')::uuid, 1, false, 0);
  insert into public.assignment_students (assignment_id, student_id) values ((p||'e1')::uuid, (p||'b1')::uuid), ((p||'e2')::uuid, (p||'b1')::uuid), ((p||'e3')::uuid, (p||'b1')::uuid);
  insert into public.assignment_question_hints (assignment_question_id, level, content_md) values ((p||'g1')::uuid, 1, 'H');
  insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md) values ((p||'g1')::uuid, 'code', 'expl');
  update public.assignments set status = 'published', published_at = now() where id in ((p||'e1')::uuid, (p||'e2')::uuid, (p||'e3')::uuid);
  insert into public.assignment_classes (assignment_id, class_id) values ((p||'e1')::uuid, (p||'d1')::uuid);

  -- ===== הבדיקות: (מזהה, uid, role, סוג, SQL, תוצאה צפויה; "|" = אחת מכמה תוצאות מותרות) =====
  -- סוגים: sel = ספירת שורות; dml = הרצה וספירת שורות מושפעות; setup = כמו dml אך כ־postgres ללא השוואה.
  -- role: authenticated / anon; ריק = postgres. התחזות: set_config('role') + request.jwt.claims (sub) — כך auth.uid() מחזיר את ה־uid.
  for t in select * from (values
    -- הענקות, גישה ישירה והגנת הגדרות
    ('A1 תלמיד משנה הגדרות מטלה',        ':b1','authenticated','dml',$q$update public.assignments set answer_visibility='open' where id=:e1$q$,'rows=0'),
    ('A2 מורה ב׳ משנה מטלה של א׳',       ':a2','authenticated','dml',$q$update public.assignments set answer_visibility='open' where id=:e1$q$,'rows=0'),
    ('A3 שיוך לכיתה של מורה אחר',        ':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d3)$q$,'err=42501'),
    ('A4 שיוך לכיתה מקורס אחר',          ':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d2)$q$,'err=42501'),
    ('A5a מורה ב׳ קורא שיוכים של א׳',    ':a2','authenticated','sel',$q$select 1 from public.assignment_classes$q$,'rows=0'),
    ('A5b מורה ב׳ מוחק שיוכים של א׳',    ':a2','authenticated','dml',$q$delete from public.assignment_classes$q$,'rows=0'),
    ('A5c ביקורת: א׳ קורא שיוך שלו',     ':a1','authenticated','sel',$q$select 1 from public.assignment_classes$q$,'rows=1'),
    ('A5d ביקורת: א׳ משייך כיתה שלו',    ':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e2,:d1)$q$,'rows=1'),
    ('A6a תלמיד חבר בכיתה מקושרת קורא שיוכים', ':b2','authenticated','sel',$q$select 1 from public.assignment_classes$q$,'rows=0'),
    ('A6b תלמיד נמען קורא שיוכים',       ':b1','authenticated','sel',$q$select 1 from public.assignment_classes$q$,'rows=0'),
    ('A7a חבר כיתה שאינו נמען קורא מטלה',':b2','authenticated','sel',$q$select 1 from public.assignments where id=:e1$q$,'rows=0'),
    ('A7b ... קורא שאלות המטלה',         ':b2','authenticated','sel',$q$select 1 from public.assignment_questions where assignment_id=:e1$q$,'rows=0'),
    ('A7c ביקורת: נמען קורא את העמודות החדשות',':b1','authenticated','sel',$q$select kind, answer_reveal_at, tracking_level from public.assignments where id=:e1$q$,'rows=1'),
    ('A8a אנונימי קורא שיוכים',          null,'anon','sel',$q$select 1 from public.assignment_classes$q$,'err=42501'),
    ('A8b אנונימי כותב שיוך',            null,'anon','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d1)$q$,'err=42501'),
    ('A8c אנונימי קורא מטלות',           null,'anon','sel',$q$select kind from public.assignments$q$,'err=42501|rows=0'),
    -- שלמות הגדרות
    ('A9a מטלה חצי־מוגדרת',              ':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind) values (:a1,:c1,'x','guided')$q$,'err=23514'),
    ('A9b חשיפה אחרי הגשה בלי חובת הגשה',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,solution_visibility,tracking_level) values (:a1,:c1,'x','free','full_solution',false,true,true,'never','after_submission','full')$q$,'err=23514'),
    ('A9c מועד חשיפה כשהעזר סגור',       ':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,answer_reveal_at,solution_visibility,tracking_level) values (:a1,:c1,'x','free','full_solution',false,true,true,'never',now(),'open','full')$q$,'err=23514'),
    ('A9d ביקורת: שילוב חריג אך לגיטימי (פתרון פתוח, תשובה סגורה, מועד אחרי ההגשה)',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,due_at,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,solution_visibility,solution_reveal_at,tracking_level) values (:a1,:c1,'x',now(),'guided','final_answer',true,false,false,'never','open',now()+interval '7 days','minimal')$q$,'rows=1'),
    ('B1 מטלה ישנה: הגדרה חלקית',        ':a1','authenticated','dml',$q$update public.assignments set hints_enabled=true where id=:e3$q$,'err=23514'),
    ('B2 שינוי owner_id',                ':a1','authenticated','dml',$q$update public.assignments set owner_id=:a2 where id=:e1$q$,'err=42501'),
    ('B3 שינוי status ישיר',             ':a1','authenticated','dml',$q$update public.assignments set status='closed' where id=:e1$q$,'err=42501'),
    -- נעילת הליבה לפי פעילות
    ('C1 לפני פעילות: שינוי kind במטלה מפורסמת',':a1','authenticated','dml',$q$update public.assignments set kind='submission' where id=:e1$q$,'rows=1'),
    ('C2 כניסה/קריאה של תלמיד אינה פעילות',':b1','authenticated','sel',$q$select 1 from public.assignment_questions where assignment_id=:e1$q$,'rows=1'),
    ('C3 ... ועדיין ניתן לשנות',         ':a1','authenticated','dml',$q$update public.assignments set response_mode='final_answer' where id=:e1$q$,'rows=1'),
    ('C4 תלמיד שומר טיוטה (פעילות ראשונה, דרך RLS והטריגר החדש)',':b1','authenticated','dml',$q$insert into public.answers (assignment_question_id,student_id,content) values (:g1,:b1,'x')$q$,'rows=1'),
    ('C5 אחרי פעילות: שינוי kind',       ':a1','authenticated','dml',$q$update public.assignments set kind='free' where id=:e1$q$,'err=42501'),
    ('C6 ... response_mode',             ':a1','authenticated','dml',$q$update public.assignments set response_mode='full_solution' where id=:e1$q$,'err=42501'),
    ('C7 ... submission_required',       ':a1','authenticated','dml',$q$update public.assignments set submission_required=true where id=:e1$q$,'err=42501'),
    ('C8 ... tracking_level',            ':a1','authenticated','dml',$q$update public.assignments set tracking_level='minimal' where id=:e1$q$,'err=42501'),
    ('C9 אחרי פעילות: עזרים ומועדים עדיין ניתנים לשינוי',':a1','authenticated','dml',$q$update public.assignments set hints_enabled=false, solution_visibility='open', solution_reveal_at=now()+interval '1 day' where id=:e1$q$,'rows=1'),
    ('C10 מטלה אחרת: פעילות מסוג חשיפת רמז בלבד נועלת',null,null,'setup',$q$insert into public.question_reveals (assignment_question_id,student_id,kind,level,revealed_by) values (:g2,:b1,'hint',1,:b1)$q$,null),
    ('C11 ... שינוי kind נחסם',          ':a1','authenticated','dml',$q$update public.assignments set kind='submission' where id=:e2$q$,'err=42501'),
    -- חשיפת פתרונות בקריאה ישירה
    ('D1 נמען בלי חשיפה קורא פתרון',     ':b1','authenticated','sel',$q$select 1 from public.assignment_question_solutions where assignment_question_id=:g1$q$,'rows=0'),
    ('D2 ... קורא רמזים',                ':b1','authenticated','sel',$q$select 1 from public.assignment_question_hints where assignment_question_id=:g1$q$,'rows=0'),
    ('D3 תלמיד מוסיף שורת חשיפה ישירות', ':b1','authenticated','dml',$q$insert into public.question_reveals (assignment_question_id,student_id,kind,level,revealed_by) values (:g1,:b1,'solution',0,:b1)$q$,'err=42501'),
    ('D4 reveal_solution בלי הגשה (התנהגות קיימת)',':b1','authenticated','sel',$q$select public.reveal_solution(:g1)$q$,'rows=1'),
    ('D5 ... ולא נוצרה שורת חשיפה',      null,null,'sel',$q$select 1 from public.question_reveals where assignment_question_id=:g1$q$,'rows=0'),
    ('D6 אנונימי קורא פתרונות',          null,'anon','sel',$q$select 1 from public.assignment_question_solutions$q$,'err=42501|rows=0')
  ) as v(id, uid, role, kind, sql, expect)
  loop
    s := t.sql;
    foreach k in array ks loop s := replace(s, ':' || k, quote_literal(p || k) || '::uuid'); end loop;
    if t.kind = 'setup' then
      execute s; r := 'done';
    else
      -- uid מועבר כ־':b1' ולכן מורכב ל־(p||'b1')::uuid
      perform set_config('request.jwt.claim.sub', case when t.uid is null then '' else p || replace(t.uid, ':', '') end, true);
      perform set_config('request.jwt.claims', case when t.uid is null then '' else json_build_object('sub', p || replace(t.uid, ':', ''), 'role', t.role)::text end, true);
      if t.role is not null then execute 'set local role ' || quote_ident(t.role); end if;
      begin
        if t.kind = 'sel' then
          execute 'select count(*) from (' || s || ') q' into n; r := 'rows=' || n;
        else
          execute s; get diagnostics n = row_count; r := 'rows=' || n;
        end if;
      exception when others then r := 'err=' || sqlstate;
      end;
      execute 'reset role';
      total := total + 1;
      if not (r = any (string_to_array(t.expect, '|'))) then fails := fails + 1; end if;
      res := res || E'\n' || case when r = any (string_to_array(t.expect, '|')) then 'PASS ' else 'FAIL ' end
                 || t.id || ' | actual=' || r || ' | expected=' || t.expect;
    end if;
  end loop;

  -- סיום מכוון בשגיאה => ROLLBACK מלא של הנתונים, ההענקות הזמניות וכל השאר
  raise exception 'M5A_TESTS: % failed of % %', fails, total, res;
end
$do$;

-- אחרי הריצה (בקריאה בלבד), לוודא שלא נשאר דבר:
-- select (select count(*) from auth.users where id::text like '00000000-0000-4000-8000-0000000000%') as users,
--        (select count(*) from public.assignments where title in ('X1','X2','L1-legacy','x')) as assignments;   -- צפוי: 0, 0
