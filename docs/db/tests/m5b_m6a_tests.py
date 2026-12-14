"""Local tests for M5ב (assign_recipients) and M6א (submit_assignment). Run: python3 -I docs/db/tests/m5b_m6a_tests.py  (replica must be built and running)."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2, B3, B4, B5, B6 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6'))
def call(a, cls='null', priv='null', as_=None): return f"select public.assign_recipients({u(a)}, {cls}, {priv})"
def arr(*xs): return "array[" + ",".join(u(x) for x in xs) + "]::uuid[]"

r = Runner()
r.apply(*(os.path.join(ROOT, f) for f in ('M5b_migration.sql', 'M6a_migration.sql')))
r.fixtures(f"""
insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')}),({u('b4')}),({u('b5')}),({u('b6')});
update public.profiles set role = 'teacher' where id in ({u('a1')}, {u('a2')});
insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a1')},'c2'),({u('c3')},{u('a2')},'c3');
insert into public.classes (id, owner_id, course_id, title) values ({u('d1')},{u('a1')},{u('c1')},'d1'),({u('d2')},{u('a1')},{u('c2')},'d2'),
  ({u('d3')},{u('a2')},{u('c3')},'d3'),({u('d4')},{u('a1')},{u('c1')},'d4'),({u('d5')},{u('a2')},{u('c1')},'d5');
insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c1')},{u('b3')}),({u('c1')},{u('b4')}),({u('c1')},{u('b5')});
insert into public.course_languages (course_id, programming_language) values ({u('c1')},'java');
update public.course_enrollments set programming_language = 'java' where course_id = {u('c1')};
-- b2,b3 בכיתה d1 | b5 בכיתה d4 אך אינו תלמיד פעיל | b1,b4 פרטיים | b6 לא רשום
insert into public.class_students (class_id, course_id, student_id) values ({u('d1')},{u('c1')},{u('b2')}),({u('d1')},{u('c1')},{u('b3')}),({u('d4')},{u('c1')},{u('b5')});
insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active'),({u('a1')},{u('b3')},'active'),
  ({u('a1')},{u('b4')},'active'),({u('a1')},{u('b5')},'archived'),({u('a1')},{u('b6')},'active');
insert into public.questions (id, owner_id, course_id, title, status, question_type) values ({u('f1')},{u('a1')},{u('c1')},'Q','ready','text'),({u('f2')},{u('a1')},{u('c1')},'Q2','ready','text');
insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level) values
  ({u('e1')},{u('a1')},{u('c1')},'guided','guided','final_answer',false,true,true,'after_question_done','after_question_done','progress'),
  ({u('51')},{u('a1')},{u('c1')},'sub','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('52')},{u('a1')},{u('c1')},'closed','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('53')},{u('a1')},{u('c1')},'past-nolate','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('54')},{u('a1')},{u('c1')},'past-late-ok','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('55')},{u('a1')},{u('c1')},'draft','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('56')},{u('a1')},{u('c1')},'empty','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('58')},{u('a1')},{u('c1')},'fresh','submission','final_answer',true,true,true,'after_submission','after_submission','full'),
  ({u('e5')},{u('a1')},{u('c1')},'java','guided','final_answer',false,true,true,'after_question_done','after_question_done','progress');
insert into public.assignments (id, owner_id, course_id, title) values ({u('e3')},{u('a1')},{u('c1')},'legacy'),({u('e6')},{u('a1')},{u('c1')},'closed-for-recipients');
insert into public.assignment_questions (id, assignment_id, question_id, position, hint_policy, solution_policy, has_solution, hint_count)
  select ('{P}' || n)::uuid, a, case when n = '92' then {u('f2')} else {u('f1')} end, pos, 'on_request', 'after_submit', true, 0 from (values
   ('91',{u('51')},1),('92',{u('51')},2),('93',{u('52')},1),('94',{u('53')},1),('95',{u('54')},1),('96',{u('55')},1),('97',{u('58')},1),('98',{u('e1')},1),('99',{u('e3')},1)) v(n,a,pos);
insert into public.assignment_students (assignment_id, student_id) select a, {u('b1')} from (values ({u('e1')}),({u('51')}),({u('52')}),({u('53')}),({u('54')}),({u('55')}),({u('56')}),({u('58')}),({u('e3')})) v(a);
insert into public.assignment_question_hints (assignment_question_id, level, content_md) select id, 1, 'H' from public.assignment_questions;
insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md) select id, 'c', 'e' from public.assignment_questions;
update public.assignments set status='published', published_at=now() where id in ({u('e1')},{u('51')},{u('53')},{u('54')},{u('56')},{u('58')},{u('e3')},{u('e5')},{u('e6')});
update public.assignments set status='published', published_at=now() where id = {u('52')};
update public.assignments set status='closed', closed_at=now() where id in ({u('52')},{u('e6')});
update public.assignments set due_at = now() - interval '1 day', allow_late_submission = false where id = {u('53')};
update public.assignments set due_at = now() - interval '1 day' where id = {u('54')};
insert into public.course_languages (course_id, programming_language) values ({u('c1')},'csharp');
update public.course_enrollments set programming_language = 'csharp' where student_id = {u('b4')};
insert into public.answers (assignment_question_id, student_id, content) values ('{P}91', {u('b1')}, 'x'), ('{P}92', {u('b1')}, 'y');
""")

T = []
add = lambda *a: T.append(a)
# ---------- M5ב ----------
add('B1 owner assigns a class', A1, 'authenticated', call('e1', arr('d1')), 'json={"ok": true, "students_added": 2, "recipients_total": 3}')  # b1 already a recipient + b2,b3
add('B1b class rows written', A1, 'authenticated', [('authenticated', A1, call('e1', arr('d1'))), ('postgres', None, f"select count(*) from public.assignment_classes where assignment_id={u('e1')}")], 'val=1')
add('B2 idempotent (second call adds nothing)', A1, 'authenticated', [('authenticated', A1, call('e1', arr('d1'))), ('authenticated', A1, call('e1', arr('d1')))], 'json={"ok": true, "students_added": 0}')
add('B3 private student', A1, 'authenticated', call('e5', 'null', arr('b1')), 'json={"ok": true, "students_added": 1}')
add('B4 private student who is in a class', A1, 'authenticated', call('e1', 'null', arr('b2')), 'json={"ok": false, "reason": "not_private_student"}')
add('B5 other teacher', A2, 'authenticated', call('e1', arr('d1')), 'err=42501:Not allowed')
add('B6 class of another course', A1, 'authenticated', call('e1', arr('d2')), 'json={"ok": false, "reason": "class_not_in_course"}')
add('B7 class of another teacher', A1, 'authenticated', call('e1', arr('d3')), 'json={"ok": false, "reason": "class_not_in_course"}')
add('B7b class of another teacher in the SAME course', A1, 'authenticated', call('e1', arr('d5')), 'json={"ok": false, "reason": "class_not_in_course"}')
add('B8 student calls', B1, 'authenticated', call('e1', arr('d1')), 'err=42501:Not allowed')
add('B9 anonymous', None, 'anon', call('e1', arr('d1')), 'err=42501:permission denied')
add('B10 closed assignment', A1, 'authenticated', call('e6', arr('d1')), 'json={"ok": false, "reason": "closed"}')
add('B11 language mismatch is a structured error', A1, 'authenticated', call('e5', 'null', arr('b4')), 'json={"ok": false, "reason": "recipient_language_mismatch"}')
add('B11b ...and nothing was written', A1, 'authenticated', [('authenticated', A1, call('e5', 'null', arr('b4'))), ('postgres', None, f"select count(*) from public.assignment_students where assignment_id={u('e5')}")], 'val=0')
add('B12 inactive class member skipped and counted', A1, 'authenticated', call('e1', arr('d4')), 'json={"ok": true, "students_added": 0, "skipped_not_active": 1}')
add('B13 unknown assignment', A1, 'authenticated', f"select public.assign_recipients('{P}ff'::uuid, null, null)", 'err=42501:Not allowed')
add('B14 null arrays are a no-op', A1, 'authenticated', call('e1'), 'json={"ok": true, "students_added": 0}')
add('B15 private student not enrolled', A1, 'authenticated', call('e1', 'null', arr('b6')), 'json={"ok": false, "reason": "not_private_student"}')
add('B16 inactive private student', A1, 'authenticated', call('e1', 'null', arr('b5')), 'json={"ok": false, "reason": "not_private_student"}')
add('B17 legacy assignment accepted', A1, 'authenticated', call('e3', arr('d1')), 'json={"ok": true}')
add('B18 recipient student now sees it (RLS read)', B2, 'authenticated', [('authenticated', A1, call('e1', arr('d1'))), ('authenticated', B2, f"select count(*) from public.assignment_students where assignment_id={u('e1')}")], 'val=1')
add('B19 execute privilege: only authenticated', None, 'postgres', "select has_function_privilege('anon','public.assign_recipients(uuid,uuid[],uuid[])','execute')::text || has_function_privilege('authenticated','public.assign_recipients(uuid,uuid[],uuid[])','execute')::text || has_function_privilege('public','public.assign_recipients(uuid,uuid[],uuid[])','execute')::text", 'val=falsetruefalse')
# ---------- M6א ----------
def sub(a, confirm='false'): return f"select public.submit_assignment({u(a)}, {confirm})"
add('S1 full submission', B1, 'authenticated', sub('51'), 'json={"ok": true, "answered": 2, "total": 2}')
add('S2 partial needs confirm', B1, 'authenticated', sub('58'), 'json={"ok": false, "reason": "partial_needs_confirm", "answered": 0, "total": 1}')
add('S3 partial with confirm', B1, 'authenticated', sub('58', 'true'), 'json={"ok": true, "answered": 0, "total": 1}')
add('S4 second submission refused', B1, 'authenticated', [('authenticated', B1, sub('51')), ('authenticated', B1, sub('51'))], 'json={"ok": false, "reason": "already_submitted"}')
add('S5 submitted_at immutable (even as owner role)', None, 'postgres', [('authenticated', B1, sub('51')), ('postgres', None, f"update public.assignment_students set submitted_at = now() + interval '1 day' where assignment_id={u('51')}")], 'err=42501:submitted_at is immutable')
add('S5b immutable: cannot be cleared either', None, 'postgres', [('authenticated', B1, sub('51')), ('postgres', None, f"update public.assignment_students set submitted_at = null where assignment_id={u('51')}")], 'err=42501:submitted_at is immutable')
add('S6 student cannot write submitted_at directly', B1, 'authenticated', f"update public.assignment_students set submitted_at = now() where assignment_id={u('58')}", 'err=42501:permission denied')
add('S7 teacher cannot write submitted_at directly', A1, 'authenticated', f"update public.assignment_students set submitted_at = now() where assignment_id={u('58')}", 'err=42501:permission denied')
add('S8 non-recipient', B2, 'authenticated', sub('51'), 'err=42501:Not allowed')
add('S9 not a submission (guided)', B1, 'authenticated', sub('e1'), 'json={"ok": false, "reason": "not_a_submission"}')
add('S10 legacy assignment (kind NULL)', B1, 'authenticated', sub('e3'), 'json={"ok": false, "reason": "not_a_submission"}')
add('S11 closed assignment', B1, 'authenticated', sub('52'), 'json={"ok": false, "reason": "closed"}')
add('S11b past due, late not allowed', B1, 'authenticated', sub('53'), 'json={"ok": false, "reason": "closed"}')
add('S11c past due, late allowed (default)', B1, 'authenticated', sub('54', 'true'), 'json={"ok": true}')
add('S12 draft assignment', B1, 'authenticated', sub('55'), 'err=42501:Not allowed')
add('S13 anonymous', None, 'anon', sub('51'), 'err=42501:permission denied')
add('S14 teacher is not a recipient', A1, 'authenticated', sub('51'), 'err=42501:Not allowed')
add('S15 assignment without questions', B1, 'authenticated', sub('56'), 'json={"ok": true, "answered": 0, "total": 0}')
add('S16 submission marks first activity, so the core settings lock', A1, 'authenticated',
    [('authenticated', B1, sub('58', 'true')), ('postgres', None, f"update public.assignments set kind = 'guided' where id={u('58')}")], 'err=42501:Core assignment settings are locked')
add('S17 teacher sees submitted_at of a recipient', A1, 'authenticated', [('authenticated', B1, sub('51')), ('authenticated', A1, f"select count(*) from public.assignment_students where assignment_id={u('51')} and submitted_at is not null")], 'val=1')
add('S18 student reads own submitted_at', B1, 'authenticated', [('authenticated', B1, sub('51')), ('authenticated', B1, f"select count(*) from public.assignment_students where submitted_at is not null")], 'val=1')
add('S19 another student cannot see it', B3, 'authenticated', [('authenticated', B1, sub('51')), ('authenticated', B3, "select count(*) from public.assignment_students where submitted_at is not null")], 'val=0')
add('S20 teacher cannot write allow_late_submission yet (opens with M5א-3)', A1, 'authenticated', f"update public.assignments set allow_late_submission = false where id={u('51')}", 'err=42501:permission denied')
add('S21 existing flows untouched: owner still updates title/due', A1, 'authenticated', f"update public.assignments set title='z' where id={u('51')}", 'rows=1')
add('S22 existing flow: student still saves an answer on a submission assignment', B1, 'authenticated', f"insert into public.answers (assignment_question_id, student_id, content) values ('{P}97', {u('b1')}, 'k')", 'rows=1')
add('S23 execute privilege: only authenticated', None, 'postgres', "select has_function_privilege('anon','public.submit_assignment(uuid,boolean)','execute')::text || has_function_privilege('authenticated','public.submit_assignment(uuid,boolean)','execute')::text || has_function_privilege('public','public.submit_assignment(uuid,boolean)','execute')::text", 'val=falsetruefalse')

r.run(T)
r.c.rollback()   # release the locks before the second connection runs DDL
# rollback files: apply both migrations, roll both back, and the objects must be gone; the ledger rows too
r2 = Runner()
r2.apply(os.path.join(ROOT, 'M5b_migration.sql'), os.path.join(ROOT, 'M6a_migration.sql'), os.path.join(ROOT, 'M6a_rollback.sql'), os.path.join(ROOT, 'M5b_rollback.sql'))
r2.run([
    ('R1 functions gone', None, 'postgres', "select count(*) from pg_proc where proname in ('assign_recipients','submit_assignment','assignment_students_submitted_once')", 'val=0'),
    ('R2 columns gone', None, 'postgres', "select count(*) from information_schema.columns where (table_name='assignment_students' and column_name='submitted_at') or (table_name='assignments' and column_name='allow_late_submission')", 'val=0'),
    ('R3 ledger rows gone', None, 'postgres', "select count(*) from private.applied_migrations where version in ('20261209000300','20261209000400')", 'val=0'),
])
r2.c.rollback()
r.passed += r2.passed; r.failed += r2.failed
r.finish()
