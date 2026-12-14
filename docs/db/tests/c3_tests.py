"""Local tests for C3 (one board post to several classes). Runs against the LOCAL replica only. Run: python3 -I docs/db/tests/c3_tests.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'replica'))
from sqltest import Runner

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'ux', 'proposals', 'final')
P = '00000000-0000-4000-8000-0000000000'
def u(x): return f"'{P}{x}'::uuid"
A1, A2, B1, B2, B3 = (f'{P}{x}' for x in ('a1', 'a2', 'b1', 'b2', 'b3'))
K1, K2, K3, K4 = f'{P}e1', f'{P}e2', f'{P}e3', f'{P}e4'   # K1, K3 (course c1) and K4 (course c3) owned by A1; K2 owned by A2
L1, G1 = f'{P}11', f'{P}91'                                # lesson and published assignment of course c1
S = lambda uid, sql: ('authenticated', uid, sql)
PG = lambda sql: ('postgres', None, sql)
def multi(ids, body='שיעורי בית לשבוע הבא', extra=''): return f"select public.create_class_post_multi(array[{','.join(repr(i) for i in ids)}]::uuid[], '{body}'{extra})"
GRP = "create temp table _g as select distinct group_id g from public.class_posts where group_id is not null; grant select on _g to authenticated"
POST = lambda k: f"create temp table _p as select id from public.class_posts where class_id = '{k}'; grant select on _p to authenticated"

def build(r):
    r.apply(os.path.join(ROOT, 'C3_migration.sql'))
    r.fixtures(f"""
    insert into auth.users (id) values ({u('a1')}),({u('a2')}),({u('b1')}),({u('b2')}),({u('b3')});
    update public.profiles set role = 'teacher' where id in ({u('a1')},{u('a2')});
    insert into public.courses (id, owner_id, title) values ({u('c1')},{u('a1')},'c1'),({u('c2')},{u('a2')},'c2'),({u('c3')},{u('a1')},'c3');
    insert into public.course_enrollments (course_id, student_id) values ({u('c1')},{u('b1')}),({u('c1')},{u('b2')}),({u('c3')},{u('b3')});
    insert into public.classes (id, owner_id, course_id, title) values ({u('e1')},{u('a1')},{u('c1')},'k1'),({u('e2')},{u('a2')},{u('c2')},'k2'),
      ({u('e3')},{u('a1')},{u('c1')},'k3'),({u('e4')},{u('a1')},{u('c3')},'k4');
    insert into public.class_students (class_id, course_id, student_id) values ({u('e1')},{u('c1')},{u('b1')}),({u('e3')},{u('c1')},{u('b2')}),({u('e4')},{u('c3')},{u('b3')});
    insert into public.lessons (id, owner_id, course_id, lesson_key, title) values ({u('11')},{u('a1')},{u('c1')},'lesson-1','שיעורון');
    insert into public.assignments (id, owner_id, course_id, title, status, published_at) values ({u('91')},{u('a1')},{u('c1')},'מטלה','published',now());
    """)

def runbook():
    r = Runner(); build(r); T = []
    t = lambda *a: T.append(a)
    # ---------- create ----------
    t('C1 two classes get two copies', A1, 'authenticated', multi([K1, K3]), 'json={"ok": true, "count": 2}')
    t('C2 copies share one group and have the same text', None, 'postgres', [S(A1, multi([K1, K3, K4])), PG("select count(distinct group_id) || ':' || count(*) || ':' || count(distinct body) from public.class_posts")], 'val=1:3:1')
    t('C3 one class only is refused (use the ordinary post)', A1, 'authenticated', multi([K1]), 'json={"ok": false, "reason": "bad_classes"}')
    t('C4 the same class twice is refused', A1, 'authenticated', multi([K1, K1]), 'json={"ok": false, "reason": "bad_classes"}')
    t('C5 a class of another teacher refuses the whole post', A1, 'authenticated', multi([K1, K2]), 'err=P0002:Class not found')
    t('C7 empty text refused', A1, 'authenticated', multi([K1, K3], body='  '), 'json={"ok": false, "reason": "invalid_input"}')
    t('C8 a lesson of course c1 fits classes of c1', A1, 'authenticated', multi([K1, K3], extra=f", false, 'off', '{L1}'"), 'json={"ok": true}')
    t('C9 a lesson of c1 does not fit a class of c3: nothing created', None, 'postgres', [S(A1, multi([K1, K4], extra=f", false, 'off', '{L1}'")), PG("select count(*) from public.class_posts")], 'val=0')
    t('C10 the reason names the class that does not fit', A1, 'authenticated', multi([K1, K4], extra=f", false, 'off', null, '{G1}'"), f'json={{"ok": false, "reason": "bad_assignment", "class_id": "{K4}"}}')
    t('C11 a student cannot post', B1, 'authenticated', multi([K1, K3]), 'err=P0002:Class not found')
    t('C12 anon cannot call', None, 'postgres', [('anon', None, multi([K1, K3]))], 'err=42501:')
    t('C13 pinned and comments mode reach every copy', None, 'postgres', [S(A1, multi([K1, K3], extra=", true, 'open'")), PG("select bool_and(pinned)::text || ':' || min(comments_mode) || max(comments_mode) from public.class_posts")], 'val=true:openopen')
    # ---------- each class sees only its copy ----------
    t('V1 member of k1 sees one post in k1', None, 'postgres', [S(A1, multi([K1, K3])), S(B1, f"select jsonb_array_length(public.list_class_posts('{K1}'))")], 'val=1')
    t('V2 member of k1 cannot read k3', None, 'postgres', [S(A1, multi([K1, K3])), S(B1, f"select public.list_class_posts('{K3}')")], 'err=P0002:Class not found')
    t('V3 member of k3 cannot read k1', None, 'postgres', [S(A1, multi([K1, K3], extra=", false, 'open'")), PG(POST(K1)),
        S(B1, "select public.add_post_comment((select id from _p), 'שאלה')"), S(B2, f"select (public.list_class_posts('{K3}')->0->>'comment_count') || ':' || (public.list_class_posts('{K1}') is null)::text")], 'err=P0002:Class not found')
    t('V4 the other copy shows no comment', None, 'postgres', [S(A1, multi([K1, K3], extra=", false, 'open'")), PG(POST(K1)),
        S(B1, "select public.add_post_comment((select id from _p), 'שאלה')"), S(B2, f"select public.list_class_posts('{K3}')->0->>'comment_count'")], 'val=0')
    # ---------- edit / delete the group ----------
    t('U1 edit changes every copy', None, 'postgres', [S(A1, multi([K1, K3])), PG(GRP), S(A1, "select public.update_class_post_group((select g from _g), 'נוסח חדש', false, 'off', null, null)"),
        PG("select count(*) || ':' || min(body) || ':' || bool_and(edited_at is not null) from public.class_posts")], 'val=2:נוסח חדש:true')
    t('U2 edit by another teacher refused', None, 'postgres', [S(A1, multi([K1, K3])), PG(GRP), S(A2, "select public.update_class_post_group((select g from _g), 'x', false, 'off', null, null)")], 'err=P0002:Post not found')
    t('U3 edit by a student refused', None, 'postgres', [S(A1, multi([K1, K3])), PG(GRP), S(B1, "select public.update_class_post_group((select g from _g), 'x', false, 'off', null, null)")], 'err=P0002:Post not found')
    t('U4 unknown group', A1, 'authenticated', f"select public.update_class_post_group('{P}99', 'x', false, 'off', null, null)", 'err=P0002:Post not found')
    t('U5 the ordinary edit still changes one copy only', None, 'postgres', [S(A1, multi([K1, K3])), PG(POST(K1)), S(A1, "select public.update_class_post((select id from _p), 'רק כאן', false, 'off', null, null)"),
        PG("select string_agg(body, '|' order by body) from public.class_posts")], 'val=רק כאן|שיעורי בית לשבוע הבא')
    t('D1 delete removes every copy and its comments', None, 'postgres', [S(A1, multi([K1, K3], extra=", false, 'open'")), PG(POST(K1)), S(B1, "select public.add_post_comment((select id from _p), 'שאלה')"),
        PG(GRP), S(A1, "select public.delete_class_post_group((select g from _g))"), PG("select (select count(*) from public.class_posts) + (select count(*) from public.class_post_comments)")], 'val=0')
    t('D2 delete by another teacher refused', None, 'postgres', [S(A1, multi([K1, K3])), PG(GRP), S(A2, "select public.delete_class_post_group((select g from _g))")], 'err=P0002:Post not found')
    t('D3 the ordinary delete removes one copy, the other stays', None, 'postgres', [S(A1, multi([K1, K3])), PG(POST(K1)), S(A1, "select public.delete_class_post((select id from _p))"), PG("select count(*) from public.class_posts")], 'val=1')
    t('D4 deleting a class keeps the copy in the other class', None, 'postgres', [S(A1, multi([K1, K3])), S(A1, f"select public.delete_class('{K1}')"), PG(f"select count(*) from public.class_posts where class_id = {u('e3')}")], 'val=1')
    # ---------- which classes ----------
    t('G1 teacher sees the classes of a copy', None, 'postgres', [S(A1, multi([K1, K3])), PG(POST(K1)), S(A1, "select jsonb_array_length(public.post_group_classes((select id from _p))->'classes')")], 'val=2')
    t('G2 a single-class post has no group', None, 'postgres', [S(A1, f"select public.create_class_post('{K1}', 'רגיל')"), PG(POST(K1)), S(A1, "select public.post_group_classes((select id from _p))->>'group_id' is null")], 'val=True')
    t('G3 a student cannot ask', None, 'postgres', [S(A1, multi([K1, K3])), PG(POST(K1)), S(B1, "select public.post_group_classes((select id from _p))")], 'err=P0002:Post not found')
    # ---------- existing ----------
    t('X1 existing posts keep group_id null', None, 'postgres', [S(A1, f"select public.create_class_post('{K1}', 'רגיל')"), PG("select (group_id is null)::text from public.class_posts")], 'val=true')
    t('X2 direct select still not allowed', A1, 'authenticated', "select * from public.class_posts", 'err=42501:')
    t('M1 registry row', None, 'postgres', "select name from private.applied_migrations where version = '20261214000400'", 'val=class_post_groups')
    r.run(T); r.finish()

def rollback_check():
    r = Runner(); r.apply(os.path.join(ROOT, 'C3_migration.sql'), os.path.join(ROOT, 'C3_rollback.sql'))
    r.cur.execute("""select (select count(*) from pg_attribute where attrelid = 'public.class_posts'::regclass and attname = 'group_id' and not attisdropped)
      + (select count(*) from pg_class where relname = 'class_posts_group_idx')
      + (select count(*) from pg_proc where proname in ('create_class_post_multi','update_class_post_group','delete_class_post_group','post_group_classes'))
      + (select count(*) from private.applied_migrations where version = '20261214000400')""")
    left = r.cur.fetchone()[0]; r.c.rollback(); print('rollback leftovers:', left); return left == 0

if __name__ == '__main__':
    ok = rollback_check()
    if not ok: sys.exit(1)
    runbook()
