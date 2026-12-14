"""Create flow of the new assignment screen (PR 54) against the full replica: every migration in supabase/migrations, M6ב and M5א-3 included.
Sends what the client sends (assignmentsApi.createNewModelAssignment): insert with the 11 new-model columns as the teacher, then assign_recipients.
Run: full build (no STOP_BEFORE), then python3 -I docs/db/tests/new_model_create_flow.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1 = (f'{P}{x}' for x in ('a1', 'a2', 'b1'))

r = Runner()
r.fixtures(f"""
insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')});
update public.profiles set role = 'teacher' where id in ({u('a1')}, {u('a2')});
insert into public.courses (id, owner_id, title, programming_language) values ({u('c1')},{u('a1')},'c1','java');
insert into public.course_languages (course_id, programming_language) values ({u('c1')},'python');
insert into public.classes (id, owner_id, course_id, title) values ({u('d1')},{u('a1')},{u('c1')},'d1');
insert into public.course_enrollments (course_id, student_id, programming_language) values ({u('c1')},{u('b2')},'java'),({u('c1')},{u('b3')},'java');
insert into public.class_students (class_id, course_id, student_id) values ({u('d1')},{u('c1')},{u('b2')}),({u('d1')},{u('c1')},{u('b3')});
insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b2')},'active'),({u('a1')},{u('b3')},'active');
""")

COLS = "owner_id, course_id, title, instructions_md, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, answer_reveal_at, solution_visibility, solution_reveal_at, tracking_level, allow_late_submission"
def ins(kind, vals, extra_cols='', extra_vals='', owner='a1'):
    return f"insert into public.assignments ({COLS}{extra_cols}) values ({u(owner)}, {u('c1')}, 't', 'i', '{kind}', {vals}{extra_vals}) returning id"
# The three kinds with the approved defaults (assignmentModel.js DEFAULTS through toColumns).
SUB = "'full_solution', true, true, true, 'after_submission', null, 'after_submission', null, 'full', true"
GUI = "'progress_only', false, true, true, 'after_solved', null, 'after_solved', null, 'progress', true"
FRE = "'progress_only', false, true, false, 'open', null, 'open', null, 'minimal', true"
NEW = f"(select id from public.assignments where title = 't' and owner_id = {u('a1')} order by created_at desc limit 1)"
assign = f"select public.assign_recipients({NEW}, array[{u('d1')}]::uuid[], array[]::uuid[])"

T = []
add = lambda *a: T.append(a)
add('C1 teacher creates a submission assignment (due date, no late work)', A1, 'authenticated',
    ins('submission', SUB.replace(", true", ", true", 1)[:-4] + "false", ', due_at', ", now() + interval '3 days'"), 'rows=1')
add('C2 teacher creates a guided assignment', A1, 'authenticated', ins('guided', GUI), 'rows=1')
add('C3 teacher creates a free assignment', A1, 'authenticated', ins('free', FRE), 'rows=1')
add('C4 language of a multi-language course', A1, 'authenticated', ins('guided', GUI, ', programming_language', ", 'python'"), 'rows=1')
add('C5 reveal dates are accepted', A1, 'authenticated',
    ins('guided', "'final_answer', false, true, true, 'open', now() + interval '1 day', 'after_question_done', now() + interval '2 days', 'progress', true"), 'rows=1')
add('C6 then assigns the class (2 students)', A1, 'authenticated', [('authenticated', A1, ins('guided', GUI)), ('authenticated', A1, assign)],
    'json={"ok": true, "students_added": 2}')
add('C7 the new draft is a draft of kind guided', A1, 'authenticated', [('authenticated', A1, ins('guided', GUI)),
    ('authenticated', A1, f"select status::text || '/' || kind from public.assignments where id = {NEW}")], 'val=draft/guided')
add('C8 python draft to java students: structured language error, nothing written', A1, 'authenticated',
    [('authenticated', A1, ins('guided', GUI, ', programming_language', ", 'python'")), ('authenticated', A1, assign)],
    'json={"ok": false, "reason": "recipient_language_mismatch"}')
add('C9 the server refuses a combination the form never offers (after_submission without submission)', A1, 'authenticated',
    ins('guided', "'progress_only', false, true, true, 'after_submission', null, 'open', null, 'progress', true"), 'err=23514')
add('C10 a student cannot create one', B1, 'authenticated', f"insert into public.assignments ({COLS}) values ({u('b1')}, {u('c1')}, 't', 'i', 'guided', {GUI}) returning id", 'err=42501')
add('C11 another teacher cannot create one in this course', A2, 'authenticated', ins('guided', GUI, owner='a2'), 'err=42501')
add('C12 the existing create form (no kind) still works', A1, 'authenticated',
    f"insert into public.assignments (owner_id, course_id, title) values ({u('a1')}, {u('c1')}, 'legacy') returning id", 'rows=1')
r.run(T)
r.finish()
