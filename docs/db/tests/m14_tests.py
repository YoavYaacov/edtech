"""Local tests for M14 (import of hevanti-questions files). Runs against the LOCAL replica only.
Build first (without M14):  STOP_BEFORE=20261216000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m14_tests.py"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

MIG = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations', '20261216000100_question_import_batches.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final', 'M14_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1 = (f'{P}{x}' for x in ('a1', 'a2', 'b1'))
BATCH, BATCH2 = f'{P}e1', f'{P}e2'
SHA = 'a' * 64
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def J(**k): return 'json=' + json.dumps(k)
def lit(o): return "'" + json.dumps(o, ensure_ascii=False).replace("'", "''") + "'::jsonb"

Q = {"course_id": f"{P}c1", "title": "שאלה מיובאת", "body_md": "גוף", "question_type": "text", "difficulty": "basic",
     "tags": ["ייבוא"], "topic_ids": [f"{P}d1"], "hints": [{"level": 1, "content_md": "רמז"}],
     "solution": {"final_answer_md": "42", "explanation_md": "הסבר", "solution_code": ""}, "teacher_notes": "", "status": "ready"}
PARTS = [{"label": "", "body_md": "סעיף א", "points": 5, "hints": [], "solution": {"final_answer_md": "1"}},
         {"label": "", "body_md": "סעיף ב", "hints": [], "solution": {"final_answer_md": "2"}}]
START = lambda b=BATCH: f"select public.start_question_import_batch('{b}', 'קובץ', '[{{\"name\":\"f.json\"}}]'::jsonb, 2)"
def ITEM(ref='q1', q=Q, parts=PARTS, b=BATCH, sha=SHA):
    return f"select public.import_question_item('{b}', '{sha}', '{ref}', {lit(q)}, {lit(parts) if parts is not None else 'null'})"
FINISH = f"select public.finish_question_import_batch('{BATCH}')"
UNDO = f"select public.undo_question_import_batch('{BATCH}')"
RESTORE = f"select public.restore_question_import_batch('{BATCH}')"
QID = f"(select question_id from public.question_import_items where item_key = '{SHA}:q1')"

def build(r):
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2'),({u('c3')},{u('a1')},'c3');
    insert into public.topics (id, course_id, title) values ({u('d1')},{u('c1')},'t1'),({u('d2')},{u('c2')},'t2'),({u('d3')},{u('c3')},'t3');
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- batch ----------
    t('B1 teacher opens a batch', A1, 'authenticated', START(), J(ok=True, status='importing'))
    t('B2 opening again is a no-op', None, 'postgres', [S(A1, START()), S(A1, START()), PG("select count(*) from public.question_import_batches")], 'val=1')
    t('B3 student cannot open a batch', B1, 'authenticated', START(), 'err=42501:')
    t('B4 anon cannot call', None, 'postgres', [('anon', None, START())], 'err=42501:')
    t('B5 other teacher cannot see or reuse the batch id', None, 'postgres', [S(A1, START()), S(A2, START())], J(ok=False, reason='not_found'))
    t('B6 other teacher sees no batch rows', None, 'postgres', [S(A1, START()), S(A2, "select * from public.question_import_batches")], 'rows=0')
    t('B7 owner_id cannot be set by the client', A1, 'authenticated', f"insert into public.question_import_batches (id, owner_id) values ('{BATCH}', '{A2}')", 'err=42501:')
    # ---------- items ----------
    t('I1 import one question with parts', None, 'postgres', [S(A1, START()), S(A1, ITEM())], J(ok=True, existing=False, images=0))
    t('I2 saved as draft with topic, hint, final answer and 2 parts', None, 'postgres', [S(A1, START()), S(A1, ITEM()),
        PG(f"select q.status || '/' || q.question_type || '/' || (select count(*) from public.question_topics where question_id = q.id) || '/' || (select count(*) from public.question_hints where question_id = q.id) || '/' || (select final_answer_md from public.question_solutions where question_id = q.id) || '/' || (select count(*) from public.question_parts where question_id = q.id) from public.questions q where q.id = {QID}")],
        'val=draft/text/1/1/42/2')
    t('I3 second call for the same item returns the same question', None, 'postgres', [S(A1, START()), S(A1, ITEM()), S(A1, ITEM())], J(ok=True, existing=True))
    t('I4 second call writes nothing', None, 'postgres', [S(A1, START()), S(A1, ITEM()), S(A1, ITEM()), PG("select (select count(*) from public.questions) || '/' || (select count(*) from public.question_parts)")], 'val=1/2')
    t('I5 same ref from another file is a separate question', None, 'postgres', [S(A1, START()), S(A1, ITEM()), S(A1, ITEM(sha='b' * 64)), PG("select count(*) from public.questions")], 'val=2')
    t('I6 topic of another teacher refused', None, 'postgres', [S(A1, START()), S(A1, ITEM(q={**Q, "topic_ids": [f"{P}d2"]}))], J(ok=False, reason='bad_topic'))
    t('I7 topic of another own course refused', None, 'postgres', [S(A1, START()), S(A1, ITEM(q={**Q, "topic_ids": [f"{P}d3"]}))], J(ok=False, reason='bad_topic'))
    t('I8 course of another teacher refused by RLS', None, 'postgres', [S(A1, START()), S(A1, ITEM(q={**Q, "course_id": f"{P}c2", "topic_ids": []}))], 'err=42501:')
    t('I9 too many parts: the call fails', None, 'postgres', [S(A1, START()), S(A1, ITEM(parts=[{"body_md": str(i)} for i in range(27)]))], 'err=22023:Parts refused')
    t('I10 nothing left after a failed item', None, 'postgres', [S(A1, START()),
        PG("savepoint y"), PG("set local role authenticated"), PG(f"select set_config('request.jwt.claim.sub', '{A1}', true)"),
        PG("do $$ begin perform public.import_question_item('" + BATCH + "', '" + SHA + "', 'zz', " + lit(Q) + ", " + lit([{"body_md": str(i)} for i in range(27)]) + "); exception when others then null; end $$"),
        PG("reset role"), PG("select (select count(*) from public.questions) || '/' || (select count(*) from public.question_import_items)")], 'val=0/0')
    t('I11 part with an id refused', None, 'postgres', [S(A1, START()), S(A1, ITEM(parts=[{"id": f"{P}f9", "body_md": "x"}]))], J(ok=False, reason='bad_input'))
    t('I12 bad ref refused', None, 'postgres', [S(A1, START()), S(A1, ITEM(ref='a b'))], J(ok=False, reason='bad_input'))
    t('I13 other teacher cannot write into the batch', None, 'postgres', [S(A1, START()), S(A2, ITEM(q={**Q, "course_id": f"{P}c2", "topic_ids": []}))], J(ok=False, reason='not_found'))
    t('I14 no parts = plain question', None, 'postgres', [S(A1, START()), S(A1, ITEM(parts=None)), PG("select count(*) from public.question_parts")], 'val=0')
    t('I15 direct insert of an item row refused (no matching batch)', None, 'postgres', [S(A1, START()), S(A1, ITEM()),
        S(A2, f"insert into public.question_import_items (batch_id, item_key, question_id, file_sha256, ref) values ('{BATCH}', 'x', {QID}, '{SHA}', 'x')")], 'err=42501:')
    t('I16 closed batch refuses new items', None, 'postgres', [S(A1, START()), S(A1, FINISH), S(A1, ITEM())], J(ok=False, reason='closed'))
    t('I17 student sees no items', None, 'postgres', [S(A1, START()), S(A1, ITEM()), S(B1, "select * from public.question_import_items")], 'rows=0')
    t('I18 a question in a batch cannot be deleted (FK restrict)', None, 'postgres', [S(A1, START()), S(A1, ITEM()), PG(f"delete from public.questions where id = {QID}")], 'err=23503:')
    # ---------- finish / undo / restore ----------
    t('F1 finish counts items', None, 'postgres', [S(A1, START()), S(A1, ITEM()), S(A1, FINISH)], J(ok=True, status='done', count=1))
    t('F2 finish twice is a no-op', None, 'postgres', [S(A1, START()), S(A1, FINISH), S(A1, FINISH)], J(ok=True, status='done'))
    used_setup = [S(A1, START()), S(A1, ITEM()), S(A1, ITEM(ref='q2', parts=None)), S(A1, FINISH),
        PG(f"insert into public.assignments (id, owner_id, course_id, title) values ({u('91')},'{A1}',{u('c1')},'g')"),
        PG(f"insert into public.assignment_questions (assignment_id, question_id, position) values ({u('91')}, {QID}, 1)")]
    t('U1 undo archives only the unused question', None, 'postgres', used_setup + [S(A1, UNDO),
        PG("select string_agg(status, ',' order by status) from public.questions")], 'val=archived,draft')
    t('U2 undo report lists the used question', None, 'postgres', used_setup + [S(A1, f"select (({UNDO[7:]}) -> 'in_use' ->> 0)::uuid = {QID}")], 'val=True')
    t('U3 undo counts', None, 'postgres', used_setup + [S(A1, f"select jsonb_array_length(u -> 'archived') || '/' || jsonb_array_length(u -> 'in_use') from {UNDO[7:]} u")], 'val=1/1')
    t('U4 undo twice returns the same report', None, 'postgres', used_setup + [S(A1, UNDO), S(A1, f"select (u ->> 'already') || '/' || jsonb_array_length(u -> 'archived') from {UNDO[7:]} u")], 'val=true/1')
    t('U5 other teacher cannot undo', None, 'postgres', used_setup + [S(A2, UNDO)], J(ok=False, reason='not_found'))
    t('U6 undo deletes nothing', None, 'postgres', used_setup + [S(A1, UNDO), PG("select (select count(*) from public.questions) || '/' || (select count(*) from public.question_parts)")], 'val=2/2')
    t('R1 restore brings archived back to draft', None, 'postgres', used_setup + [S(A1, UNDO), S(A1, RESTORE)], J(ok=True, restored=1))
    t('R2 after restore all are draft', None, 'postgres', used_setup + [S(A1, UNDO), S(A1, RESTORE), PG("select string_agg(distinct status, ',') from public.questions")], 'val=draft')
    t('R3 restore without undo refused', None, 'postgres', used_setup + [S(A1, RESTORE)], J(ok=False, reason='not_undone'))
    t('R4 restore leaves a question the teacher re-archived... only those undo archived', None, 'postgres', used_setup + [
        PG(f"update public.questions set status = 'archived' where id <> {QID}"), S(A1, UNDO), S(A1, RESTORE)], J(ok=True, restored=0))
    t('L1 ledger row', None, 'postgres', "select name from private.applied_migrations where version = '20261216000100'", 'val=question_import_batches')
    r.run(T)
    # rollback file leaves nothing behind
    r.run([('RB1 rollback removes all objects', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from pg_class where relname like 'question_import_%') + (select count(*) from pg_proc where proname like '%question_import%' or proname = 'import_item_result') + (select count(*) from private.applied_migrations where version = '20261216000100')")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
