"""Local tests for M26 (lesson numbers: 1.1, 1.2 ... 1.10).
Runs against the LOCAL replica only.
Build first:  STOP_BEFORE=20261230000100 PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh
Run:  python3 -I docs/db/tests/m26_tests.py"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'replica'))
sys.path.insert(0, HERE)
from sqltest import Runner
import m25_tests as m25

D = os.path.join(HERE, '..', '..', '..', 'supabase', 'migrations')
MIG = os.path.join(D, '20261230000700_lesson_numbers.sql')
ROLLBACK = os.path.join(HERE, '..', 'rollback', '20261230000700_lesson_numbers_rollback.sql')
u, S, PG = m25.u, m25.S, m25.PG
T1, T2, S1 = m25.T1, m25.T2, m25.S1
CS = '33b11d30-4864-4023-b979-f738d0fe0730'
HTML = '<!DOCTYPE html><html><body>x</body></html>'
H1, H2, H3 = 'a' * 64, 'b' * 64, 'c' * 64

def NUM(key): return f"select coalesce(lesson_number, 'null') from public.lessons where lesson_key = '{key}'"
def SETN(num, lid=u('71')): return f"select public.set_lesson_number({lid}, {'null' if num is None else repr(num)})"
def IMP(key, meta, h=H1, course=CS):
    return (f"select public.import_lesson_version('{key}', 'title', '{course}', '{json.dumps(meta)}'::jsonb, '{h}', '{HTML}', '{{}}'::uuid[])")

def build(r):
    m25.build(r)
    # lessons that exist before M26: two from the plan (one in the plan's course) and one the plan does not list
    r.fixtures(f"""
    insert into public.courses (id, owner_id, title) values ('{CS}', {u('a1')}, 'cs');
    insert into public.lessons (id, owner_id, course_id, lesson_key, title) values
      ({u('71')}, {u('a1')}, '{CS}', 'cs-fundamentals-if', 'המחשב מקבל החלטות'),
      ({u('72')}, {u('a1')}, '{CS}', 'cs-fundamentals-loop-tracing', 'מעקב אחר לולאות'),
      ({u('73')}, {u('a1')}, '{CS}', 'recursion-call-stack', 'רקורסיה'),
      ({u('74')}, {u('a1')}, {u('c1')}, 'cs-fundamentals-output', 'פלט באחר קורס');
    """)
    r.apply(MIG)

def main():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # backfill
    t('B1 plan lesson in the plan course gets its number', None, 'postgres', [PG(NUM('cs-fundamentals-if'))], 'val=2.1')
    t('B2 two-digit part kept', None, 'postgres', [PG(NUM('cs-fundamentals-loop-tracing'))], 'val=3.11')
    t('B3 lesson not in the plan stays without a number', None, 'postgres', [PG(NUM('recursion-call-stack'))], 'val=null')
    t('B4 same key in another course is not touched', None, 'postgres', [PG(NUM('cs-fundamentals-output'))], 'val=null')
    t('B5 titles unchanged', None, 'postgres', [PG(f"select title from public.lessons where id = {u('71')}")], 'val=המחשב מקבל החלטות')
    # set_lesson_number
    t('S1 owner sets a number', T1, 'authenticated', SETN('4.7'), 'json={"ok": true, "lesson_number": "4.7"}')
    t('S2 stored', None, 'postgres', [S(T1, SETN('4.7')), PG(NUM('cs-fundamentals-if'))], 'val=4.7')
    t('S3 leading zeros and spaces normalised', T1, 'authenticated', SETN(' 01.02 '), 'json={"ok": true, "lesson_number": "1.2"}')
    t('S4 empty removes the number', None, 'postgres', [S(T1, SETN('')), PG(NUM('cs-fundamentals-if'))], 'val=null')
    t('S5 null removes the number', None, 'postgres', [S(T1, SETN(None)), PG(NUM('cs-fundamentals-if'))], 'val=null')
    t('S6 letters refused', T1, 'authenticated', SETN('1.a'), 'json={"ok": false, "reason": "bad_number"}')
    t('S7 five parts refused', T1, 'authenticated', SETN('1.2.3.4.5'), 'json={"ok": false, "reason": "bad_number"}')
    t('S8 trailing dot refused', T1, 'authenticated', SETN('1.'), 'json={"ok": false, "reason": "bad_number"}')
    t('S9 refused leaves the old number', None, 'postgres', [S(T1, SETN('1.a')), PG(NUM('cs-fundamentals-if'))], 'val=2.1')
    t('S10 single whole number allowed', T1, 'authenticated', SETN('5'), 'json={"ok": true, "lesson_number": "5"}')
    t('P1 another teacher cannot', T2, 'authenticated', SETN('9.9'), 'err=P0002:Lesson not found')
    t('P2 a student cannot', S1, 'authenticated', SETN('9.9'), 'err=P0002:Lesson not found')
    t('P3 anon cannot call', None, 'postgres', [('anon', None, SETN('9.9'))], 'err=42501:')
    t('P4 no direct update by the teacher', T1, 'authenticated', f"update public.lessons set lesson_number = '9.9' where id = {u('71')}", 'err=42501:')
    t('P5 the check refuses a bad value even for postgres', None, 'postgres', [PG(f"update public.lessons set lesson_number = 'x' where id = {u('71')}")], 'err=23514:')
    t('P6 the helper is not callable by clients', T1, 'authenticated', "select private.lesson_number_or_null('1.1')", 'err=42501:')
    # upload
    t('U1 new lesson takes the manifest number', None, 'postgres', [S(T1, IMP('new-lesson-1', {'lessonNumber': '6.2'})), PG(NUM('new-lesson-1'))], 'val=6.2')
    t('U2 new lesson without a number has none', None, 'postgres', [S(T1, IMP('new-lesson-2', {})), PG(NUM('new-lesson-2'))], 'val=null')
    t('U3 new version with a number changes it', None, 'postgres', [S(T1, IMP('cs-fundamentals-if', {'lessonNumber': '2.9'}, H2)), PG(NUM('cs-fundamentals-if'))], 'val=2.9')
    t('U4 new version without a number keeps it', None, 'postgres', [S(T1, IMP('cs-fundamentals-if', {}, H2)), PG(NUM('cs-fundamentals-if'))], 'val=2.1')
    t('U5 invalid number in the manifest is ignored', None, 'postgres', [S(T1, IMP('cs-fundamentals-if', {'lessonNumber': 'abc'}, H2)), PG(NUM('cs-fundamentals-if'))], 'val=2.1')
    t('U6 duplicate upload still takes the number', None, 'postgres', [S(T1, IMP('cs-fundamentals-if', {}, H3)),
        S(T1, IMP('cs-fundamentals-if', {'lessonNumber': '2.2'}, H3)), PG(NUM('cs-fundamentals-if'))], 'val=2.2')
    t('U7 upload result unchanged in shape', T1, 'authenticated', IMP('new-lesson-3', {'lessonNumber': '1.1'}), 'json={"ok": true, "duplicate": false, "version_no": 1, "created_lesson": true}')
    t('U8 a number given as a JSON number works too', None, 'postgres', [S(T1, IMP('new-lesson-4', {'lessonNumber': 7})), PG(NUM('new-lesson-4'))], 'val=7')
    t('U9 the manifest is still stored as given', None, 'postgres', [S(T1, IMP('new-lesson-5', {'lessonNumber': '1.4'})),
        PG("select meta->>'lessonNumber' from public.lesson_versions v join public.lessons l on l.id = v.lesson_id where l.lesson_key = 'new-lesson-5'")], 'val=1.4')
    t('U10 course mismatch still refused before anything changes', None, 'postgres', [S(T1, IMP('cs-fundamentals-if', {'lessonNumber': '8.8'}, H2, course=m25.m22.P + 'c1')), PG(NUM('cs-fundamentals-if'))], 'val=2.1')
    # reading
    t('R1 the owner reads the number', T1, 'authenticated', f"select lesson_number from public.lessons where id = {u('71')}", 'val=2.1')
    t('E1 ledger row written once', None, 'postgres', [PG("select count(*) from private.applied_migrations where version = '20261230000700'")], 'val=1')
    r.run(T)
    r.run([('RB1 rollback: column and functions gone, import back to the old body', None, 'postgres', [
        PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        PG("select (select count(*) from information_schema.columns where table_name = 'lessons' and column_name = 'lesson_number')"
           " || '/' || (select count(*) from pg_proc where proname in ('set_lesson_number','lesson_number_or_null'))"
           " || '/' || (select count(*) from private.applied_migrations where version = '20261230000700')"
           " || '/' || (select (prosrc not like '%lessonNumber%')::text from pg_proc where proname = 'import_lesson_version')")], 'val=0/0/0/true'),
        ('RB2 after rollback an upload still works', None, 'postgres', [
        PG(open(ROLLBACK, encoding='utf-8').read().replace('begin;', '').replace('commit;', '')),
        S(T1, IMP('after-rb', {'lessonNumber': '1.1'}))], 'json={"ok": true, "created_lesson": true}')])
    r.finish()

if __name__ == '__main__':
    main()
