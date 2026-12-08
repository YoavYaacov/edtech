-- M5א — הרצה יבשה: M5א-1 + M5א-2 + הפעלה (M5א-3) + בדיקות, בטרנזקציה אחת (DO יחיד) שמסתיימת בשגיאה מכוונת => ביטול מלא.
-- אין COMMIT. אין נתוני דמה שנשארים. נוצר אוטומטית מ-build_dryrun.py (אל תערכו את הקובץ המוגמר).
begin;
-- מגבלות זמן בחיבור/בטרנזקציה, *לפני* ה-DO (מתוך ה-DO הן אינן חלות על ה-DO עצמו). המגבלה על ה-DO כולו = המקסימום שהנעילות יוחזקו.
set local lock_timeout = '1s';
set local statement_timeout = '8s';
set local idle_in_transaction_session_timeout = '15s';   -- רשת ביטחון בלבד, לא מגבלת זמן לפעולה פעילה
do $dry$
declare
  p   constant text := '00000000-0000-4000-8000-0000000000';
  ks  constant text[] := array['a1','a2','b1','b2','c1','c2','c3','d1','d2','d3','e1','e2','e3','e4','f1','91','92','93'];
  enable_sql constant text := $e$-- M5א-3 — הפעלה: הענקת כתיבה לעמודות החדשות. **לא לפני** M5א-2 ו־M6ב (אכיפת חשיפה והעזרים). עד אז הממשק החדש מוסתר ואין כתיבה אפשרית.
-- גרסה: 20261209000300 (תיקבע שוב בעת ההגשה).

grant insert (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
grant update (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;
insert into private.applied_migrations (version, name) values ('20261209000300', 'assignment_new_model_enable');

-- חזרה: revoke insert (...), update (...) על אותן עמודות מ-authenticated; delete from private.applied_migrations where version='20261209000300';
$e$;
  k text; s text; t record; r text; r2 text; n bigint; cn text; mt text; st text; ok boolean; pat text; ept text; edet text;
  tl int; sl int;
  res text := ''; fails int := 0; total int := 0;
begin
  -- ===== מגבלות זמן: נקבעות בחיבור/בטרנזקציה *לפני* פקודת ה-DO (SET LOCAL בקובץ ההרצה), לא כאן. =====
  -- statement_timeout שנקבע מתוך DO אינו חל על ה-DO עצמו (נבדק), לכן כאן רק מוודאים שהן הוגדרו; אחרת ביטול מיידי.
  select setting::int into tl from pg_settings where name = 'lock_timeout';
  select setting::int into sl from pg_settings where name = 'statement_timeout';
  if tl not between 1 and 5000 then raise exception 'ABORT: lock_timeout must be set on the connection before the DO (1..5000ms), is %', tl; end if;
  if sl not between 1 and 60000 then raise exception 'ABORT: statement_timeout must be set on the connection before the DO (1..60000ms), is %', sl; end if;

  -- ===== בדיקות מקדימות: מבטלים אם יש פעילות קיימת =====
  if exists (select 1 from auth.users where id::text like p || '%') then raise exception 'fixture ids already exist'; end if;
  if exists (select 1 from private.applied_migrations where version in ('20261209000100','20261209000200','20261209000300')) then
    raise exception 'M5a versions already in the ledger'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assignments'
             and column_name in ('kind','first_activity_at')) then raise exception 'columns already exist'; end if;
  -- נעילות פתוחות של חיבורים אחרים על הטבלאות שייגעו (כתיבה בתהליך)
  if exists (select 1 from pg_locks l join pg_class c on c.oid = l.relation
             where c.relnamespace = 'public'::regnamespace
               and c.relname in ('assignments','assignment_questions','answers','answer_submissions','question_reveals','assignment_students')
               and l.pid <> pg_backend_pid() and l.mode in ('RowExclusiveLock','ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock'))
  then raise exception 'ABORT: other sessions are writing to the affected tables right now'; end if;
  -- טרנזקציה ארוכה של חיבור אחר (כל מצב נעילה, כולל קריאה) על הטבלאות: ה-ALTER היה ממתין לה, ובינתיים כל בקשה חדשה על הטבלה הייתה נעמדת בתור מאחורי ה-ALTER
  if exists (select 1 from pg_locks l join pg_class c on c.oid = l.relation join pg_stat_activity a on a.pid = l.pid
             where c.relnamespace = 'public'::regnamespace and l.granted
               and c.relname in ('assignments','assignment_questions','answers','answer_submissions','question_reveals','assignment_students')
               and l.pid <> pg_backend_pid() and a.xact_start < clock_timestamp() - interval '500 milliseconds')
  then raise exception 'ABORT: another session has held a transaction touching the affected tables for over 0.5s'; end if;
  -- פעילות תלמידים בדקות האחרונות (מועד מועדף להרצה: ללא פעילות)
  if exists (select 1 from public.answers where updated_at > now() - interval '3 minutes')
     or exists (select 1 from public.question_reveals where revealed_at > now() - interval '3 minutes')
  then raise exception 'ABORT: student activity in the last 3 minutes'; end if;
  -- TeacherApp: אין תלות באובייקטים שייגעו (פונקציות/תצוגות בסכמות teacherapp*)
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where case when n.nspname like 'teacherapp%' and p.prokind in ('f','p') then pg_get_functiondef(p.oid) end
                   ~* '(assignments|answers|question_reveals|assignment_classes)')
     or exists (select 1 from pg_views where schemaname like 'teacherapp%' and definition ~* '(assignments|answers|question_reveals)')
  then raise exception 'ABORT: a teacherapp object references the affected tables'; end if;

  -- ===== המיגרציות (כפי שהן, בלי begin/commit) =====
-- M5א-1 — תשתית תוספתית: עמודות, אילוצים, הענקות קריאה בלבד, שמירת סיווג, assignment_classes + RLS
-- גרסה 20261209000100. אינו משנה אף תהליך כתיבה קיים. אין הענקת כתיבה לעמודות החדשות (ראו M5א-3).

alter table public.assignments
  add column kind                text,
  add column response_mode       text,
  add column submission_required boolean,
  add column hints_enabled       boolean,
  add column hints_staged        boolean,
  add column answer_visibility   text,
  add column answer_reveal_at    timestamptz,
  add column solution_visibility text,
  add column solution_reveal_at  timestamptz,
  add column tracking_level      text;

alter table public.assignments
  add constraint assignments_kind_chk          check (kind in ('submission','guided','free')),
  add constraint assignments_response_mode_chk check (response_mode in ('progress_only','final_answer','full_solution')),
  add constraint assignments_answer_vis_chk    check (answer_visibility   in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_solution_vis_chk  check (solution_visibility in ('never','after_question_done','after_part_done','after_submission','open')),
  add constraint assignments_tracking_chk      check (tracking_level in ('full','progress','minimal')),
  add constraint assignments_axes_all_or_none_chk check (
    (kind is null and response_mode is null and submission_required is null and hints_enabled is null and hints_staged is null
       and answer_visibility is null and solution_visibility is null and tracking_level is null
       and answer_reveal_at is null and solution_reveal_at is null)
    or
    (kind is not null and response_mode is not null and submission_required is not null and hints_enabled is not null
       and hints_staged is not null and answer_visibility is not null and solution_visibility is not null
       and tracking_level is not null)),
  add constraint assignments_submission_vis_chk check (
    submission_required is not false
    or (answer_visibility is distinct from 'after_submission' and solution_visibility is distinct from 'after_submission')),
  add constraint assignments_answer_at_chk   check (answer_reveal_at   is null or answer_visibility   is distinct from 'never'),
  add constraint assignments_solution_at_chk check (solution_reveal_at is null or solution_visibility is distinct from 'never');

-- קריאה בלבד. אין INSERT/UPDATE לעמודות החדשות עד M5א-3 (הפעלה), כדי שלא ייווצרו מטלות חדשות לפני שהאכיפה מוכנה.
grant select (kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility,
              answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level) on public.assignments to authenticated;

-- שמירת הסיווג: אין מעבר ממטלה ישנה (kind NULL) למטלה חדשה, ולהפך. מעבר בין שלושת הסוגים החדשים מותר (כפוף לנעילה ב-M5א-2).
-- נורה רק כש-kind מופיע ב-SET, ולכן אינו נוגע בעדכוני כותרת/הוראות/מועד של הקוד החי.
create function private.assignments_guard_kind_class() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (old.kind is null) is distinct from (new.kind is null) then
    raise exception 'An assignment cannot move between the legacy and the new model' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.assignments_guard_kind_class() from public, anon, authenticated;
create trigger assignments_guard_kind_class before update of kind on public.assignments
  for each row execute function private.assignments_guard_kind_class();

create table public.assignment_classes (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  class_id      uuid not null references public.classes(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, class_id)
);
create index assignment_classes_class_idx on public.assignment_classes (class_id);
alter table public.assignment_classes enable row level security;
revoke all on public.assignment_classes from public, anon, authenticated;
grant select, insert, delete on public.assignment_classes to authenticated;

create policy "assignment_classes: owner reads" on public.assignment_classes
  for select to authenticated using (private.owns_assignment(assignment_id));
create policy "assignment_classes: owner links own class of same course" on public.assignment_classes
  for insert to authenticated with check (
    private.owns_assignment(assignment_classes.assignment_id)
    and exists (select 1 from public.classes c join public.assignments a on a.id = assignment_classes.assignment_id
                where c.id = assignment_classes.class_id and c.course_id = a.course_id and c.owner_id = (select auth.uid())));
create policy "assignment_classes: owner unlinks" on public.assignment_classes
  for delete to authenticated using (private.owns_assignment(assignment_id));

insert into private.applied_migrations (version, name) values ('20261209000100', 'assignment_kind_and_classes');

-- M5א-2 — נעילת הגדרות הליבה מרגע הפעילות הראשונה (סימון קבוע first_activity_at). נוגע בתהליכי כתיבה חיים: answers, question_reveals.
-- גרסה 20261209000200. דורש M5א-1.

alter table public.assignments add column first_activity_at timestamptz;
grant select (first_activity_at) on public.assignments to authenticated;   -- אין הענקת כתיבה: רק הטריגר שלמטה (SECURITY DEFINER) כותב

-- נעילה: מרגע שנקבע first_activity_at, ארבע הגדרות הליבה לא משתנות — גם אם הרשומות נמחקו אחר כך.
create function private.assignments_guard_core() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.first_activity_at is not null
     and (new.kind is distinct from old.kind
          or new.response_mode is distinct from old.response_mode
          or new.submission_required is distinct from old.submission_required
          or new.tracking_level is distinct from old.tracking_level) then
    raise exception 'Core assignment settings are locked once students have started' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger assignments_guard_core before update on public.assignments
  for each row execute function private.assignments_guard_core();

-- סימון פעילות ראשונה. AFTER INSERT (אחרי בדיקות RLS, כך שניסיון דחוי לא מסמן). רק מטלות חדשות (kind לא NULL):
-- מטלות ישנות לא נכתבות כלל, והתנהגותן נשמרת במדויק. העדכון נועל את שורת המטלה עד סיום הטרנזקציה של התלמיד,
-- ולכן עדכון ליבה של המורה שמתחיל בו־זמנית מחכה, ואז רואה את הסימון ונדחה (ולהפך: עדכון מורה שכבר החל — התלמיד ממתין).
create function private.mark_first_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.assignments a set first_activity_at = now()
    from public.assignment_questions q
   where q.id = new.assignment_question_id and a.id = q.assignment_id
     and a.first_activity_at is null and a.kind is not null;
  return null;
end $$;
revoke all on function private.assignments_guard_core(), private.mark_first_activity() from public, anon, authenticated;
create trigger answers_mark_activity          after insert on public.answers
  for each row execute function private.mark_first_activity();
create trigger question_reveals_mark_activity after insert on public.question_reveals
  for each row execute function private.mark_first_activity();

insert into private.applied_migrations (version, name) values ('20261209000200', 'assignment_core_lock');


  -- ===== נתוני דמה (כ-postgres, בתוך הטרנזקציה בלבד) =====
  -- a1,a2 מורים | b1 תלמיד נמען | b2 חבר בכיתה d1, לא נמען | c1,c2 קורסי א׳ | c3 קורס ב׳ | d1(א׳,c1) d2(א׳,c2) d3(ב׳,c3)
  -- e1,e2,e4 מטלות חדשות של א׳ בקורס c1 | e3 מטלה ישנה (kind NULL) | f1 שאלה | 91,92,93 שאלות־במטלה של e1,e2,e3
  insert into auth.users (id) values ((p||'a1')::uuid),((p||'a2')::uuid),((p||'b1')::uuid),((p||'b2')::uuid);
  update public.profiles set role = 'teacher' where id in ((p||'a1')::uuid, (p||'a2')::uuid);
  insert into public.courses (id, owner_id, title) values ((p||'c1')::uuid,(p||'a1')::uuid,'T-c1'), ((p||'c2')::uuid,(p||'a1')::uuid,'T-c2'), ((p||'c3')::uuid,(p||'a2')::uuid,'T-c3');
  insert into public.classes (id, owner_id, course_id, title) values ((p||'d1')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'K1'), ((p||'d2')::uuid,(p||'a1')::uuid,(p||'c2')::uuid,'K2'), ((p||'d3')::uuid,(p||'a2')::uuid,(p||'c3')::uuid,'K3');
  insert into public.course_enrollments (course_id, student_id) values ((p||'c1')::uuid,(p||'b1')::uuid), ((p||'c1')::uuid,(p||'b2')::uuid);
  insert into public.class_students (class_id, course_id, student_id) values ((p||'d1')::uuid,(p||'c1')::uuid,(p||'b2')::uuid);
  insert into public.teacher_students (teacher_id, student_id, status) values ((p||'a1')::uuid,(p||'b1')::uuid,'active'), ((p||'a1')::uuid,(p||'b2')::uuid,'active');
  insert into public.questions (id, owner_id, course_id, title, status, question_type) values ((p||'f1')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'Q','ready','text');
  -- מטלות חדשות (e1,e2,e4) נוצרות עם סיווג כ-postgres (הכתיבה למשתמשים נסגרת עד M5א-3); e3 ישנה
  insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged,
                                  answer_visibility, solution_visibility, tracking_level) values
    ((p||'e1')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'X1','guided','full_solution',false,true,true,'after_question_done','after_question_done','full'),
    ((p||'e2')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'X2','guided','full_solution',false,true,true,'after_question_done','after_question_done','full'),
    ((p||'e4')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'X4','guided','full_solution',false,true,true,'after_question_done','after_question_done','full');
  insert into public.assignments (id, owner_id, course_id, title) values ((p||'e3')::uuid,(p||'a1')::uuid,(p||'c1')::uuid,'L1-legacy');
  insert into public.assignment_questions (id, assignment_id, question_id, position, hint_policy, solution_policy, has_solution, hint_count) values
    ((p||'91')::uuid,(p||'e1')::uuid,(p||'f1')::uuid,1,'on_request','after_submit',true,1),
    ((p||'92')::uuid,(p||'e2')::uuid,(p||'f1')::uuid,1,'on_request','after_submit',true,1),
    ((p||'93')::uuid,(p||'e3')::uuid,(p||'f1')::uuid,1,'on_request','after_submit',true,1);
  insert into public.assignment_students (assignment_id, student_id) values
    ((p||'e1')::uuid,(p||'b1')::uuid), ((p||'e2')::uuid,(p||'b1')::uuid), ((p||'e3')::uuid,(p||'b1')::uuid);
  insert into public.assignment_question_hints (assignment_question_id, level, content_md) values
    ((p||'91')::uuid,1,'H'), ((p||'92')::uuid,1,'H'), ((p||'93')::uuid,1,'H');
  insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md) values
    ((p||'91')::uuid,'code','expl'), ((p||'92')::uuid,'code','expl'), ((p||'93')::uuid,'code','expl');
  update public.assignments set status='published', published_at=now() where id in ((p||'e1')::uuid,(p||'e2')::uuid,(p||'e3')::uuid,(p||'e4')::uuid);
  insert into public.assignment_classes (assignment_id, class_id) values ((p||'e1')::uuid,(p||'d1')::uuid);

  -- ===== הבדיקות =====
  -- (מזהה, uid, role, סוג, SQL, צפוי). סוגים: sel=ספירת שורות | dml=שורות מושפעות | val=ערך יחיד | setup=כ-postgres ללא השוואה | enable=הפעלת הכתיבה.
  -- צפוי: רשימת חלופות מופרדות ב-"|"; rows=/val= בשוויון מלא; שגיאה: SQLSTATE מלא + שם אילוץ מלא או תחילת נוסח ההודעה. שגיאה נבדקת לפי SQLSTATE + שם האילוץ/נוסח ההודעה, לא רק קוד:
  --   כך בדיקה שלילית אינה עוברת בגלל תקלה אחרת. הרשאות ברמת פעולה: "permission denied" ; RLS: "new row violates row-level security".
  for t in select * from (values
    -- ---- שלב 0: אחרי M5א-1/2, לפני הפעלה ----
    ('P1 מורה אינו יכול לכתוב סיווג לפני ההפעלה (עדכון)',':a1','authenticated','dml',$q$update public.assignments set kind='free' where id=:e4$q$,'err=42501:permission denied'),
    ('P2 ... ולא ליצור מטלה חדשה עם סיווג',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind) values (:a1,:c1,'x','free')$q$,'err=42501:permission denied'),
    ('P3 ביקורת: עדכון כותרת (התנהגות קיימת) עדיין עובד',':a1','authenticated','dml',$q$update public.assignments set title='X4b' where id=:e4$q$,'rows=1'),
    ('P4 ביקורת: נמען קורא את העמודות החדשות',':b1','authenticated','sel',$q$select kind, tracking_level, first_activity_at from public.assignments where id=:e1$q$,'rows=1'),
    ('P5 מורה אינו יכול לזייף first_activity_at',':a1','authenticated','dml',$q$update public.assignments set first_activity_at=now() where id=:e4$q$,'err=42501:permission denied'),
    ('P6 ביקורת: מטלה ישנה לא נגעו בה',null,null,'val',$q$select (kind is null and first_activity_at is null)::text from public.assignments where id=:e3$q$,'val=true'),
    ('ENABLE הפעלת כתיבה (M5א-3)',null,null,'enable','',null),
    -- ---- הרשאות וגישה ישירה ----
    ('A1 תלמיד משנה הגדרות מטלה',':b1','authenticated','dml',$q$update public.assignments set answer_visibility='open' where id=:e1$q$,'rows=0'),
    ('A1c ביקורת: המורה הבעלים משנה אותה',':a1','authenticated','dml',$q$update public.assignments set answer_visibility='open' where id=:e1$q$,'rows=1'),
    ('A2 מורה ב׳ משנה מטלה של א׳',':a2','authenticated','dml',$q$update public.assignments set answer_visibility='never' where id=:e1$q$,'rows=0'),
    ('A3 שיוך לכיתה של מורה אחר',':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d3)$q$,'err=42501:new row violates row-level security'),
    ('A4 שיוך לכיתה מקורס אחר',':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d2)$q$,'err=42501:new row violates row-level security'),
    ('A5 מורה ב׳ קורא שיוכים של מטלות א׳',':a2','authenticated','sel',$q$select 1 from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'rows=0'),
    ('A5b ... ואינו מוחק אותם',':a2','authenticated','dml',$q$delete from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'rows=0'),
    ('A5c ביקורת: א׳ קורא שיוך שלו',':a1','authenticated','sel',$q$select 1 from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'rows=1'),
    ('A5d ביקורת: א׳ משייך כיתה שלו בקורס של המטלה',':a1','authenticated','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e2,:d1)$q$,'rows=1'),
    ('A6 חבר בכיתה מקושרת (לא נמען) קורא שיוכים',':b2','authenticated','sel',$q$select 1 from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'rows=0'),
    ('A6b נמען קורא שיוכים',':b1','authenticated','sel',$q$select 1 from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'rows=0'),
    ('A7 חבר כיתה מקושרת שאינו נמען קורא את המטלה',':b2','authenticated','sel',$q$select 1 from public.assignments where id=:e1$q$,'rows=0'),
    ('A7b ... את שאלותיה',':b2','authenticated','sel',$q$select 1 from public.assignment_questions where assignment_id=:e1$q$,'rows=0'),
    ('A7c ... את תשובות הנמען',':b2','authenticated','sel',$q$select 1 from public.answers where assignment_question_id=:91$q$,'rows=0'),
    ('A7d ביקורת: נמען קורא את המטלה והעמודות החדשות',':b1','authenticated','sel',$q$select kind, answer_reveal_at, tracking_level from public.assignments where id=:e1$q$,'rows=1'),
    ('A8 אנונימי קורא שיוכים',null,'anon','sel',$q$select 1 from public.assignment_classes where assignment_id in (:e1,:e2)$q$,'err=42501:permission denied'),
    ('A8b אנונימי כותב שיוך',null,'anon','dml',$q$insert into public.assignment_classes (assignment_id,class_id) values (:e1,:d1)$q$,'err=42501:permission denied'),
    ('A8c אנונימי קורא מטלות',null,'anon','sel',$q$select 1 from public.assignments where id=:e1$q$,'rows=0|err=42501:permission denied'),
    -- ---- שלמות הגדרות ----
    ('I1 מטלה חצי־מוגדרת',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind) values (:a1,:c1,'x','guided')$q$,'err=23514:assignments_axes_all_or_none_chk'),
    ('I2 חשיפה אחרי הגשה בלי חובת הגשה',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,solution_visibility,tracking_level) values (:a1,:c1,'x','free','full_solution',false,true,true,'never','after_submission','full')$q$,'err=23514:assignments_submission_vis_chk'),
    ('I3 מועד חשיפה כשהעזר סגור',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,answer_reveal_at,solution_visibility,tracking_level) values (:a1,:c1,'x','free','full_solution',false,true,true,'never',now(),'open','full')$q$,'err=23514:assignments_answer_at_chk'),
    ('I4 ביקורת: שילוב חריג אך לגיטימי (פתרון פתוח, תשובה סגורה, מועד חשיפה אחרי ההגשה, בלי רמזים)',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,due_at,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,solution_visibility,solution_reveal_at,tracking_level) values (:a1,:c1,'x',now(),'guided','final_answer',true,false,false,'never','open',now()+interval '7 days','minimal')$q$,'rows=1'),
    ('I5 ביקורת: חשיפה אחרי הגשה כשיש חובת הגשה',':a1','authenticated','dml',$q$insert into public.assignments (owner_id,course_id,title,kind,response_mode,submission_required,hints_enabled,hints_staged,answer_visibility,solution_visibility,tracking_level) values (:a1,:c1,'x','submission','final_answer',true,true,true,'after_submission','after_submission','progress')$q$,'rows=1'),
    ('I6 ערך enum לא חוקי',':a1','authenticated','dml',$q$update public.assignments set tracking_level='full2' where id=:e4$q$,'err=23514:assignments_tracking_chk'),
    ('I7 הגדרה חלקית במטלה ישנה',':a1','authenticated','dml',$q$update public.assignments set hints_enabled=true where id=:e3$q$,'err=23514:assignments_axes_all_or_none_chk'),
    ('I8 שינוי owner_id',':a1','authenticated','dml',$q$update public.assignments set owner_id=:a2 where id=:e1$q$,'err=42501:permission denied'),
    ('I9 שינוי status ישיר',':a1','authenticated','dml',$q$update public.assignments set status='closed' where id=:e1$q$,'err=42501:permission denied'),
    -- ---- מעבר בלתי מתוכנן בין ישן לחדש ----
    ('T1 ישן -> חדש נחסם',':a1','authenticated','dml',$q$update public.assignments set kind='free',response_mode='full_solution',submission_required=false,hints_enabled=true,hints_staged=true,answer_visibility='open',solution_visibility='open',tracking_level='full' where id=:e3$q$,'err=42501:An assignment cannot move'),
    ('T2 חדש -> ישן נחסם',':a1','authenticated','dml',$q$update public.assignments set kind=null,response_mode=null,submission_required=null,hints_enabled=null,hints_staged=null,answer_visibility=null,solution_visibility=null,tracking_level=null,answer_reveal_at=null,solution_reveal_at=null where id=:e4$q$,'err=42501:An assignment cannot move'),
    ('T3 ביקורת: חדש -> סוג חדש אחר (לפני פעילות) מותר',':a1','authenticated','dml',$q$update public.assignments set kind='submission' where id=:e4$q$,'rows=1'),
    ('T4 המטלה הישנה נשארה ללא סיווג',null,null,'val',$q$select (kind is null and tracking_level is null)::text from public.assignments where id=:e3$q$,'val=true'),
    -- ---- נעילת הליבה לפי פעילות ----
    ('C1 לפני פעילות: שינוי kind במטלה מפורסמת',':a1','authenticated','dml',$q$update public.assignments set kind='submission' where id=:e1$q$,'rows=1'),
    ('C2 כניסה וקריאה של תלמיד אינן פעילות',':b1','authenticated','sel',$q$select 1 from public.assignment_questions where assignment_id=:e1$q$,'rows=1'),
    ('C2b ... הסימון עדיין ריק',null,null,'val',$q$select (first_activity_at is null)::text from public.assignments where id=:e1$q$,'val=true'),
    ('C3 ... ושינוי response_mode עדיין מותר',':a1','authenticated','dml',$q$update public.assignments set response_mode='final_answer' where id=:e1$q$,'rows=1'),
    ('C4 תלמיד שומר טיוטה (פעילות ראשונה; RLS + הטריגר החדש)',':b1','authenticated','dml',$q$insert into public.answers (assignment_question_id,student_id,content) values (:91,:b1,'x')$q$,'rows=1'),
    ('C4b ... הסימון נקבע',null,null,'val',$q$select (first_activity_at is not null)::text from public.assignments where id=:e1$q$,'val=true'),
    ('C5 אחרי פעילות: kind',':a1','authenticated','dml',$q$update public.assignments set kind='free' where id=:e1$q$,'err=42501:Core assignment settings are locked'),
    ('C6 ... response_mode',':a1','authenticated','dml',$q$update public.assignments set response_mode='full_solution' where id=:e1$q$,'err=42501:Core assignment settings are locked'),
    ('C7 ... submission_required',':a1','authenticated','dml',$q$update public.assignments set submission_required=true where id=:e1$q$,'err=42501:Core assignment settings are locked'),
    ('C8 ... tracking_level',':a1','authenticated','dml',$q$update public.assignments set tracking_level='minimal' where id=:e1$q$,'err=42501:Core assignment settings are locked'),
    ('C9 ביקורת: עזרים ומועדים עדיין ניתנים לשינוי',':a1','authenticated','dml',$q$update public.assignments set hints_enabled=false, solution_visibility='open', solution_reveal_at=now()+interval '1 day' where id=:e1$q$,'rows=1'),
    ('C9b ביקורת: כותרת ומועד הגשה (התנהגות קיימת) עדיין ניתנים לשינוי',':a1','authenticated','dml',$q$update public.assignments set title='X1b', due_at=now()+interval '3 days' where id=:e1$q$,'rows=1'),
    -- ---- חשיפת רמזים/פתרונות והתנהגות קיימת (מטלה חדשה e1) ----
    ('D1 נמען בלי חשיפה קורא פתרון',':b1','authenticated','sel',$q$select 1 from public.assignment_question_solutions where assignment_question_id=:91$q$,'rows=0'),
    ('D2 ... קורא רמזים',':b1','authenticated','sel',$q$select 1 from public.assignment_question_hints where assignment_question_id=:91$q$,'rows=0'),
    ('D3 תלמיד מוסיף שורת חשיפה ישירות',':b1','authenticated','dml',$q$insert into public.question_reveals (assignment_question_id,student_id,kind,level,revealed_by) values (:91,:b1,'solution',0,:b1)$q$,'err=42501:permission denied'),
    ('D4 reveal_solution לפני הגשה: תוכן התשובה',':b1','authenticated','val',$q$select (public.reveal_solution(:91))->>'reason'$q$,'val=submit_first'),
    ('D5 ... ולא נוצרה שורת חשיפה',null,null,'sel',$q$select 1 from public.question_reveals where assignment_question_id=:91$q$,'rows=0'),
    ('D6 reveal_hint מחזיר ok',':b1','authenticated','val',$q$select (public.reveal_hint(:91))->>'ok'$q$,'val=true'),
    ('D7 הגשת תשובה (קיים) מצליחה',':b1','authenticated','val',$q$select (public.submit_answer(:91))->>'ok'$q$,'val=true'),
    ('D8 reveal_solution אחרי הגשה: ok',':b1','authenticated','val',$q$select (public.reveal_solution(:91))->>'ok'$q$,'val=true'),
    ('D9 ... עכשיו הפתרון קריא לנמען',':b1','authenticated','sel',$q$select 1 from public.assignment_question_solutions where assignment_question_id=:91$q$,'rows=1'),
    ('D10 חבר כיתה שאינו נמען: reveal_solution נדחה',':b2','authenticated','dml',$q$select public.reveal_solution(:91)$q$,'err=42501:Not allowed'),
    ('D11 אנונימי קורא פתרונות',null,'anon','sel',$q$select 1 from public.assignment_question_solutions where assignment_question_id=:91$q$,'rows=0|err=42501:permission denied'),
    -- ---- נעילה קבועה: אחרי מחיקת כל רשומות הפעילות ----
    ('C10 מחיקת רשומות הפעילות והסרת הנמען (ניקוי נתונים)',null,null,'setup',$q$delete from public.question_reveals where assignment_question_id=:91$q$,null),
    ('C10b',null,null,'setup',$q$delete from public.answers where assignment_question_id=:91$q$,null),
    ('C10c',null,null,'setup',$q$delete from public.assignment_students where assignment_id=:e1 and student_id=:b1$q$,null),
    ('C10d אין עוד פעילות בכלל',null,null,'sel',$q$select 1 from public.answers where assignment_question_id=:91$q$,'rows=0'),
    ('C11 ... והליבה עדיין נעולה (סימון קבוע)',':a1','authenticated','dml',$q$update public.assignments set kind='free' where id=:e1$q$,'err=42501:Core assignment settings are locked'),
    ('C11b ... הסימון נשאר',null,null,'val',$q$select (first_activity_at is not null)::text from public.assignments where id=:e1$q$,'val=true'),
    -- ---- פעילות שהיא חשיפת רמז בלבד (e2) ----
    ('C12 ביקורת: לפני פעילות ב-e2 מותר לשנות',':a1','authenticated','dml',$q$update public.assignments set kind='submission' where id=:e2$q$,'rows=1'),
    ('C13 חשיפת רמז בלבד נחשבת פעילות',':b1','authenticated','val',$q$select (public.reveal_hint(:92))->>'ok'$q$,'val=true'),
    ('C14 ... הליבה נעולה',':a1','authenticated','dml',$q$update public.assignments set kind='free' where id=:e2$q$,'err=42501:Core assignment settings are locked'),
    -- ---- מטלה ישנה: ההתנהגות נשמרת, ואין כתיבה לשורת המטלה ----
    ('L1 שמירת תשובה במטלה ישנה',':b1','authenticated','dml',$q$insert into public.answers (assignment_question_id,student_id,content) values (:93,:b1,'x')$q$,'rows=1'),
    ('L2 reveal_hint',':b1','authenticated','val',$q$select (public.reveal_hint(:93))->>'ok'$q$,'val=true'),
    ('L3 submit_answer',':b1','authenticated','val',$q$select (public.submit_answer(:93))->>'ok'$q$,'val=true'),
    ('L4 reveal_solution',':b1','authenticated','val',$q$select (public.reveal_solution(:93))->>'ok'$q$,'val=true'),
    ('L5 הפתרון קריא לנמען',':b1','authenticated','sel',$q$select 1 from public.assignment_question_solutions where assignment_question_id=:93$q$,'rows=1'),
    ('L6 שורת המטלה הישנה לא נכתבה (אין סימון, kind נשאר NULL)',null,null,'val',$q$select (first_activity_at is null and kind is null)::text from public.assignments where id=:e3$q$,'val=true')
  ) as v(id, uid, role, kind, sql, expect)
  loop
    if t.kind = 'enable' then execute enable_sql; continue; end if;
    s := t.sql;
    foreach k in array ks loop s := replace(s, ':' || k, quote_literal(p || k) || '::uuid'); end loop;
    if t.kind = 'setup' then execute s; continue; end if;
    perform set_config('request.jwt.claim.sub', case when t.uid is null then '' else p || replace(t.uid, ':', '') end, true);
    perform set_config('request.jwt.claims', case when t.uid is null then '' else json_build_object('sub', p || replace(t.uid, ':', ''), 'role', t.role)::text end, true);
    if t.role is not null then execute 'set local role ' || quote_ident(t.role); end if;
    st := null; cn := null; mt := null;
    begin
      if t.kind = 'sel' then execute 'select count(*) from (' || s || ') q' into n; r := 'rows=' || n;
      elsif t.kind = 'val' then execute 'select (' || s || ')::text' into r2; r := 'val=' || coalesce(r2, 'null');
      else execute s; get diagnostics n = row_count; r := 'rows=' || n; end if;
    exception when others then
      get stacked diagnostics cn = constraint_name, mt = message_text;
      st := sqlstate;
      -- שגיאות תשתית (נעילה, deadlock, חריגת זמן, ביטול, משאבים, חיבור, מצב טרנזקציה) אינן "כשל בדיקה": עוצרים את כל ההרצה מיד.
      if st in ('55P03','25P02') or st like '40%' or st like '53%' or st like '57%' or st like '58%' or st like '08%' or st like 'XX%' then
        raise exception 'M5A_ABORT_INFRA at test [%]: sqlstate % : %', t.id, st, mt;
      end if;
      r := 'err=' || st || ':' || coalesce(nullif(cn, ''), mt);
    end;
    execute 'reset role';
    -- התאמה מדויקת: rows=/val= בשוויון מלא; שגיאה: SQLSTATE שווה במלואו, ושם האילוץ שווה במלואו או נוסח ההודעה פותח בטקסט הצפוי.
    ok := false;
    foreach pat in array string_to_array(t.expect, '|') loop
      if pat like 'err=%' then
        ept := substr(pat, 5, 5); edet := substr(pat, 11);
        if st is not null and r like 'err=%' and st = ept and (edet = '' or cn = edet or left(mt, length(edet)) = edet) then ok := true; end if;
      elsif r = pat then ok := true; end if;
    end loop;
    st := null; cn := null; mt := null;
    total := total + 1; if not ok then fails := fails + 1; end if;
    res := res || E'\n' || case when ok then 'PASS ' else 'FAIL ' end || t.id || ' | actual=' || r || ' | expected=' || t.expect;
  end loop;

  raise exception E'M5A_DRYRUN: % failed of %\n%', fails, total, res;
end
$dry$;
-- לא מגיעים לכאן: ה-DO מסתיים תמיד בשגיאה מכוונת. אם בכל זאת כן: ביטול מפורש.
rollback;
