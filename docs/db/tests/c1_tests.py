"""Local tests for C1 (class links). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/c1_tests.py"""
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
def add(k, title='אתר', url='https://example.org/a'): return f"select public.add_class_link('{k}', '{title}', '{url}')"

def build(r):
    r.apply(os.path.join(ROOT, 'C1_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e2')},{u('a2')},{u('c2')},'k2'),({u('e3')},{u('a1')},{u('c1')},'k3');
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e3')},{u('c1')},{u('b2')});
    """)

def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- add ----------
    t('A1 owner adds a link', A1, 'authenticated', add(K1), 'json={"ok": true, "position": 0}')
    t('A2 positions run 0,1,2', None, 'postgres', [S(A1, add(K1)), S(A1, add(K1)), S(A1, add(K1))], 'json={"ok": true, "position": 2}')
    t('A3 only https', A1, 'authenticated', add(K1, url='http://example.org'), 'json={"ok": false, "reason": "bad_url"}')
    t('A4 javascript: refused', A1, 'authenticated', add(K1, url='javascript:alert(1)'), 'json={"ok": false, "reason": "bad_url"}')
    t('A5 spaces inside the address refused', A1, 'authenticated', add(K1, url='https://a.org/x y'), 'json={"ok": false, "reason": "bad_url"}')
    t('A6 empty title refused', A1, 'authenticated', add(K1, title='  '), 'json={"ok": false, "reason": "bad_title"}')
    t('A7 title over 120 refused', A1, 'authenticated', f"select public.add_class_link('{K1}', repeat('א', 121), 'https://a.org')", 'json={"ok": false, "reason": "bad_title"}')
    t('A8 address over 2000 refused', A1, 'authenticated', f"select public.add_class_link('{K1}', 'x', 'https://a.org/' || repeat('a', 2000))", 'json={"ok": false, "reason": "bad_url"}')
    t('A9 the 31st link is refused (limit 30)', None, 'postgres', [S(A1, f"select count(public.add_class_link('{K1}', 'x' || g, 'https://a.org')) from generate_series(1, 30) g"), S(A1, add(K1))], 'json={"ok": false, "reason": "limit"}')
    t('A10 another teacher cannot add to my class', A2, 'authenticated', add(K1), 'err=P0002:Class not found')
    t('A11 a student (even a member) cannot add', B1, 'authenticated', add(K1), 'err=P0002:Class not found')
    t('A12 direct insert is not allowed', A1, 'authenticated', f"insert into public.class_links (class_id, title, url, position, created_by) values ('{K1}', 'x', 'https://a.org', 0, '{A1}')", 'err=42501:')
    t('A13 anon cannot call', None, 'postgres', [('anon', None, add(K1))], 'err=42501:')
    t('A14 title and address are trimmed', None, 'postgres', [S(A1, add(K1, title='  א  ', url=' https://a.org ')), PG("select title || '|' || url from public.class_links")], 'val=א|https://a.org')
    # ---------- read ----------
    t('R1 owner reads', None, 'postgres', [S(A1, add(K1)), S(A1, f"select jsonb_array_length(public.list_class_links('{K1}'))")], 'val=1')
    t('R2 member reads', None, 'postgres', [S(A1, add(K1)), S(B1, f"select jsonb_array_length(public.list_class_links('{K1}'))")], 'val=1')
    t('R3 student of another class in the same course cannot read', None, 'postgres', [S(A1, add(K1)), S(B2, f"select public.list_class_links('{K1}')")], 'err=P0002:Class not found')
    t('R4 other teacher cannot read', None, 'postgres', [S(A1, add(K1)), S(A2, f"select public.list_class_links('{K1}')")], 'err=P0002:Class not found')
    t('R5 direct select returns nothing to the client', None, 'postgres', [S(A1, add(K1)), S(A1, "select * from public.class_links")], 'err=42501:')
    t('R6 empty list is []', A1, 'authenticated', f"select public.list_class_links('{K1}')::text", 'val=[]')
    # ---------- edit / delete / reorder ----------
    t('U1 owner edits', None, 'postgres', [S(A1, add(K1)), PG("create temp table _l as select id from public.class_links; grant select on _l to authenticated"), S(A1, "select public.update_class_link((select id from _l), 'חדש', 'https://b.org')"), PG("select title || '|' || url || '|' || (updated_at is not null) from public.class_links")], 'val=חדש|https://b.org|true')
    t('U2 edit checks the address', None, 'postgres', [S(A1, add(K1)), PG("create temp table _l as select id from public.class_links; grant select on _l to authenticated"), S(A1, "select public.update_class_link((select id from _l), 'x', 'ftp://a')")], 'json={"ok": false, "reason": "bad_url"}')
    t('U3 other teacher cannot edit', None, 'postgres', [S(A1, add(K1)), PG("create temp table _l as select id from public.class_links; grant select on _l to authenticated"), S(A2, "select public.update_class_link((select id from _l), 'x', 'https://a.org')")], 'err=P0002:Link not found')
    t('U4 member cannot edit', None, 'postgres', [S(A1, add(K1)), PG("create temp table _l as select id from public.class_links; grant select on _l to authenticated"), S(B1, "select public.update_class_link((select id from _l), 'x', 'https://a.org')")], 'err=P0002:Link not found')
    t('D1 delete compacts positions', None, 'postgres', [S(A1, add(K1, 'a')), S(A1, add(K1, 'b')), S(A1, add(K1, 'c')),
        PG("create temp table _l as select id from public.class_links where title = 'a'; grant select on _l to authenticated"),
        S(A1, "select public.delete_class_link((select id from _l))"), PG("select string_agg(title || position, ',' order by position) from public.class_links")], 'val=b0,c1')
    t('D2 member cannot delete', None, 'postgres', [S(A1, add(K1)), PG("create temp table _l as select id from public.class_links; grant select on _l to authenticated"), S(B1, "select public.delete_class_link((select id from _l))")], 'err=P0002:Link not found')
    t('O1 reorder', None, 'postgres', [S(A1, add(K1, 'a')), S(A1, add(K1, 'b')), S(A1, add(K1, 'c')),
        PG("create temp table _o as select array_agg(id order by position desc) ids from public.class_links; grant select on _o to authenticated"),
        S(A1, f"select public.reorder_class_links('{K1}', (select ids from _o))"), PG("select string_agg(title, '' order by position) from public.class_links")], 'val=cba')
    t('O2 reorder with a missing id is stale', None, 'postgres', [S(A1, add(K1, 'a')), S(A1, add(K1, 'b')),
        PG("create temp table _o as select array_agg(id) ids from (select id from public.class_links limit 1) s; grant select on _o to authenticated"),
        S(A1, f"select public.reorder_class_links('{K1}', (select ids from _o))")], 'json={"ok": false, "reason": "stale"}')
    t('O3 reorder with a duplicate id is stale', None, 'postgres', [S(A1, add(K1, 'a')), S(A1, add(K1, 'b')),
        PG("create temp table _o as select array[min(id::text)::uuid, min(id::text)::uuid] ids from public.class_links; grant select on _o to authenticated"),
        S(A1, f"select public.reorder_class_links('{K1}', (select ids from _o))")], 'json={"ok": false, "reason": "stale"}')
    t('O4 reorder with another class\'s id is stale', None, 'postgres', [S(A1, add(K1, 'a')), S(A1, add(f'{P}e3', 'z')),
        PG(f"create temp table _o as select array_agg(id) ids from public.class_links where class_id = {u('e3')}; grant select on _o to authenticated"),
        S(A1, f"select public.reorder_class_links('{K1}', (select ids from _o))")], 'json={"ok": false, "reason": "stale"}')
    t('O5 other teacher cannot reorder', A2, 'authenticated', f"select public.reorder_class_links('{K1}', '{{}}')", 'err=P0002:Class not found')
    # ---------- existing objects ----------
    t('X1 delete_class still works and removes the links', None, 'postgres', [S(A1, add(K1)), S(A1, f"select public.delete_class('{K1}')"), PG("select count(*) from public.class_links")], 'val=0')
    t('X2 table constraint also refuses a non-https address', None, 'postgres', [PG(f"insert into public.class_links (class_id, title, url, position, created_by) values ({u('e1')}, 'x', 'http://a.org', 0, {u('a1')})")], 'err=23514:class_links_url_check')
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261214000100'", 'val=class_links')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'C1_migration.sql'), os.path.join(ROOT, 'C1_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_class where relname = 'class_links')
      + (select count(*) from pg_proc where proname in ('list_class_links','add_class_link','update_class_link','delete_class_link','reorder_class_links','check_class_link'))
      + (select count(*) from private.applied_migrations where version = '20261214000100')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
