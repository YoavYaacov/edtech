"""Local tests for C4 (class card order). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/c4_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2'))
K1, K2 = f'{P}e1', f'{P}e2'                       # K1 owned by A1 (B1 member), K2 owned by A2
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def setl(k, arr): return f"select public.set_class_layout('{k}', {arr})"

def build(r):
    r.apply(os.path.join(ROOT, 'C4_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e2')},{u('a2')},{u('c2')},'k2'),({u('e3')},{u('a1')},{u('c1')},'k3');
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e3')},{u('c1')},{u('b2')});
    """)

GOOD = "array['board','assignments','progress']"
def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- existing rows ----------
    t('E1 existing classes start with no order (null)', None, 'postgres', "select count(*) from public.classes where layout is not null", 'val=0')
    # ---------- set ----------
    t('S1 owner saves an order', A1, 'authenticated', setl(K1, GOOD), 'json={"ok": true, "layout": ["board", "assignments", "progress"]}')
    t('S2 the order is stored', None, 'postgres', [S(A1, setl(K1, GOOD)), PG(f"select layout::text from public.classes where id = {u('e1')}")], 'val=["board", "assignments", "progress"]')
    t('S3 all six keys', A1, 'authenticated', setl(K1, "array['students','files','links','progress','board','assignments']"), 'json={"ok": true, "layout": ["students", "files", "links", "progress", "board", "assignments"]}')
    t('S4 unknown key refused', A1, 'authenticated', setl(K1, "array['board','chat']"), 'json={"ok": false, "reason": "bad_layout"}')
    t('S5 duplicate key refused', A1, 'authenticated', setl(K1, "array['board','board']"), 'json={"ok": false, "reason": "bad_layout"}')
    t('S6 null inside refused', A1, 'authenticated', setl(K1, "array['board',null]"), 'json={"ok": false, "reason": "bad_layout"}')
    t('S7 more than six refused', A1, 'authenticated', setl(K1, "array['board','assignments','progress','links','files','students','board']"), 'json={"ok": false, "reason": "bad_layout"}')
    t('S8 empty array resets to default', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A1, setl(K1, "'{}'::text[]")), PG(f"select coalesce(layout::text, 'NULL') from public.classes where id = {u('e1')}")], 'val=NULL')
    t('S9 null resets to default', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A1, setl(K1, "null")), PG(f"select coalesce(layout::text, 'NULL') from public.classes where id = {u('e1')}")], 'val=NULL')
    t('S10 a refused order leaves the saved one as it was', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A1, setl(K1, "array['x']")), PG(f"select layout->>0 from public.classes where id = {u('e1')}")], 'val=board')
    t('S11 saving touches only that class', None, 'postgres', [S(A1, setl(K1, GOOD)), PG("select count(*) from public.classes where layout is not null")], 'val=1')
    # ---------- who ----------
    t('W1 another teacher cannot set', A2, 'authenticated', setl(K1, GOOD), 'err=P0002:Class not found')
    t('W2 a member student cannot set', B1, 'authenticated', setl(K1, GOOD), 'err=P0002:Class not found')
    t('W3 anon cannot call', None, 'postgres', [('anon', None, setl(K1, GOOD))], 'err=42501:')
    t('W4 direct update by the owner is still not allowed', A1, 'authenticated', f"update public.classes set layout = '[]' where id = '{K1}'", 'err=42501:')
    # ---------- read ----------
    t('R1 owner reads the order', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A1, f"select layout->>0 from public.classes where id = '{K1}'")], 'val=board')
    t('R2 member student reads the order', None, 'postgres', [S(A1, setl(K1, GOOD)), S(B1, f"select layout->>0 from public.classes where id = '{K1}'")], 'val=board')
    t('R3 student of another class sees no row', None, 'postgres', [S(A1, setl(K1, GOOD)), S(B2, f"select count(*) from public.classes where id = '{K1}'")], 'val=0')
    t('R4 other teacher sees no row', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A2, f"select count(*) from public.classes where id = '{K1}'")], 'val=0')
    # ---------- existing objects ----------
    t('X1 create_class still works (layout null)', None, 'postgres', [S(A1, f"select public.create_class('{P}c1', 'חדשה')"), PG("select (layout is null)::text from public.classes where title = 'חדשה'")], 'val=true')
    t('X2 delete_class still works', None, 'postgres', [S(A1, setl(K1, GOOD)), S(A1, f"select public.delete_class('{K1}')"), PG(f"select count(*) from public.classes where id = {u('e1')}")], 'val=0')
    t('X3 table constraint refuses a non-array', None, 'postgres', [PG(f"update public.classes set layout = '{{}}' where id = {u('e1')}")], 'err=23514:classes_layout_check')
    t('X4 updated_at moves when the order is saved', None, 'postgres', [PG(f"update public.classes set updated_at = now() - interval '1 day' where id = {u('e1')}"), S(A1, setl(K1, GOOD)), PG(f"select (updated_at > now() - interval '1 hour')::text from public.classes where id = {u('e1')}")], 'val=true')
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261214000200'", 'val=class_layout')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'C4_migration.sql'), os.path.join(ROOT, 'C4_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_attribute where attrelid = 'public.classes'::regclass and attname = 'layout' and not attisdropped)
      + (select count(*) from pg_constraint where conname = 'classes_layout_check')
      + (select count(*) from pg_proc where proname = 'set_class_layout')
      + (select count(*) from private.applied_migrations where version = '20261214000200')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
