"""Local tests for M18 (answer_activity v2 counters + answer_snapshots). Runs against the LOCAL replica only.
Build first (without M18):  STOP_BEFORE=20261228000200 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m18_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261228000200_answer_activity_v2.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261228000200_answer_activity_v2_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
AQ, AQ_DRAFT = f'{P}e1', f'{P}e2'
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def V2(aq=AQ, opened='false', active=10, pastes=0, chars=0, mx=0, typed=0, q=0, app=0, ec=0, ech=0, emax=0, kept='null', rc=0, rmax=0):
    return f"select public.record_answer_activity_v2('{aq}', {opened}, {active}, {pastes}, {chars}, {mx}, {typed}, {q}, {app}, {ec}, {ech}, {emax}, {kept}, {rc}, {rmax})"
ROW = f"select concat_ws('/', active_seconds, paste_count, typed_chars, q_paste_chars, app_paste_chars, ext_paste_count, ext_pasted_chars, ext_max_paste_chars, ext_kept_chars, return_paste_count, return_paste_max_chars) from public.answer_activity where assignment_question_id = '{AQ}' and student_id = '{S1}'"
def SNAP(c, aq=AQ): return f"select public.record_answer_snapshot('{aq}', '{c}')->>'skipped'"
NSNAP = f"select count(*) from public.answer_snapshots where student_id = '{S1}'"

def build(r):
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1');
    insert into public.questions (id, course_id, owner_id, title, body_md, question_type) values ({u('d1')},{u('c1')},{u('a1')},'q','b','text');
    insert into public.assignments (id, owner_id, course_id, title, status) values ({u('91')},{u('a1')},{u('c1')},'pub','published'),({u('92')},{u('a1')},{u('c1')},'draft','draft');
    insert into public.assignment_questions (id, assignment_id, question_id, position, title, body_md, question_type)
      values ({u('e1')},{u('91')},{u('d1')},1,'q','b','text'),({u('e2')},{u('92')},{u('d1')},1,'q','b','text');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')});
    insert into public.assignment_students (assignment_id, student_id) values ({u('91')},{u('b1')}),({u('92')},{u('b1')});
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    t('A1 opening creates the row with zeros', None, 'postgres', [S(S1, V2(opened='true', active=0)), PG(ROW)], 'val=0/0/0/0/0/0/0/0/0/0/0')
    t('A2 increments add up, max kept, kept = latest', None, 'postgres', [
        S(S1, V2(active=60, pastes=2, chars=90, mx=60, typed=100, q=30, ec=1, ech=60, emax=60, kept=60, rc=1, rmax=60)),
        S(S1, V2(active=30, pastes=1, chars=20, mx=20, typed=50, app=20, kept=40)), PG(ROW)], 'val=90/3/150/30/20/1/60/60/40/1/60')
    t('A3 null kept leaves the value', None, 'postgres', [S(S1, V2(kept=70, ech=70, ec=1, emax=70)), S(S1, V2(typed=5)), PG(ROW)], 'val=20/0/5/0/0/1/70/70/70/0/0')
    t('A4 one call is clamped', None, 'postgres', [S(S1, V2(active=99999, typed=999999, ec=999, ech=9999999, emax=9999999, kept=9999999, rc=999, rmax=9999999)), PG(ROW)],
        'val=120/0/50000/0/0/50/200000/200000/200000/50/200000')
    t('A5 negatives count as 0', None, 'postgres', [S(S1, V2(opened='true', active=-1, typed=-5, q=-1, kept=-3)), PG(ROW)], 'val=0/0/0/0/0/0/0/0/0/0/0')
    t('A6 old v1 function still works on the same row', None, 'postgres', [S(S1, f"select public.record_answer_activity('{AQ}', false, 10, 1, 5, 5)"), S(S1, V2(typed=7)), PG(ROW)], 'val=20/1/7/0/0/0/0/0/0/0/0')
    t('B1 a student not assigned cannot report', S2, 'authenticated', V2(), 'err=42501:')
    t('B2 teacher cannot report', T1, 'authenticated', V2(), 'err=42501:')
    t('B3 unpublished assignment: not allowed', S1, 'authenticated', V2(aq=AQ_DRAFT), 'err=42501:')
    t('B4 anon cannot call', None, 'postgres', [('anon', None, V2())], 'err=42501:')
    t('B5 submitted answer: nothing more counted', None, 'postgres', [S(S1, V2(typed=20)),
        PG(f"insert into public.answers (assignment_question_id, student_id, content, status) values ('{AQ}', '{S1}', 'x', 'submitted')"),
        S(S1, V2(typed=20)), PG(ROW)], 'val=10/0/20/0/0/0/0/0/0/0/0')
    t('B6 gate helper not callable by students', S1, 'authenticated', f"select private.activity_gate('{AQ}', '{S1}')", 'err=42501:')
    t('S1 first snapshot stored', None, 'postgres', [S(S1, SNAP('int a;')), PG(NSNAP)], 'val=1')
    t('S2 same content skipped', None, 'postgres', [S(S1, SNAP('a')), S(S1, SNAP('a'))], 'val=same')
    t('S3 within 20 s skipped', None, 'postgres', [S(S1, SNAP('a')), S(S1, SNAP('b'))], 'val=too_soon')
    t('S4 after 20 s a changed text is stored', None, 'postgres', [S(S1, SNAP('a')),
        PG("update public.answer_snapshots set taken_at = now() - interval '1 minute'"), S(S1, SNAP('b')), PG(NSNAP)], 'val=2')
    t('S5 cap at 300', None, 'postgres', [PG(f"insert into public.answer_snapshots (assignment_question_id, student_id, taken_at, content) select '{AQ}', '{S1}', now() - interval '1 day', g::text from generate_series(1,300) g"),
        S(S1, SNAP('new'))], 'val=cap')
    t('S6 content cut to 20000', None, 'postgres', [S(S1, f"select public.record_answer_snapshot('{AQ}', repeat('x', 25000))"), PG("select max(length(content)) from public.answer_snapshots")], 'val=20000')
    t('S7 not assigned student cannot snapshot', S2, 'authenticated', SNAP('a'), 'err=42501:')
    t('S8 submitted answer: no snapshot', None, 'postgres', [PG(f"insert into public.answers (assignment_question_id, student_id, content, status) values ('{AQ}', '{S1}', 'x', 'submitted')"),
        S(S1, f"select public.record_answer_snapshot('{AQ}', 'zz')->>'reason'")], 'val=already_submitted')
    t('C1 owner teacher reads snapshots', None, 'postgres', [S(S1, SNAP('a')), S(T1, "select count(*) from public.answer_snapshots")], 'val=1')
    t('C2 other teacher reads nothing', None, 'postgres', [S(S1, SNAP('a')), S(T2, "select count(*) from public.answer_snapshots")], 'val=0')
    t('C3 student cannot read snapshots', None, 'postgres', [S(S1, SNAP('a')), S(S1, "select count(*) from public.answer_snapshots")], 'val=0')
    t('C4 student cannot insert directly', S1, 'authenticated', f"insert into public.answer_snapshots (assignment_question_id, student_id, content) values ('{AQ}', '{S1}', 'x')", 'err=42501:')
    t('C5 anon reads nothing', None, 'postgres', [('anon', None, "select count(*) from public.answer_snapshots")], 'err=42501:')
    t('C6 student cannot update counters directly', None, 'postgres', [S(S1, V2(typed=3)), S(S1, "update public.answer_activity set typed_chars = 0")], 'err=42501:')
    t('D1 snapshots go away with the question', None, 'postgres', [S(S1, SNAP('a')), PG(f"delete from public.assignment_questions where id = '{AQ}'"), PG("select count(*) from public.answer_snapshots")], 'val=0')
    t('D2 ledger row written', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20261228000200'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback removes all M18 objects, M15 intact', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from pg_class where relname = 'answer_snapshots') + (select count(*) from pg_proc where proname in ('record_answer_activity_v2','record_answer_snapshot','activity_gate')) + (select count(*) from information_schema.columns where table_name = 'answer_activity' and column_name = 'typed_chars') + (select count(*) from private.applied_migrations where version = '20261228000200') || '/' || (select count(*) from pg_proc where proname = 'record_answer_activity')")], 'val=0/1')])
    r.finish()

if __name__ == '__main__':
    main()
