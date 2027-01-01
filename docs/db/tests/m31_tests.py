"""Local tests for M31 (lesson_views + record_lesson_view). Runs against the LOCAL replica only.
Build first (without M21/M31):  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m22_tests.py
M21 (realtime pings) is applied here first, on the realtime stub of m20_tests, so the prerequisite check passes."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
sys.path.insert(0, os.path.dirname(__file__))
from sqltest import Runner
from m20_tests import STUB

D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'supabase', 'migrations')
M21 = os.path.join(D, '20261230000100_realtime_pings.sql')
BETWEEN = sorted(f[:14] for f in os.listdir(D) if f.endswith('.sql') and '20261230000100' < f[:14] < '20270101000200')
MIG = os.path.join(D, '20270101000200_lesson_views.sql')
ROLLBACK = os.path.join(os.path.dirname(__file__), '..', 'rollback', '20270101000200_lesson_views_rollback.sql')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
T1, T2, S1, S2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
L1, L_DRAFT, L_ARCH, L_CLOSED = (f'{P}{x}' for x in ('d1', 'd2', 'd3', 'd4'))   # open / not published / archived / no access
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
H = '0' * 64
def REC(lesson=L1, done='false'): return f"select public.record_lesson_view('{lesson}', {done})"
ROW = f"select (completed_at is not null)::text || '/' || (last_opened_at >= first_opened_at)::text from public.lesson_views where lesson_id = '{L1}' and student_id = '{S1}'"
COUNT = "select count(*) from public.lesson_views"

def build(r):
    r.fixtures(STUB)
    r.apply(M21)
    r.fixtures('insert into private.applied_migrations (version, name) values ' + ','.join(f"('{v}', 'fixture')" for v in BETWEEN))
    r.apply(MIG)
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1');
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')});
    insert into public.lessons (id, owner_id, course_id, lesson_key, title) values
      ({u('d1')},{u('a1')},{u('c1')},'l-open','open'),({u('d2')},{u('a1')},{u('c1')},'l-draft','draft'),
      ({u('d3')},{u('a1')},{u('c1')},'l-arch','arch'),({u('d4')},{u('a1')},{u('c1')},'l-closed','closed');
    insert into public.lesson_versions (id, lesson_id, version_no, content_hash, title, size_bytes) values
      ({u('f1')},{u('d1')},1,'{H}','v',10),({u('f2')},{u('d2')},1,'{H}','v',10),({u('f3')},{u('d3')},1,'{H}','v',10),({u('f4')},{u('d4')},1,'{H}','v',10);
    update public.lessons set published_version_id = {u('f1')} where id = {u('d1')};
    update public.lessons set published_version_id = {u('f3')}, is_archived = true where id = {u('d3')};
    update public.lessons set published_version_id = {u('f4')} where id = {u('d4')};
    insert into public.lesson_early_access (lesson_id, class_id) values ({u('d1')},{u('e1')}),({u('d2')},{u('e1')}),({u('d3')},{u('e1')});
    """)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    t('A1 opening an open lesson writes the row', None, 'postgres', [S(S1, REC()), PG(ROW)], 'val=false/true')
    t('A2 the call answers ok', S1, 'authenticated', REC(), 'json={"ok": true}')
    t('A3 completing sets completed_at', None, 'postgres', [S(S1, REC()), S(S1, REC(done='true')), PG(ROW)], 'val=true/true')
    t('A4 completing without an opening first also works', None, 'postgres', [S(S1, REC(done='true')), PG(ROW)], 'val=true/true')
    t('A5 completed_at is kept once set', None, 'postgres', [S(S1, REC(done='true')),
        PG(f"update public.lesson_views set completed_at = '2026-01-01' where student_id = '{S1}'"), S(S1, REC(done='true')), S(S1, REC()),
        PG(f"select completed_at::date::text from public.lesson_views where student_id = '{S1}'")], 'val=2026-01-01')
    t('A6 first_opened_at keeps the earliest, last_opened_at moves', None, 'postgres', [S(S1, REC()),
        PG(f"update public.lesson_views set first_opened_at = '2026-01-01', last_opened_at = '2026-01-01' where student_id = '{S1}'"), S(S1, REC()),
        PG(f"select first_opened_at::date::text || '/' || (last_opened_at > '2026-01-02')::text from public.lesson_views where student_id = '{S1}'")], 'val=2026-01-01/true')
    t('A7 one row per student and lesson', None, 'postgres', [S(S1, REC()), S(S1, REC()), S(S1, REC(done='true')), PG(COUNT)], 'val=1')
    t('B1 unpublished lesson: nothing written', None, 'postgres', [S(S1, REC(lesson=L_DRAFT)), PG(COUNT)], 'val=0')
    t('B2 unpublished lesson: not_available', S1, 'authenticated', REC(lesson=L_DRAFT), 'json={"ok": false, "reason": "not_available"}')
    t('B3 archived lesson: nothing written', None, 'postgres', [S(S1, REC(lesson=L_ARCH)), PG(COUNT)], 'val=0')
    t('B4 lesson not open to the class: nothing written', None, 'postgres', [S(S1, REC(lesson=L_CLOSED)), PG(COUNT)], 'val=0')
    t('B5 student outside the class: nothing written', None, 'postgres', [S(S2, REC()), PG(COUNT)], 'val=0')
    t('B6 teacher previewing: nothing written', None, 'postgres', [S(T1, REC(done='true')), PG(COUNT)], 'val=0')
    t('B7 no user: refused', None, 'postgres', [('authenticated', None, REC())], 'err=42501:Not allowed')
    t('B8 anon cannot call', None, 'postgres', [('anon', None, REC())], 'err=42501:')
    t('B9 null lesson: nothing written', None, 'postgres', [S(S1, "select public.record_lesson_view(null, true)"), PG(COUNT)], 'val=0')
    t('C1 the student reads their own row', None, 'postgres', [S(S1, REC()), S(S1, COUNT)], 'val=1')
    t('C2 another student reads nothing', None, 'postgres', [S(S1, REC()), S(S2, COUNT)], 'val=0')
    t('C3 the owner teacher reads the row', None, 'postgres', [S(S1, REC()), S(T1, COUNT)], 'val=1')
    t('C4 another teacher reads nothing', None, 'postgres', [S(S1, REC()), S(T2, COUNT)], 'val=0')
    t('C5 the student cannot insert directly', S1, 'authenticated',
        f"insert into public.lesson_views (lesson_id, student_id, completed_at) values ('{L1}', '{S1}', now())", 'err=42501:')
    t('C6 nor update', None, 'postgres', [S(S1, REC()), S(S1, "update public.lesson_views set completed_at = now()")], 'err=42501:')
    t('C7 nor delete', None, 'postgres', [S(S1, REC()), S(S1, "delete from public.lesson_views")], 'err=42501:')
    t('C8 anon reads nothing', None, 'postgres', [S(S1, REC()), ('anon', None, COUNT)], 'err=42501:')
    t('D1 columns are times only', None, 'postgres', [PG("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'lesson_views'")],
        'val=lesson_id,student_id,first_opened_at,last_opened_at,completed_at')
    t('D3 both foreign keys cascade', None, 'postgres', [PG("select string_agg(confdeltype::text, '') from pg_constraint where conrelid = 'public.lesson_views'::regclass and contype = 'f'")], 'val=cc')
    t('D4 ledger row written once', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20270101000200'")], 'val=1')
    t('D5 running it again is refused', None, 'postgres', [PG(open(MIG, encoding='utf-8').read().replace('begin;', '').replace('commit;', ''))], 'err=P0001:20270101000200 already applied.')
    r.run(T)
    r.run([('RB1 rollback removes all objects', None, 'postgres', [PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from pg_class where relname = 'lesson_views') + (select count(*) from pg_proc where proname = 'record_lesson_view') + (select count(*) from private.applied_migrations where version = '20270101000200')")], 'val=0')])
    r.finish()

if __name__ == '__main__':
    main()
