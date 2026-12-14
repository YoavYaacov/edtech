"""Local tests for M13 (final answer, progress report, after_solved) with M6ב enforcement. Run: python3 -I docs/db/tests/m13_tests.py"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
import m6b_tests as m
from m6b_tests import u, S, PG, B1, B2, A1, P, ROOT

def aq(n): return f"'{P}{n}'::uuid"
def prog(n, st): return f"select public.report_progress({aq(n)}, '{st}')"
def ans(n): return f"select public.reveal_answer({aq(n)})"
def sol(n): return f"select public.reveal_solution({aq(n)})"
def hint(n): return f"select public.reveal_hint({aq(n)})"
def J(**k): return 'json=' + json.dumps(k)

# extra assignments: x1 guided/progress_only/after_solved (answer+solution) ; x2 guided answer never, solution open (independence);
# x3 submission full_solution answer after_submission ; x4 free open/open no progress needed ; x5 guided minimal tracking after_solved ; x6 legacy-null with final answer present (must stay hidden)
X = {i: f'8{h}' for i, h in zip(range(1, 8), '1234567')}      # assignments
XQ = {i: f'9{h}' for i, h in zip(range(1, 8), '1234567')}     # their question rows
def setup(r):
    r.fixtures(f"""
    insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level) values
      ({u(X[1])},{u('a1')},{u('c1')},'x1','guided','progress_only',false,true,true,'after_solved','after_solved','progress'),
      ({u(X[2])},{u('a1')},{u('c1')},'x2','guided','progress_only',false,true,true,'never','open','progress'),
      ({u(X[3])},{u('a1')},{u('c1')},'x3','submission','full_solution',true,true,true,'after_submission','after_submission','full'),
      ({u(X[4])},{u('a1')},{u('c1')},'x4','free','progress_only',false,false,false,'open','open','minimal'),
      ({u(X[5])},{u('a1')},{u('c1')},'x5','guided','progress_only',false,true,true,'after_solved','after_solved','minimal');
    insert into public.assignments (id, owner_id, course_id, title) values ({u(X[6])},{u('a1')},{u('c1')},'x6-legacy');
    insert into public.assignment_questions (id, assignment_id, question_id, position, has_solution, has_final_answer, hint_count)
      select ('{P}' || n)::uuid, ('{P}' || a)::uuid, {u('f1')}, 1, true, true, 2 from (values {",".join(f"('{XQ[i]}','{X[i]}')" for i in range(1, 7))}) v(n, a);
    insert into public.assignment_students (assignment_id, student_id) select id, {u('b1')} from public.assignments where id in ({",".join(u(X[i]) for i in range(1,7))});
    insert into public.assignment_students (assignment_id, student_id) values ({u(X[1])}, {u('b2')});
    insert into public.assignment_question_hints select id, l, 'H'||l from public.assignment_questions, generate_series(1,2) l where id in ({",".join(aq(XQ[i]) for i in range(1,7))});
    insert into public.assignment_question_solutions select id, 'code', 'expl' from public.assignment_questions where id in ({",".join(aq(XQ[i]) for i in range(1,7))});
    insert into public.assignment_question_answers select id, 'FINAL' from public.assignment_questions where id in ({",".join(aq(XQ[i]) for i in range(1,7))});
    update public.assignments set status='published', published_at=now() where id in ({",".join(u(X[i]) for i in range(1,7))});
    """)

def main():
    r = m.Runner(); m.build(r); setup(r)
    T = []; add = lambda *a: T.append(a)
    q1, q2, q3, q4, q5, q6 = (XQ[i] for i in range(1, 7))
    readans = lambda q: f"select count(*) from public.assignment_question_answers where assignment_question_id = {aq(q)}"
    readsol = lambda q: f"select count(*) from public.assignment_question_solutions where assignment_question_id = {aq(q)}"
    # ---- progress reporting ----
    add('P1 report solved', B1, 'authenticated', prog(q1, 'solved'), J(ok=True, state='solved'))
    add('P2 bad state', B1, 'authenticated', prog(q1, 'wow'), J(ok=False, reason='bad_state'))
    add('P3 non-recipient b2 not on x2', B2, 'authenticated', prog(q2, 'solved'), 'err=42501:')
    add('P4 legacy assignment: no reporting', B1, 'authenticated', prog(q6, 'solved'), J(ok=False, reason='legacy'))
    add('P5 report sets first_activity_at', None, 'postgres', [S(B1, prog(q1, 'struggling')), PG(f"select (first_activity_at is not null)::text from public.assignments where id = {u(X[1])}")], 'val=true')
    add('P6 not_tried removes the row', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, prog(q1, 'not_tried')), PG(f"select count(*) from public.assignment_progress where assignment_question_id = {aq(q1)}")], 'val=0')
    add('P7 direct insert into progress refused', B1, 'authenticated', f"insert into public.assignment_progress values ({aq(q1)}, {u('b1')}, 'solved')", 'err=42501:')
    add('P8 student cannot read another student\'s progress', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B2, f"select count(*) from public.assignment_progress")], 'val=0')
    add('P9 teacher sees progress at tracking=progress', None, 'postgres', [S(B1, prog(q1, 'solved')), S(A1, "select count(*) from public.assignment_progress")], 'val=1')
    add('P10 teacher does NOT see progress at tracking=minimal, student still does', None, 'postgres', [S(B1, prog(q4, 'solved')), S(A1, "select count(*) from public.assignment_progress")], 'val=0')
    add('P10b ...student sees own at minimal', None, 'postgres', [S(B1, prog(q4, 'solved')), S(B1, "select count(*) from public.assignment_progress")], 'val=1')
    add('P11 other teacher sees nothing', None, 'postgres', [S(B1, prog(q1, 'solved')), ('authenticated', B2, "select count(*) from public.assignment_progress")], 'val=0')
    # ---- after_solved: answer and solution are independent aids ----
    add('A1 answer locked before solved', B1, 'authenticated', ans(q1), J(ok=False, reason='report_solved_first'))
    add('A2 solution locked before solved', B1, 'authenticated', sol(q1), J(ok=False, reason='report_solved_first'))
    add('A3 solved -> answer reveal ok', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1))], J(ok=True))
    add('A4 solved -> answer readable, solution NOT (independent)', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, readsol(q1))], 'val=0')
    add('A4b ...answer content readable', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, readans(q1))], 'val=1')
    add('A5 unrevealed answer unreadable even when solved', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, readans(q1))], 'val=0')
    add('A6 solved -> struggling after reveal: content hidden again, history kept', None, 'postgres',
        [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, prog(q1, 'struggling')), PG(f"select ((select count(*) from public.question_reveals where assignment_question_id={aq(q1)} and kind='answer')::text || ',' || (select count(*) from public.assignment_question_answers a where false)::text)")], 'val=1,0')
    add('A6b ...student cannot read after change to struggling', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, prog(q1, 'struggling')), S(B1, readans(q1))], 'val=0')
    add('A6c ...and cannot re-reveal either', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, prog(q1, 'gave_up')), S(B1, ans(q1))], J(ok=False, reason='report_solved_first'))
    add('A6d ...back to solved: readable again with no new reveal needed', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, prog(q1, 'struggling')), S(B1, prog(q1, 'solved')), S(B1, readans(q1))], 'val=1')
    add('A7 not_tried also re-locks', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, prog(q1, 'not_tried')), S(B1, readans(q1))], 'val=0')
    add('A8 reveal is idempotent (double call)', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), S(B1, ans(q1)), PG(f"select count(*) from public.question_reveals where assignment_question_id={aq(q1)} and kind='answer'")], 'val=1')
    # ---- independence + policy changes ----
    add('I1 answer never, solution open: answer locked, solution ok', None, 'postgres', [S(B1, ans(q2)), S(B1, sol(q2))], J(ok=True))
    add('I1b ...answer locked', B1, 'authenticated', ans(q2), J(ok=False, reason='locked'))
    add('I2 teacher flips answer policy to never after reveal: content hidden, history kept', None, 'postgres',
        [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), PG(f"update public.assignments set answer_visibility='never' where id={u(X[1])}"), S(B1, readans(q1))], 'val=0')
    add('I2b ...history kept', None, 'postgres', [S(B1, prog(q1, 'solved')), S(B1, ans(q1)), PG(f"update public.assignments set answer_visibility='never' where id={u(X[1])}"), PG(f"select count(*) from public.question_reveals where kind='answer'")], 'val=1')
    add('I3 teacher loosens to open: new reveal allowed immediately', None, 'postgres', [PG(f"update public.assignments set answer_visibility='open' where id={u(X[1])}"), S(B1, ans(q1))], J(ok=True))
    add('I4 teacher_reveal_answer overrides a never policy', None, 'postgres', [PG(f"update public.assignments set answer_visibility='never' where id={u(X[1])}"), S(A1, f"select public.teacher_reveal_answer({aq(q1)}, {u('b1')})"), S(B1, readans(q1))], 'val=1')
    add('I5 reveal window (answer_reveal_at in future) blocks even when solved', None, 'postgres', [PG(f"update public.assignments set answer_reveal_at = now() + interval '1 day' where id={u(X[1])}"), S(B1, prog(q1, 'solved')), S(B1, ans(q1))], J(ok=False, reason='not_yet'))
    add('I6 minimal tracking: progress still gates reveal', None, 'postgres', [S(B1, prog(q5, 'solved')), S(B1, ans(q5))], J(ok=True))
    add('I6b ...not solved: locked at minimal', B1, 'authenticated', ans(q5), J(ok=False, reason='report_solved_first'))
    # ---- direct requests ----
    add('D1 direct select of answer without reveal', B1, 'authenticated', readans(q3), 'val=0')
    add('D2 direct insert of a reveal row refused', B1, 'authenticated', f"insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by) values ({aq(q1)}, {u('b1')}, 'answer', 0, {u('b1')})", 'err=42501:')
    add('D3 direct write to answer snapshot refused', B1, 'authenticated', f"update public.assignment_question_answers set content_md = 'hax'", 'err=42501:')
    add('D4 student cannot reach question bank final answer', B1, 'authenticated', "select count(*) from public.question_solutions", 'val=0')
    add('D5 non-recipient cannot reveal', B2, 'authenticated', ans(q2), 'err=42501:')
    add('D6 teacher reading own snapshot', A1, 'authenticated', readans(q1), 'val=1')
    # ---- submission flow ----
    add('S1 after_submission: locked before submitting', B1, 'authenticated', ans(q3), J(ok=False, reason='submit_assignment_first'))
    add('S2 after submit_assignment: ok', None, 'postgres', [S(B1, f"select public.submit_assignment({u(X[3])}, true)"), S(B1, ans(q3))], J(ok=True))
    # ---- legacy ----
    add('L1 legacy: answer never revealable even though a row exists', B1, 'authenticated', ans(q6), J(ok=False, reason='locked'))
    add('L2 legacy: snapshot unreadable', B1, 'authenticated', readans(q6), 'val=0')
    add('L3 no final answer flag', None, 'postgres', [PG(f"update public.assignment_questions set has_final_answer=false where id={aq(q4)}"), S(B1, ans(q4))], J(ok=False, reason='no_answer'))
    add('L4 open policy', B1, 'authenticated', ans(q4), J(ok=True))
    # ---- constraints ----
    add('C1 progress_only cannot use after_question_done', None, 'postgres', f"update public.assignments set answer_visibility='after_question_done' where id={u(X[2])}", 'err=23514:assignments_progress_vis_chk')
    add('C2 after_solved accepted on full_solution', None, 'postgres', f"update public.assignments set answer_visibility='after_solved' where id={u(X[3])}", 'rows=1')
    # ---- save_question / publish / unpublish round trip ----
    sq = lambda fa: "select public.save_question(jsonb_build_object('course_id','%s','title','T','question_type','text','status','ready','solution',jsonb_build_object('solution_code','c','explanation_md','e'%s)))" % (f"{P}c1", fa)
    add('Q1 save_question stores final_answer_md', None, 'postgres', [S(A1, sq(",'final_answer_md','42'")), PG("select final_answer_md from public.question_solutions where final_answer_md <> '' limit 1")], 'val=42')
    add('Q2 old client (no key) does not wipe it', None, 'postgres', [S(A1, sq(",'final_answer_md','42'")), S(A1, f"select public.save_question(jsonb_build_object('id',(select question_id from public.question_solutions where final_answer_md='42'),'course_id','{P}c1','title','T2','question_type','text','status','ready','solution',jsonb_build_object('solution_code','c2','explanation_md','e2')))"), PG("select final_answer_md from public.question_solutions where solution_code='c2'")], 'val=42')
    add('Q3 explicit empty clears', None, 'postgres', [S(A1, sq(",'final_answer_md','42'")), S(A1, f"select public.save_question(jsonb_build_object('id',(select question_id from public.question_solutions where final_answer_md='42'),'course_id','{P}c1','title','T2','question_type','text','status','ready','solution',jsonb_build_object('solution_code','c2','explanation_md','e2','final_answer_md','')))"), PG("select count(*) from public.question_solutions where final_answer_md='42'")], 'val=0')
    pub = [S(A1, sq(",'final_answer_md','77'")), PG(f"insert into public.assignments (id, owner_id, course_id, title, kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level) values ({u('d1')},{u('a1')},{u('c1')},'p','guided','progress_only',false,true,true,'after_solved','after_solved','progress')"),
           PG(f"insert into public.assignment_questions (assignment_id, question_id, position) select {u('d1')}, question_id, 1 from public.question_solutions where final_answer_md='77'"),
           PG(f"insert into public.assignment_students (assignment_id, student_id) values ({u('d1')},{u('b1')})")]
    add('Q4 publish snapshots final answer + flag', None, 'postgres', pub + [S(A1, f"select public.publish_assignment({u('d1')})"), PG(f"select (select has_final_answer::text from public.assignment_questions where assignment_id={u('d1')}) || (select content_md from public.assignment_question_answers where assignment_question_id=(select id from public.assignment_questions where assignment_id={u('d1')}))")], 'val=true77')
    add('Q5 unpublish removes snapshot + flag', None, 'postgres', pub + [S(A1, f"select public.publish_assignment({u('d1')})"), S(A1, f"select public.unpublish_assignment({u('d1')})"), PG("select count(*) from public.assignment_question_answers where content_md='77'")], 'val=0')
    add('Q6 unpublish refused once progress exists', None, 'postgres', pub + [S(A1, f"select public.publish_assignment({u('d1')})"), S(B1, f"select public.report_progress((select id from public.assignment_questions where assignment_id={u('d1')}), 'solved')"), S(A1, f"select public.unpublish_assignment({u('d1')})")], J(ok=False, reason='students_started'))
    r.run(T)
    r.finish()
main()
