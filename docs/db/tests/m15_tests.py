"""Local tests for M15 (answer_activity + record_answer_activity). Runs against the LOCAL replica only.
Build first (without M15):  STOP_BEFORE=20261222000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m15_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

MIG = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations', '20261222000100_answer_activity.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20261222000100_answer_activity_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
AQ, AQ_DRAFT = f'{P}e1', f'{P}e2'
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def REC(aq=AQ, opened='false', active=10, pastes=0, chars=0, mx=0):
    return f"select public.record_answer_activity('{aq}', {opened}, {active}, {pastes}, {chars}, {mx})"
ROW = f"select active_seconds || '/' || paste_count || '/' || pasted_chars || '/' || max_paste_chars from public.answer_activity where assignment_question_id = '{AQ}' and student_id = '{S1}'"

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
    t('A1 opening creates the row', None, 'postgres', [S(S1, REC(opened='true', active=0)), PG(ROW)], 'val=0/0/0/0')
    t('A2 increments add up; max is kept', None, 'postgres', [S(S1, REC(active=60, pastes=1, chars=300, mx=300)), S(S1, REC(active=30, pastes=2, chars=50, mx=40)), PG(ROW)], 'val=90/3/350/300')
    t('A3 first_opened_at keeps the earliest', None, 'postgres', [S(S1, REC(opened='true', active=0)),
        PG(f"update public.answer_activity set first_opened_at = '2026-01-01' where student_id = '{S1}'"), S(S1, REC(opened='true', active=5)),
        PG(f"select first_opened_at::date::text from public.answer_activity where student_id = '{S1}'")], 'val=2026-01-01')
    t('A4 one call is clamped', None, 'postgres', [S(S1, REC(active=99999, pastes=999, chars=9999999, mx=9999999)), PG(ROW)], 'val=120/50/200000/200000')
    t('A5 negative / null values count as 0', None, 'postgres', [S(S1, REC(opened='true', active=-5, pastes=-1, chars=-3, mx=-1)), PG(ROW)], 'val=0/0/0/0')
    t('A6 empty report without opening writes nothing', None, 'postgres', [S(S1, REC(active=0)), PG("select count(*) from public.answer_activity")], 'val=0')
    t('B1 a student not assigned cannot report', S2, 'authenticated', REC(), 'err=42501:')
    t('B2 teacher cannot report', T1, 'authenticated', REC(), 'err=42501:')
    t('B3 unpublished assignment: not allowed', S1, 'authenticated', REC(aq=AQ_DRAFT), 'err=42501:')
    t('B4 anon cannot call', None, 'postgres', [('anon', None, REC())], 'err=42501:')
    t('B5 submitted answer: nothing more is counted', None, 'postgres', [S(S1, REC(active=20)),
        PG(f"insert into public.answers (assignment_question_id, student_id, content, status) values ('{AQ}', '{S1}', 'x', 'submitted')"),
        S(S1, REC(active=20)), PG(ROW)], 'val=20/0/0/0')
    t('C1 owner teacher reads the row', None, 'postgres', [S(S1, REC(active=10)), S(T1, "select count(*) from public.answer_activity")], 'val=1')
    t('C2 other teacher reads nothing', None, 'postgres', [S(S1, REC(active=10)), S(T2, "select count(*) from public.answer_activity")], 'val=0')
    t('C3 the student cannot read the table', None, 'postgres', [S(S1, REC(active=10)), S(S1, "select count(*) from public.answer_activity")], 'val=0')
    t('C4 the student cannot write the table directly', S1, 'authenticated',
        f"insert into public.answer_activity (assignment_question_id, student_id, active_seconds) values ('{AQ}', '{S1}', 5000)", 'err=42501:')
    t('C5 nor update it', None, 'postgres', [S(S1, REC(active=10)), S(S1, "update public.answer_activity set active_seconds = 0")], 'err=42501:')
    t('C6 anon reads nothing', None, 'postgres', [S(S1, REC(active=10)), ('anon', None, "select count(*) from public.answer_activity")], 'err=42501:')
    t('D1 no content column exists', None, 'postgres', [PG("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'answer_activity'")],
        'val=assignment_question_id,student_id,first_opened_at,last_activity_at,active_seconds,paste_count,pasted_chars,max_paste_chars')
    t('D2 rows go away with the question', None, 'postgres', [S(S1, REC(active=10)), PG(f"delete from public.assignment_questions where id = '{AQ}'"), PG("select count(*) from public.answer_activity")], 'val=0')
    t('D3 ledger row written', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20261222000100'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback removes all objects', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from pg_class where relname = 'answer_activity') + (select count(*) from pg_proc where proname = 'record_answer_activity') + (select count(*) from private.applied_migrations where version = '20261222000100')")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
