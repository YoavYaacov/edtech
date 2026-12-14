"""Local tests for M6ב (enforcement of assignment settings). Needs M5א-1/2 (already in the replica) + M6א. Run: python3 -I docs/db/tests/m6b_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, B1, B2 = (f'{P}{x}' for x in ('a1', 'b1', 'b2'))
G = {i: f'6{h}' for i, h in zip(range(1, 11), '123456789a')}   # assignments g1..g10
Q = {i: f'7{h}' for i, h in zip(range(1, 11), '123456789a')}   # their single question
def q(i): return u(Q[i])
def hint(i): return f"select public.reveal_hint({q(i)})"
def sol(i): return f"select public.reveal_solution({q(i)})"
def save(i, t='x'): return f"select public.save_answer({q(i)}, '{t}')"
def submit_q(i): return f"select public.submit_answer({q(i)})"
def submit_a(i): return f"select public.submit_assignment({u(G[i])}, true)"
S = lambda role_uid, sql: ('authenticated', role_uid, sql)
PG = lambda sql: ('postgres', None, sql)

def build(r, with_m6b=True):
    files = ['M5b_migration.sql', 'M6a_migration.sql', 'M13_migration.sql'] + (['M6b_migration.sql'] if with_m6b else [])
    r.apply(*(os.path.join(ROOT, f) for f in files))
    cols = "kind, response_mode, submission_required, hints_enabled, hints_staged, answer_visibility, solution_visibility, tracking_level"
    def asg(i, title, kind, sub, he, hs, av, sv): return f"({u(G[i])},{u('a1')},{u('c1')},'{title}','{kind}','final_answer',{sub},{he},{hs},'{av}','{sv}','progress')"
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id = {u('a1')};
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.teacher_students (teacher_id, student_id, status) values ({u('a1')},{u('b1')},'active'),({u('a1')},{u('b2')},'active');
    insert into public.questions (id, owner_id, course_id, title, status, question_type) values ({u('f1')},{u('a1')},{u('c1')},'Q','ready','text');
    insert into public.assignments (id, owner_id, course_id, title, {cols}) values
      {asg(1,'sub','submission','true','true','true','after_submission','after_submission')},
      {asg(2,'g-qdone','guided','false','true','true','after_question_done','after_question_done')},
      {asg(3,'free-nohints','free','false','false','false','open','open')},
      {asg(4,'g-never','guided','false','true','false','never','never')},
      {asg(5,'g-future','guided','false','true','true','open','open')},
      {asg(6,'g-past','guided','false','true','true','open','open')},
      {asg(7,'sub-nolate','submission','true','true','true','after_submission','after_submission')},
      {asg(8,'sub-late','submission','true','true','true','after_submission','after_submission')},
      {asg(10,'sub-qdone','submission','true','true','true','after_question_done','after_question_done')};
    insert into public.assignments (id, owner_id, course_id, title) values ({u(G[9])},{u('a1')},{u('c1')},'legacy');
    update public.assignments set solution_reveal_at = now() + interval '1 day' where id = {u(G[5])};
    update public.assignments set solution_reveal_at = now() - interval '1 day' where id = {u(G[6])};
    update public.assignments set due_at = now() - interval '1 day', allow_late_submission = false where id = {u(G[7])};
    update public.assignments set due_at = now() - interval '1 day' where id = {u(G[8])};
    insert into public.assignment_questions (id, assignment_id, question_id, position, hint_policy, solution_policy, has_solution, hint_count)
      select ('{P}' || n)::uuid, ('{P}' || a)::uuid, {u('f1')}, 1, 'on_request', 'after_submit', true, 2
      from (values {",".join(f"('{Q[i]}','{G[i]}')" for i in range(1, 11))}) v(n, a);
    insert into public.assignment_students (assignment_id, student_id) select id, {u('b1')} from public.assignments;
    insert into public.assignment_students (assignment_id, student_id) values ({u(G[2])}, {u('b2')});
    insert into public.assignment_question_hints (assignment_question_id, level, content_md) select id, l, 'H' || l from public.assignment_questions, generate_series(1,2) l;
    insert into public.assignment_question_solutions (assignment_question_id, solution_code, explanation_md) select id, 'c', 'e' from public.assignment_questions;
    update public.assignments set status = 'published', published_at = now();
    """)

def runbook():
    r = Runner(); build(r); T = []
    add = lambda *a: T.append(a)
    ok = lambda *a: 'json=' + __import__('json').dumps(dict(a[0]))
    # ---------- writes ----------
    add('W1 submission, not yet submitted: save works', B1, 'authenticated', save(1), 'rows=1')
    add('W2 after submit_assignment: save refused (RLS)', None, 'postgres', [S(B1, submit_a(1)), S(B1, save(1))], 'err=42501:')
    add('W2b ...direct insert refused too', None, 'postgres', [S(B1, submit_a(1)), S(B1, f"insert into public.answers (assignment_question_id, student_id, content) values ({q(1)}, {u('b1')}, 'k')")], 'err=42501:new row violates row-level security')
    add('W3 after submit_assignment: submit_answer says closed_for_work', None, 'postgres', [S(B1, save(1)), S(B1, submit_a(1)), S(B1, submit_q(1))], 'json={"ok": false, "reason": "closed_for_work"}')
    add('W4 guided: never locked, even after answering', None, 'postgres', [S(B1, save(2)), S(B1, submit_q(2)), S(B1, sol(2))], 'json={"ok": true}')
    add('W5 legacy unaffected', B1, 'authenticated', save(9), 'rows=1')
    add('W6 past due, late NOT allowed: save refused', B1, 'authenticated', save(7), 'err=42501:')
    add('W6b past due, late allowed: save works', B1, 'authenticated', save(8), 'rows=1')
    add('W6c past due, late not allowed: submit_answer refused', B1, 'authenticated', submit_q(7), 'json={"ok": false, "reason": "closed_for_work"}')
    add('W7 submitting the assignment is still allowed past due when late is allowed', B1, 'authenticated', submit_a(8), 'json={"ok": true}')
    # ---------- hints ----------
    add('H1 hints disabled', B1, 'authenticated', hint(3), 'json={"ok": false, "reason": "hints_disabled"}')
    add('H2 staged: 1st hint', B1, 'authenticated', hint(2), 'json={"ok": true, "level": 1}')
    add('H2b staged: 2nd hint', None, 'postgres', [S(B1, hint(2)), S(B1, hint(2))], 'json={"ok": true, "level": 2}')
    add('H2c staged: no more after the last', None, 'postgres', [S(B1, hint(2)), S(B1, hint(2)), S(B1, hint(2))], 'json={"ok": false, "reason": "no_more_hints"}')
    add('H3 not staged: one request reveals all', B1, 'authenticated', hint(4), 'json={"ok": true, "level": 2, "all": true}')
    add('H3b not staged: all rows really revealed', B1, 'authenticated', [S(B1, hint(4)), S(B1, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(4)}")], 'val=2')
    add('H4 legacy hints unchanged: staged one by one', None, 'postgres', [S(B1, hint(9)), S(B1, hint(9))], 'json={"ok": true, "level": 2}')
    add('H5 history is not permission: hints hidden after the teacher disables them', None, 'postgres',
        [S(B1, hint(2)), PG(f"update public.assignments set hints_enabled=false, hints_staged=false where id={u(G[2])}"), S(B1, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(2)}")], 'val=0')
    add('H5b ...but a hint the TEACHER revealed stays visible', None, 'postgres',
        [S(B1, hint(2)), PG(f"update public.assignments set hints_enabled=false, hints_staged=false where id={u(G[2])}"),
         PG(f"insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by) values ({q(2)}, {u('b1')}, 'hint', 2, {u('a1')})"),
         S(B1, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(2)}")], 'val=1')
    add('H6 legacy: hint history stays visible', None, 'postgres', [S(B1, hint(9)), S(B1, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(9)}")], 'val=1')
    add('H7 another student sees none of my hints', None, 'postgres', [S(B1, hint(2)), S(B2, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(2)}")], 'val=0')
    # ---------- solutions ----------
    add('G1 never', B1, 'authenticated', sol(4), 'json={"ok": false, "reason": "locked"}')
    add('G2 open: no answer needed', B1, 'authenticated', sol(3), 'json={"ok": true}')
    add('G3 after question done: no submitted answer', B1, 'authenticated', sol(2), 'json={"ok": false, "reason": "submit_first"}')
    add('G3b ...with a submitted answer', None, 'postgres', [S(B1, save(2)), S(B1, submit_q(2)), S(B1, sol(2))], 'json={"ok": true}')
    add('G4 after assignment submission: not yet submitted', B1, 'authenticated', sol(1), 'json={"ok": false, "reason": "submit_assignment_first"}')
    add('G4b ...after submit_assignment (no per-question submit needed)', None, 'postgres', [S(B1, submit_a(1)), S(B1, sol(1))], 'json={"ok": true}')
    add('G5 reveal date in the future', B1, 'authenticated', sol(5), 'json={"ok": false, "reason": "not_yet"}')
    add('G5b reveal date in the past', B1, 'authenticated', sol(6), 'json={"ok": true}')
    add('G6 legacy: locked before a submitted answer', B1, 'authenticated', sol(9), 'json={"ok": false, "reason": "submit_first"}')
    add('G6b legacy: open after a submitted answer', None, 'postgres', [S(B1, save(9)), S(B1, submit_q(9)), S(B1, sol(9))], 'json={"ok": true}')
    add('G7 non-recipient (b2 is not a recipient of g3)', B2, 'authenticated', sol(3), 'err=42501:Not allowed')
    add('G8 teacher is not a recipient', A1, 'authenticated', sol(3), 'err=42501:Not allowed')
    add('G9 anonymous', None, 'anon', sol(3), 'err=42501:permission denied')
    add('R1 solution unreadable before a reveal', B1, 'authenticated', f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(3)}", 'val=0')
    add('R2 solution readable after a reveal', None, 'postgres', [S(B1, sol(3)), S(B1, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(3)}")], 'val=1')
    add('R3 history is not permission: unreadable once the teacher closes it', None, 'postgres',
        [S(B1, sol(3)), PG(f"update public.assignments set solution_visibility='never' where id={u(G[3])}"), S(B1, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(3)}")], 'val=0')
    add('R3b ...a solution the TEACHER revealed stays readable', None, 'postgres',
        [PG(f"update public.assignments set solution_visibility='never' where id={u(G[3])}"),
         PG(f"insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by) values ({q(3)}, {u('b1')}, 'solution', 0, {u('a1')})"),
         S(B1, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(3)}")], 'val=1')
    add('R4 legacy: a revealed solution stays readable', None, 'postgres', [S(B1, save(9)), S(B1, submit_q(9)), S(B1, sol(9)), S(B1, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(9)}")], 'val=1')
    add('R5 another student cannot read my revealed solution (A7c)', None, 'postgres', [S(B1, sol(2)) if False else S(B1, f"select 1"), PG(f"insert into public.question_reveals (assignment_question_id, student_id, kind, level, revealed_by) values ({q(2)}, {u('b1')}, 'solution', 0, {u('b1')})"), S(B2, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(2)}")], 'val=0')
    add("R6 another student's answer is invisible", None, 'postgres', [S(B1, save(2)), S(B2, f"select count(*) from public.answers where assignment_question_id={q(2)}")], 'val=0')
    add("R7 student cannot save into another student's question (not a recipient)", B2, 'authenticated', save(3), 'err=42501:')
    # ---------- privileges ----------
    add('P1 the two core helpers (student parameter) are not executable by users', None, 'postgres',
        "select string_agg(has_function_privilege(r, f, 'execute')::text, ',') from (values ('anon'),('authenticated')) a(r), (values ('private.reveal_gate(uuid,uuid,text)'),('private.assignment_open_for_work(uuid,uuid)')) b(f)", 'val=false,false,false,false')
    add('P2 policy helpers are executable by authenticated only', None, 'postgres',
        "select has_function_privilege('authenticated','private.my_reveal_gate(uuid,text)','execute')::text || has_function_privilege('anon','private.my_reveal_gate(uuid,text)','execute')::text || has_function_privilege('authenticated','private.hints_allowed(uuid)','execute')::text || has_function_privilege('anon','private.teacher_revealed(uuid,text,smallint)','execute')::text", 'val=truefalsetruefalse')
    add('P3 public functions keep their execute rights (authenticated yes, anon no)', None, 'postgres',
        "select string_agg(has_function_privilege('authenticated', f, 'execute')::text || has_function_privilege('anon', f, 'execute')::text, ',') from (values ('public.reveal_hint(uuid)'),('public.reveal_solution(uuid)'),('public.submit_answer(uuid)')) b(f)", 'val=truefalse,truefalse,truefalse')
    import re as _re
    m5a3 = _re.sub(r'(?im)^\s*(begin|commit);\s*$', '', open(os.path.join(ROOT, 'M5a3_enable_writes.sql'), encoding='utf-8').read())
    add('E1 M5a3 gate passes once M6a, M13 and M6b are applied', None, 'postgres', m5a3, 'rows=1')
    add('E2 M5a3 gate refuses without M6b', None, 'postgres', [PG("delete from private.applied_migrations where version = '20261209000500'"), PG(m5a3)], 'err=P0001:M5a3 requires M6a, M13 and M6b')
    add('E4 M5a3 gate refuses without M13 (ledger)', None, 'postgres', [PG("delete from private.applied_migrations where version = '20261209000450'"), PG(m5a3)], 'err=P0001:M5a3 requires M6a, M13 and M6b')
    add('E5 M5a3 gate refuses when an object is missing even if the ledger says applied', None, 'postgres', [PG("drop function public.reveal_answer(uuid)"), PG(m5a3)], 'err=P0001:M5a3 blocked: missing infrastructure: reveal_answer')
    add('E3 M5a3 gate refuses without M6a', None, 'postgres', [PG("delete from private.applied_migrations where version = '20261209000400'"), PG(m5a3)], 'err=P0001:M5a3 requires M6a, M13 and M6b')
    r.run(T); r.c.rollback(); return r

# ---------- legacy parity: the same battery on a legacy assignment, before and after M6ב, must give identical results ----------
def trace(with_m6b):
    r = Runner(); build(r, with_m6b); out = []
    steps = [S(B1, hint(9)), S(B1, hint(9)), S(B1, hint(9)), S(B1, sol(9)), S(B1, save(9, 'a')), S(B1, submit_q(9)), S(B1, submit_q(9)), S(B1, save(9, 'b')),
             S(B1, sol(9)), S(B1, f"select count(*) from public.assignment_question_hints where assignment_question_id={q(9)}"),
             S(B1, f"select count(*) from public.assignment_question_solutions where assignment_question_id={q(9)}"), S(B2, sol(9)), ('anon', None, sol(9))]
    for role, uid, sql in steps:
        r.cur.execute('savepoint s')
        try:
            r.cur.execute('reset role'); r.cur.execute(f'set local role {role}'); r.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid or '',))
            r.cur.execute(sql); out.append(('ok', __import__('re').sub(r'datetime\.datetime\([^)]*\)\)?', 'TS', str(r.cur.fetchall()))))
            r.cur.execute('release savepoint s')
        except Exception as e:
            out.append(('err', getattr(e, 'pgcode', ''), e.diag.message_primary if hasattr(e, 'diag') else str(e))); r.cur.execute('rollback to savepoint s')
    r.c.rollback(); return out

if __name__ == '__main__':
    r = runbook()
    a, b = trace(False), trace(True)
    r.passed += 1 if a == b else 0
    if a != b:
        r.failed.append(('LEGACY-PARITY', 'identical before/after M6b', [(x, y) for x, y in zip(a, b) if x != y]))
    r.finish()
